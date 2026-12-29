import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  PaymentAllocationStatus,
  PaymentReconciliationStatus,
  Prisma,
  RefundAttemptStatus,
  RefundCommissionTreatment,
  RefundProvider,
  RefundReconciliationIssueType,
  RefundStatus,
} from '@prisma/client';
import type { RefundDetail, RefundListResponse } from '@revendo/contracts';
import { PrismaService } from '../database/prisma.service';
import { RefundAccountingService } from '../finance/refund-accounting.service';
import { SimulationRefundAdapter } from './refund-execution.adapter';
import {
  ApproveRefundDto,
  AuthorizeRefundDto,
  CreateRefundDto,
  ExecuteSimulationRefundDto,
  ListRefundsQueryDto,
  ProcessRefundCallbackDto,
  RejectRefundDto,
} from './refunds.dto';
import { REFUND_FULL_INCLUDE, toRefundDetail } from './refunds.mapper';
import {
  ACTIVE_ALLOCATED_REFUND_STATUSES,
  assertValidRefundTransition,
} from './refunds.state-machine';

@Injectable()
export class RefundsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly simulationAdapter: SimulationRefundAdapter,
    @Optional() private readonly refundAccounting?: RefundAccountingService,
  ) {}

  private generateRef(prefix: string): string {
    return `${prefix}-${Date.now().toString(36).toUpperCase()}-${crypto
      .randomBytes(4)
      .toString('hex')
      .toUpperCase()}`;
  }

  // =========================================================================
  // Refund Calculation & Request Creation
  // =========================================================================

  async createRefundRequest(
    actorUserId: string,
    actorRole: 'ADMIN' | 'VENDOR',
    dto: CreateRefundDto,
  ): Promise<RefundDetail> {
    const seenOrderItemIds = new Set<string>();
    for (const item of dto.items) {
      if (seenOrderItemIds.has(item.orderItemId)) {
        throw new BadRequestException(`Duplicate orderItemId ${item.orderItemId} in refund request.`);
      }
      seenOrderItemIds.add(item.orderItemId);
    }

    return this.prisma.$transaction(async (tx) => {
      // Lock VendorOrder and its PaymentAllocation deterministically
      await tx.$queryRaw`
        SELECT "id" FROM "VendorOrder" WHERE "id" = ${dto.vendorOrderId} FOR UPDATE
      `;
      const vendorOrder = await tx.vendorOrder.findUnique({
        where: { id: dto.vendorOrderId },
        include: {
          items: { orderBy: { id: 'asc' } },
          paymentAllocations: {
            where: { status: PaymentAllocationStatus.ALLOCATED },
            orderBy: { createdAt: 'desc' },
          },
        },
      });
      if (!vendorOrder) {
        throw new NotFoundException('Vendor order not found');
      }

      if (actorRole === 'VENDOR') {
        const seller = await tx.sellerProfile.findUnique({
          where: { userId: actorUserId },
          select: { id: true },
        });
        if (!seller || seller.id !== vendorOrder.sellerProfileId) {
          throw new ForbiddenException('You do not have access to this vendor order.');
        }
      }

      const allocation = vendorOrder.paymentAllocations[0] ?? null;
      if (!allocation) {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: 'NO_CAPTURED_PAYMENT_ALLOCATION',
          message: 'Cannot create a refund for a vendor order without an active payment allocation.',
        });
      }

      // Lock existing refunds on this allocation
      await tx.$queryRaw`
        SELECT "id" FROM "Refund"
        WHERE "paymentAllocationId" = ${allocation.id}
        ORDER BY "id" ASC
        FOR UPDATE
      `;

      const existingRefunds = await tx.refund.findMany({
        where: {
          paymentAllocationId: allocation.id,
          status: { in: ACTIVE_ALLOCATED_REFUND_STATUSES },
        },
        select: { id: true, totalAmountMinor: true },
      });

      const alreadyAllocatedRefundMinor = existingRefunds.reduce(
        (sum, r) => sum + r.totalAmountMinor,
        0n,
      );

      if (dto.returnRequestId) {
        const ret = await tx.returnRequest.findFirst({
          where: { id: dto.returnRequestId, vendorOrderId: vendorOrder.id },
          select: { id: true },
        });
        if (!ret) {
          throw new BadRequestException('ReturnRequest does not belong to this vendor order.');
        }
      }

      const orderItemMap = new Map(vendorOrder.items.map((i) => [i.id, i]));
      let merchandiseAmountMinor = 0n;
      const refundItemsData: Prisma.RefundItemCreateWithoutRefundInput[] = [];

      for (const reqItem of dto.items) {
        const oi = orderItemMap.get(reqItem.orderItemId);
        if (!oi) {
          throw new BadRequestException(`OrderItem ${reqItem.orderItemId} not found in vendor order.`);
        }

        // Check previously refunded quantity for this OrderItem
        const prevItemRefunds = await tx.refundItem.aggregate({
          where: {
            orderItemId: oi.id,
            refund: { status: { in: ACTIVE_ALLOCATED_REFUND_STATUSES } },
          },
          _sum: { quantity: true },
        });
        const prevQty = prevItemRefunds._sum.quantity ?? 0;
        const remainingQty = Math.max(0, oi.quantity - prevQty);
        if (reqItem.quantity > remainingQty) {
          throw new ConflictException({
            statusCode: 409,
            error: 'Conflict',
            code: 'EXCESS_REFUND_QUANTITY',
            message: `Requested refund quantity (${reqItem.quantity}) exceeds remaining refundable quantity (${remainingQty}) for ${oi.productName}.`,
          });
        }

        const lineAmountMinor = oi.unitPriceMinor * BigInt(reqItem.quantity);
        merchandiseAmountMinor += lineAmountMinor;

        refundItemsData.push({
          orderItem: { connect: { id: oi.id } },
          ...(reqItem.returnItemId
            ? { returnItem: { connect: { id: reqItem.returnItemId } } }
            : {}),
          quantity: reqItem.quantity,
          unitPriceMinor: oi.unitPriceMinor,
          amountMinor: lineAmountMinor,
          currency: oi.currency,
        });
      }

      const deliveryAmountMinor = 0n; // Delivery refunds require explicit policy decision
      const totalAmountMinor = merchandiseAmountMinor + deliveryAmountMinor;
      const remainingAllocationMinor =
        allocation.allocatedAmountMinor - alreadyAllocatedRefundMinor;

      if (totalAmountMinor <= 0n) {
        throw new BadRequestException('Calculated refund amount must be greater than zero.');
      }

      if (totalAmountMinor > remainingAllocationMinor) {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: 'REFUND_EXCEEDS_ALLOCATION',
          message: `Calculated refund (${totalAmountMinor.toString()}) exceeds remaining captured allocation (${remainingAllocationMinor.toString()}).`,
        });
      }

      const created = await tx.refund.create({
        data: {
          refundNumber: this.generateRef('RF'),
          checkoutGroupId: vendorOrder.checkoutGroupId,
          vendorOrderId: vendorOrder.id,
          paymentIntentId: allocation.paymentIntentId,
          paymentAllocationId: allocation.id,
          returnRequestId: dto.returnRequestId ?? null,
          buyerUserId: vendorOrder.buyerUserId,
          sellerProfileId: vendorOrder.sellerProfileId,
          shopId: vendorOrder.shopId,
          reason: dto.reason.trim(),
          explanation: dto.explanation?.trim() ?? null,
          status: RefundStatus.REQUESTED,
          currency: vendorOrder.currency,
          merchandiseAmountMinor,
          deliveryAmountMinor,
          totalAmountMinor,
          commissionTreatment: RefundCommissionTreatment.PENDING_POLICY_DECISION,
          commissionImpactMinor: null,
          calculationSnapshot: {
            source: 'OrderItem+PaymentAllocation',
            allocatedAmountMinor: allocation.allocatedAmountMinor.toString(),
            previouslyRefundedMinor: alreadyAllocatedRefundMinor.toString(),
            remainingBeforeThisRefundMinor: remainingAllocationMinor.toString(),
            commissionTreatmentNote: 'Unresolved pending JB Mercantile owner policy.',
            deliveryRefundNote: 'Delivery refund excluded unless explicitly authorized.',
          } as Prisma.InputJsonValue,
          initiatingActorId: actorUserId,
          initiatingActorRole: actorRole,
          items: { create: refundItemsData },
          events: {
            create: {
              actorId: actorUserId,
              actorRole,
              eventType: 'REFUND_REQUESTED',
              fromStatus: null,
              toStatus: RefundStatus.REQUESTED,
              amountMinor: totalAmountMinor,
              currency: vendorOrder.currency,
              note: dto.reason.trim(),
            },
          },
        },
        include: REFUND_FULL_INCLUDE,
      });

      await tx.auditLog.create({
        data: {
          actorId: actorUserId,
          action: 'REFUND_REQUESTED',
          entityType: 'Refund',
          entityId: created.id,
          after: {
            status: RefundStatus.REQUESTED,
            totalAmountMinor: totalAmountMinor.toString(),
            paymentAllocationId: allocation.id,
          },
        },
      });

      return toRefundDetail(created, this.simulationAdapter.isLiveExecutionEnabled());
    });
  }

  // =========================================================================
  // Approval, Rejection, and Scoped Authorization
  // =========================================================================

  async approveRefund(
    adminUserId: string,
    refundId: string,
    dto: ApproveRefundDto,
  ): Promise<RefundDetail> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Refund" WHERE "id" = ${refundId} FOR UPDATE`;
      const existing = await tx.refund.findUnique({ where: { id: refundId } });
      if (!existing) {
        throw new NotFoundException('Refund not found');
      }

      assertValidRefundTransition(existing.status, RefundStatus.APPROVED);

      const now = new Date();
      const updated = await tx.refund.update({
        where: { id: refundId },
        data: {
          status: RefundStatus.APPROVED,
          approvedByUserId: adminUserId,
          approvedAt: now,
          events: {
            create: {
              actorId: adminUserId,
              actorRole: 'ADMIN',
              eventType: 'REFUND_APPROVED',
              fromStatus: existing.status,
              toStatus: RefundStatus.APPROVED,
              amountMinor: existing.totalAmountMinor,
              currency: existing.currency,
              note: dto.note?.trim() ?? 'Approved by admin.',
            },
          },
        },
        include: REFUND_FULL_INCLUDE,
      });

      await tx.auditLog.create({
        data: {
          actorId: adminUserId,
          action: 'REFUND_APPROVED',
          entityType: 'Refund',
          entityId: refundId,
          before: { status: existing.status },
          after: { status: RefundStatus.APPROVED },
        },
      });

      return toRefundDetail(updated, this.simulationAdapter.isLiveExecutionEnabled());
    });
  }

  async rejectRefund(
    adminUserId: string,
    refundId: string,
    dto: RejectRefundDto,
  ): Promise<RefundDetail> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Refund" WHERE "id" = ${refundId} FOR UPDATE`;
      const existing = await tx.refund.findUnique({ where: { id: refundId } });
      if (!existing) {
        throw new NotFoundException('Refund not found');
      }

      assertValidRefundTransition(existing.status, RefundStatus.REJECTED);

      const now = new Date();
      const updated = await tx.refund.update({
        where: { id: refundId },
        data: {
          status: RefundStatus.REJECTED,
          rejectedByUserId: adminUserId,
          rejectedAt: now,
          rejectionReason: dto.reason.trim(),
          events: {
            create: {
              actorId: adminUserId,
              actorRole: 'ADMIN',
              eventType: 'REFUND_REJECTED',
              fromStatus: existing.status,
              toStatus: RefundStatus.REJECTED,
              note: dto.reason.trim(),
            },
          },
        },
        include: REFUND_FULL_INCLUDE,
      });

      await tx.auditLog.create({
        data: {
          actorId: adminUserId,
          action: 'REFUND_REJECTED',
          entityType: 'Refund',
          entityId: refundId,
          before: { status: existing.status },
          after: { status: RefundStatus.REJECTED, reason: dto.reason.trim() },
        },
      });

      return toRefundDetail(updated, this.simulationAdapter.isLiveExecutionEnabled());
    });
  }

  async authorizeRefund(
    adminUserId: string,
    refundId: string,
    dto: AuthorizeRefundDto,
  ): Promise<RefundDetail> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Refund" WHERE "id" = ${refundId} FOR UPDATE`;
      const existing = await tx.refund.findUnique({
        where: { id: refundId },
        include: { authorization: true },
      });
      if (!existing) {
        throw new NotFoundException('Refund not found');
      }

      // Idempotent replay check
      if (existing.authorization) {
        if (existing.authorization.idempotencyKey === dto.idempotencyKey) {
          const full = await tx.refund.findUniqueOrThrow({
            where: { id: refundId },
            include: REFUND_FULL_INCLUDE,
          });
          return toRefundDetail(full, this.simulationAdapter.isLiveExecutionEnabled());
        }
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: 'DUPLICATE_REFUND_AUTHORIZATION',
          message: 'Refund already has an active authorization.',
        });
      }

      assertValidRefundTransition(existing.status, RefundStatus.AUTHORIZED);

      const idempotencyCollision = await tx.refundAuthorization.findUnique({
        where: { idempotencyKey: dto.idempotencyKey },
        select: { id: true, refundId: true },
      });
      if (idempotencyCollision) {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: 'IDEMPOTENCY_KEY_REUSED',
          message: 'Idempotency key has already been used for another refund authorization.',
        });
      }

      const authRef = this.generateRef('RFA');
      await tx.refundAuthorization.create({
        data: {
          refundId: existing.id,
          authorizedAmountMinor: existing.totalAmountMinor,
          currency: existing.currency,
          paymentAllocationId: existing.paymentAllocationId,
          authorizingUserId: adminUserId,
          authorizationReason: dto.authorizationReason.trim(),
          authorizationRef: authRef,
          idempotencyKey: dto.idempotencyKey.trim(),
        },
      });

      const updated = await tx.refund.update({
        where: { id: refundId },
        data: {
          status: RefundStatus.AUTHORIZED,
          events: {
            create: {
              actorId: adminUserId,
              actorRole: 'ADMIN',
              eventType: 'REFUND_AUTHORIZED',
              fromStatus: existing.status,
              toStatus: RefundStatus.AUTHORIZED,
              amountMinor: existing.totalAmountMinor,
              currency: existing.currency,
              note: `Authorization ${authRef}: ${dto.authorizationReason.trim()}`,
            },
          },
        },
        include: REFUND_FULL_INCLUDE,
      });

      await tx.auditLog.create({
        data: {
          actorId: adminUserId,
          action: 'REFUND_AUTHORIZED',
          entityType: 'Refund',
          entityId: refundId,
          before: { status: existing.status },
          after: {
            status: RefundStatus.AUTHORIZED,
            authorizationRef: authRef,
            authorizedAmountMinor: existing.totalAmountMinor.toString(),
          },
        },
      });

      if (this.refundAccounting) {
        await this.refundAccounting.recordRefundAuthorized(tx, {
          refundId: existing.id,
          vendorOrderId: existing.vendorOrderId,
          sellerProfileId: existing.sellerProfileId,
          authorizedAmountMinor: existing.totalAmountMinor,
          currency: existing.currency,
          actorUserId: adminUserId,
          authorizationRef: authRef,
        });
      }

      return toRefundDetail(updated, this.simulationAdapter.isLiveExecutionEnabled());
    });
  }

  // =========================================================================
  // Safe Simulation Execution (Live Execution Strictly Disabled)
  // =========================================================================

  async executeSimulationRefund(
    adminUserId: string,
    refundId: string,
    dto: ExecuteSimulationRefundDto,
  ): Promise<RefundDetail> {
    const provider = dto.provider ?? RefundProvider.SIMULATION;
    if (provider !== RefundProvider.SIMULATION) {
      throw new ForbiddenException(
        `Provider ${provider} is disabled. Real-money refund execution is disabled in Phase 6.7.`,
      );
    }

    // Tx 1: Lock refund, validate authorization, create PROCESSING attempt, release lock
    const { attemptId, merchantReference, amountMinor, currency } =
      await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "Refund" WHERE "id" = ${refundId} FOR UPDATE`;
        const existing = await tx.refund.findUnique({
          where: { id: refundId },
          include: { authorization: true },
        });
        if (!existing) {
          throw new NotFoundException('Refund not found');
        }
        if (!existing.authorization) {
          throw new ConflictException({
            statusCode: 409,
            error: 'Conflict',
            code: 'REFUND_NOT_AUTHORIZED',
            message: 'Refund must be explicitly authorized before execution.',
          });
        }
        if (
          existing.authorization.authorizedAmountMinor !== existing.totalAmountMinor ||
          existing.authorization.paymentAllocationId !== existing.paymentAllocationId
        ) {
          throw new ConflictException({
            statusCode: 409,
            error: 'Conflict',
            code: 'AUTHORIZATION_SCOPE_MISMATCH',
            message: 'Refund authorization scope does not match refund amount or allocation.',
          });
        }

        assertValidRefundTransition(existing.status, RefundStatus.PROCESSING);

        const mRef = this.generateRef('SIMRF');
        const attempt = await tx.refundAttempt.create({
          data: {
            attemptNumber: this.generateRef('RATT'),
            refundId: existing.id,
            authorizationId: existing.authorization.id,
            environment: this.simulationAdapter.getActiveEnvironment(),
            provider: RefundProvider.SIMULATION,
            merchantReference: mRef,
            amountMinor: existing.authorization.authorizedAmountMinor,
            currency: existing.authorization.currency,
            status: RefundAttemptStatus.INITIATED,
            initiatedAt: new Date(),
          },
        });

        await tx.refund.update({
          where: { id: refundId },
          data: {
            status: RefundStatus.PROCESSING,
            events: {
              create: {
                refundAttemptId: attempt.id,
                actorId: adminUserId,
                actorRole: 'ADMIN',
                eventType: 'REFUND_SIMULATION_INITIATED',
                fromStatus: existing.status,
                toStatus: RefundStatus.PROCESSING,
                provider: RefundProvider.SIMULATION,
                amountMinor: attempt.amountMinor,
                currency: attempt.currency,
                note: `Simulation attempt ${attempt.attemptNumber} initiated.`,
              },
            },
          },
        });

        return {
          attemptId: attempt.id,
          merchantReference: mRef,
          amountMinor: attempt.amountMinor,
          currency: attempt.currency,
        };
      });

    // External/adapter call happens OUTSIDE DB transaction lock
    const result = await this.simulationAdapter.executeRefundInstruction({
      refundId,
      attemptId,
      merchantReference,
      amountMinor,
      currency,
      provider: RefundProvider.SIMULATION,
      simulationMode: dto.simulationMode ?? 'SUCCEED',
    });

    // Tx 2: Persist provider outcome and update state
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Refund" WHERE "id" = ${refundId} FOR UPDATE`;
      const now = new Date();

      if (result.outcome === 'SUCCEEDED') {
        await tx.refundAttempt.update({
          where: { id: attemptId },
          data: {
            status: RefundAttemptStatus.SUCCEEDED,
            providerRequestId: result.providerRequestId,
            providerTransactionRef: result.providerTransactionRef,
            sanitizedProviderMeta: result.sanitizedMeta as Prisma.InputJsonValue,
            completedAt: now,
          },
        });

        const updated = await tx.refund.update({
          where: { id: refundId },
          data: {
            status: RefundStatus.SUCCEEDED,
            succeededAt: now,
            events: {
              create: {
                refundAttemptId: attemptId,
                actorId: adminUserId,
                actorRole: 'SIMULATION',
                eventType: 'REFUND_SIMULATION_SUCCEEDED',
                fromStatus: RefundStatus.PROCESSING,
                toStatus: RefundStatus.SUCCEEDED,
                provider: RefundProvider.SIMULATION,
                providerEventId: `SIM-EV-${merchantReference}`,
                amountMinor,
                currency,
                sanitizedPayload: result.sanitizedMeta as Prisma.InputJsonValue,
                note: `Simulated refund succeeded (${result.providerTransactionRef}). No real money moved.`,
              },
            },
          },
          include: REFUND_FULL_INCLUDE,
        });

        if (this.refundAccounting) {
          await this.refundAccounting.recordVerifiedRefundSucceeded(tx, {
            refundId: updated.id,
            actorUserId: adminUserId,
            actorRole: 'SIMULATION',
            providerTransactionRef: result.providerTransactionRef,
          });
        }

        return toRefundDetail(updated, this.simulationAdapter.isLiveExecutionEnabled());
      }

      if (result.outcome === 'FAILED') {
        await tx.refundAttempt.update({
          where: { id: attemptId },
          data: {
            status: RefundAttemptStatus.FAILED,
            providerRequestId: result.providerRequestId,
            failureCode: result.failureCode ?? 'SIMULATION_FAILED',
            failureDescription: result.failureDescription ?? 'Simulated refund failed.',
            sanitizedProviderMeta: result.sanitizedMeta as Prisma.InputJsonValue,
            completedAt: now,
          },
        });

        const updated = await tx.refund.update({
          where: { id: refundId },
          data: {
            status: RefundStatus.FAILED,
            failedAt: now,
            events: {
              create: {
                refundAttemptId: attemptId,
                actorId: adminUserId,
                actorRole: 'SIMULATION',
                eventType: 'REFUND_SIMULATION_FAILED',
                fromStatus: RefundStatus.PROCESSING,
                toStatus: RefundStatus.FAILED,
                provider: RefundProvider.SIMULATION,
                providerEventId: `SIM-EV-${merchantReference}`,
                amountMinor,
                currency,
                sanitizedPayload: result.sanitizedMeta as Prisma.InputJsonValue,
                note: result.failureDescription ?? 'Simulated refund failed.',
              },
            },
          },
          include: REFUND_FULL_INCLUDE,
        });

        if (this.refundAccounting) {
          await this.refundAccounting.recordVerifiedRefundSucceeded(tx, {
            refundId: updated.id,
            actorUserId: adminUserId,
            actorRole: 'SIMULATION',
            providerTransactionRef: result.providerTransactionRef,
          });
        }

        return toRefundDetail(updated, this.simulationAdapter.isLiveExecutionEnabled());
      }

      if (result.outcome === 'PENDING_CONFIRMATION') {
        await tx.refundAttempt.update({
          where: { id: attemptId },
          data: {
            status: RefundAttemptStatus.AWAITING_PROVIDER,
            providerRequestId: result.providerRequestId,
            sanitizedProviderMeta: result.sanitizedMeta as Prisma.InputJsonValue,
          },
        });

        const full = await tx.refund.findUniqueOrThrow({
          where: { id: refundId },
          include: REFUND_FULL_INCLUDE,
        });
        return toRefundDetail(full, this.simulationAdapter.isLiveExecutionEnabled());
      }

      // UNKNOWN outcome -> RECONCILIATION_REQUIRED
      await tx.refundAttempt.update({
        where: { id: attemptId },
        data: {
          status: RefundAttemptStatus.REQUIRES_RECONCILIATION,
          providerRequestId: result.providerRequestId,
          failureCode: result.failureCode ?? 'UNKNOWN',
          failureDescription: result.failureDescription ?? 'Unknown outcome.',
          sanitizedProviderMeta: result.sanitizedMeta as Prisma.InputJsonValue,
        },
      });

      await tx.refundReconciliationRecord.create({
        data: {
          refundId,
          refundAttemptId: attemptId,
          issueType: RefundReconciliationIssueType.UNKNOWN_PROVIDER_STATUS,
          status: PaymentReconciliationStatus.OPEN,
          expectedAmountMinor: amountMinor,
          currency,
          summary: 'Provider returned unknown status during simulation.',
        },
      });

      const updated = await tx.refund.update({
        where: { id: refundId },
        data: {
          status: RefundStatus.RECONCILIATION_REQUIRED,
          events: {
            create: {
              refundAttemptId: attemptId,
              actorId: adminUserId,
              actorRole: 'SIMULATION',
              eventType: 'REFUND_RECONCILIATION_REQUIRED',
              fromStatus: RefundStatus.PROCESSING,
              toStatus: RefundStatus.RECONCILIATION_REQUIRED,
              provider: RefundProvider.SIMULATION,
              note: 'Unknown provider outcome; reconciliation record created.',
            },
          },
        },
        include: REFUND_FULL_INCLUDE,
      });

      return toRefundDetail(updated, this.simulationAdapter.isLiveExecutionEnabled());
    });
  }

  // =========================================================================
  // Persist-First Callback & Reconciliation Processor
  // =========================================================================

  async processProviderCallback(
    adminUserId: string,
    dto: ProcessRefundCallbackDto,
  ): Promise<{ deduplicated: boolean; refund: RefundDetail }> {
    return this.prisma.$transaction(async (tx) => {
      // 1. Check for duplicate provider event
      const duplicateEvent = await tx.refundEvent.findUnique({
        where: {
          provider_providerEventId: {
            provider: dto.provider,
            providerEventId: dto.providerEventId,
          },
        },
        select: { id: true, refundId: true },
      });

      if (duplicateEvent) {
        const existingRefund = await tx.refund.findUniqueOrThrow({
          where: { id: duplicateEvent.refundId },
          include: REFUND_FULL_INCLUDE,
        });
        return {
          deduplicated: true,
          refund: toRefundDetail(existingRefund, this.simulationAdapter.isLiveExecutionEnabled()),
        };
      }

      const attempt = await tx.refundAttempt.findUnique({
        where: { merchantReference: dto.merchantReference },
      });
      if (!attempt) {
        throw new NotFoundException(`RefundAttempt ${dto.merchantReference} not found.`);
      }

      await tx.$queryRaw`SELECT "id" FROM "Refund" WHERE "id" = ${attempt.refundId} FOR UPDATE`;
      const refund = await tx.refund.findUniqueOrThrow({
        where: { id: attempt.refundId },
      });

      const observedAmountMinor = BigInt(dto.observedAmountMinor);
      const amountMismatch = observedAmountMinor !== attempt.amountMinor;
      const currencyMismatch = dto.currency !== attempt.currency;

      let issueType: RefundReconciliationIssueType | null = null;
      if (amountMismatch) {
        issueType = RefundReconciliationIssueType.AMOUNT_MISMATCH;
      } else if (currencyMismatch) {
        issueType = RefundReconciliationIssueType.CURRENCY_MISMATCH;
      } else if (dto.status === 'REVERSED') {
        issueType = RefundReconciliationIssueType.REVERSED_OR_DISPUTED_REFUND;
      } else if (dto.status === 'UNKNOWN') {
        issueType = RefundReconciliationIssueType.UNKNOWN_PROVIDER_STATUS;
      }

      if (issueType) {
        await tx.refundReconciliationRecord.create({
          data: {
            refundId: refund.id,
            refundAttemptId: attempt.id,
            issueType,
            status: PaymentReconciliationStatus.OPEN,
            expectedAmountMinor: attempt.amountMinor,
            observedAmountMinor,
            currency: dto.currency,
            summary: `Callback discrepancy detected: ${issueType}`,
            details: {
              providerEventId: dto.providerEventId,
              observedStatus: dto.status,
              expectedCurrency: attempt.currency,
              observedCurrency: dto.currency,
            } as Prisma.InputJsonValue,
          },
        });

        await tx.refundAttempt.update({
          where: { id: attempt.id },
          data: { status: RefundAttemptStatus.REQUIRES_RECONCILIATION },
        });

        const updated = await tx.refund.update({
          where: { id: refund.id },
          data: {
            status: RefundStatus.RECONCILIATION_REQUIRED,
            events: {
              create: {
                refundAttemptId: attempt.id,
                actorId: adminUserId,
                actorRole: 'PROVIDER_CALLBACK',
                eventType: 'REFUND_CALLBACK_DISCREPANCY',
                fromStatus: refund.status,
                toStatus: RefundStatus.RECONCILIATION_REQUIRED,
                provider: dto.provider,
                providerEventId: dto.providerEventId,
                amountMinor: observedAmountMinor,
                currency: dto.currency,
                note: `Discrepancy ${issueType}; moved to RECONCILIATION_REQUIRED.`,
              },
            },
          },
          include: REFUND_FULL_INCLUDE,
        });

        if (this.refundAccounting) {
          await this.refundAccounting.recordRefundDiscrepancy(tx, {
            refundId: refund.id,
            expectedAmountMinor: attempt.amountMinor,
            observedAmountMinor,
            currency: dto.currency,
            discrepancyCode: issueType,
            summary: `Refund callback discrepancy: ${issueType}`,
            evidenceRef: dto.providerEventId,
          });
        }

        return {
          deduplicated: false,
          refund: toRefundDetail(updated, this.simulationAdapter.isLiveExecutionEnabled()),
        };
      }

      const now = new Date();
      const targetStatus =
        dto.status === 'SUCCEEDED' ? RefundStatus.SUCCEEDED : RefundStatus.FAILED;

      await tx.refundAttempt.update({
        where: { id: attempt.id },
        data: {
          status:
            dto.status === 'SUCCEEDED'
              ? RefundAttemptStatus.SUCCEEDED
              : RefundAttemptStatus.FAILED,
          providerTransactionRef: dto.providerTransactionRef ?? attempt.providerTransactionRef,
          completedAt: now,
        },
      });

      const updated = await tx.refund.update({
        where: { id: refund.id },
        data: {
          status: targetStatus,
          succeededAt: targetStatus === RefundStatus.SUCCEEDED ? now : refund.succeededAt,
          failedAt: targetStatus === RefundStatus.FAILED ? now : refund.failedAt,
          events: {
            create: {
              refundAttemptId: attempt.id,
              actorId: adminUserId,
              actorRole: 'PROVIDER_CALLBACK',
              eventType: `REFUND_CALLBACK_${dto.status}`,
              fromStatus: refund.status,
              toStatus: targetStatus,
              provider: dto.provider,
              providerEventId: dto.providerEventId,
              amountMinor: observedAmountMinor,
              currency: dto.currency,
              note: `Verified callback processed (${dto.status}).`,
            },
          },
        },
        include: REFUND_FULL_INCLUDE,
      });

      if (this.refundAccounting && targetStatus === RefundStatus.SUCCEEDED) {
        await this.refundAccounting.recordVerifiedRefundSucceeded(tx, {
          refundId: updated.id,
          actorUserId: adminUserId,
          actorRole: 'PROVIDER_CALLBACK',
          providerTransactionRef: dto.providerTransactionRef ?? attempt.providerTransactionRef,
        });
      }

      return {
        deduplicated: false,
        refund: toRefundDetail(updated, this.simulationAdapter.isLiveExecutionEnabled()),
      };
    });
  }

  // =========================================================================
  // Read Endpoints
  // =========================================================================

  async getBuyerRefund(buyerUserId: string, refundId: string): Promise<RefundDetail> {
    const row = await this.prisma.refund.findFirst({
      where: { id: refundId, buyerUserId },
      include: REFUND_FULL_INCLUDE,
    });
    if (!row) {
      throw new NotFoundException('Refund not found');
    }
    return toRefundDetail(row, this.simulationAdapter.isLiveExecutionEnabled());
  }

  async listBuyerOrderRefunds(
    buyerUserId: string,
    vendorOrderId: string,
  ): Promise<RefundDetail[]> {
    const vo = await this.prisma.vendorOrder.findFirst({
      where: { id: vendorOrderId, buyerUserId },
      select: { id: true },
    });
    if (!vo) {
      throw new NotFoundException('Order not found');
    }
    const rows = await this.prisma.refund.findMany({
      where: { vendorOrderId, buyerUserId },
      include: REFUND_FULL_INCLUDE,
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => toRefundDetail(r, this.simulationAdapter.isLiveExecutionEnabled()));
  }

  async listAdminRefunds(query: ListRefundsQueryDto): Promise<RefundListResponse> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const where: Prisma.RefundWhereInput = {
      ...(query.status ? { status: query.status } : {}),
    };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.refund.count({ where }),
      this.prisma.refund.findMany({
        where,
        include: REFUND_FULL_INCLUDE,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return {
      data: rows.map((r) => toRefundDetail(r, this.simulationAdapter.isLiveExecutionEnabled())),
      page,
      pageSize,
      total,
    };
  }

  async getAdminRefund(refundId: string): Promise<RefundDetail> {
    const row = await this.prisma.refund.findUnique({
      where: { id: refundId },
      include: REFUND_FULL_INCLUDE,
    });
    if (!row) {
      throw new NotFoundException('Refund not found');
    }
    return toRefundDetail(row, this.simulationAdapter.isLiveExecutionEnabled());
  }
}

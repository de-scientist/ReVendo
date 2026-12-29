import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  PaymentAttemptStatus,
  PaymentIntentStatus,
  PaymentMethod,
  PaymentProvider,
  PaymentReconciliationStatus,
  Prisma,
} from '@prisma/client';
import {
  AdminPaymentDetailResponse,
  AdminPaymentIntentListResponse,
  AdminReconciliationListResponse,
  AdminReconciliationRecord,
  AdminResolveReconciliationRequestSchema,
  AdminVerifyBankTransferRequestSchema,
  PaginationInputSchema,
  PaybillReconciliationIntakeSchema,
} from '@revendo/contracts';
import { PrismaService } from '../database/prisma.service';
import { ManualBankTransferVerificationAdapter } from './adapters/bank-transfer-verification.adapter';
import { MpesaDarajaSandboxProvider } from './adapters/mpesa-daraja-sandbox.provider';
import { MpesaPaybillReconciliationAdapter } from './adapters/paybill-reconciliation.adapter';
import { PaymentAllocationService } from './payment-allocation.service';
import { PaymentConfigService } from './payment-config.service';
import { EventProcessResult, PaymentEventProcessorService } from './payment-event-processor.service';
import {
  mapPaymentAllocation,
  mapPaymentAttempt,
  mapPaymentEvent,
  mapPaymentIntent,
  mapReconciliationRecord,
} from './payments.mapper';

@Injectable()
export class PaymentReconciliationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly paymentConfig: PaymentConfigService,
    private readonly bankAdapter: ManualBankTransferVerificationAdapter,
    private readonly paybillAdapter: MpesaPaybillReconciliationAdapter,
    private readonly darajaSandbox: MpesaDarajaSandboxProvider,
    private readonly allocationService: PaymentAllocationService,
    private readonly eventProcessor: PaymentEventProcessorService,
  ) {}

  async listAdminPayments(queryInput: unknown): Promise<AdminPaymentIntentListResponse> {
    const parsed = PaginationInputSchema.safeParse(queryInput ?? {});
    if (!parsed.success) {
      throw new BadRequestException('Invalid pagination query');
    }
    const { page, pageSize } = parsed.data;
    const raw = (queryInput ?? {}) as Record<string, unknown>;
    const statusFilter =
      typeof raw.status === 'string' && raw.status.trim()
        ? (raw.status.trim() as PaymentIntentStatus)
        : undefined;

    const where: Prisma.PaymentIntentWhereInput = {
      ...(statusFilter ? { status: statusFilter } : {}),
    };

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.paymentIntent.count({ where }),
      this.prisma.paymentIntent.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          checkoutGroup: { select: { orderNumber: true } },
          buyerUser: { select: { email: true } },
          attempts: { orderBy: { createdAt: 'desc' }, take: 1, select: { status: true } },
          _count: {
            select: {
              attempts: true,
              reconciliations: { where: { status: PaymentReconciliationStatus.OPEN } },
            },
          },
        },
      }),
    ]);

    return {
      data: rows.map((row) => ({
        intent: mapPaymentIntent(row),
        orderNumber: row.checkoutGroup.orderNumber,
        buyerEmail: row.buyerUser.email,
        attemptCount: row._count.attempts,
        latestAttemptStatus: row.attempts[0]?.status ?? null,
        openReconciliationCount: row._count.reconciliations,
      })),
      page,
      pageSize,
      total,
    };
  }

  async getAdminPaymentDetail(paymentIntentId: string): Promise<AdminPaymentDetailResponse> {
    const intent = await this.prisma.paymentIntent.findUnique({
      where: { id: paymentIntentId },
      include: {
        checkoutGroup: { select: { orderNumber: true, status: true, paymentStatus: true } },
        attempts: { orderBy: { createdAt: 'desc' } },
        events: { orderBy: { receivedAt: 'desc' } },
        allocations: { orderBy: { createdAt: 'asc' } },
        reconciliations: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!intent) {
      throw new NotFoundException('Payment intent not found');
    }

    return {
      intent: mapPaymentIntent(intent),
      orderNumber: intent.checkoutGroup.orderNumber,
      orderStatus: intent.checkoutGroup.status,
      paymentStatus: intent.checkoutGroup.paymentStatus,
      attempts: intent.attempts.map(mapPaymentAttempt),
      events: intent.events.map(mapPaymentEvent),
      allocations: intent.allocations.map(mapPaymentAllocation),
      reconciliations: intent.reconciliations.map(mapReconciliationRecord),
    };
  }

  async listReconciliations(queryInput: unknown): Promise<AdminReconciliationListResponse> {
    const parsed = PaginationInputSchema.safeParse(queryInput ?? {});
    if (!parsed.success) {
      throw new BadRequestException('Invalid pagination query');
    }
    const { page, pageSize } = parsed.data;
    const raw = (queryInput ?? {}) as Record<string, unknown>;
    const statusFilter =
      typeof raw.status === 'string' && raw.status.trim()
        ? (raw.status.trim() as PaymentReconciliationStatus)
        : undefined;

    const where: Prisma.PaymentReconciliationRecordWhereInput = {
      ...(statusFilter ? { status: statusFilter } : {}),
    };

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.paymentReconciliationRecord.count({ where }),
      this.prisma.paymentReconciliationRecord.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return {
      data: rows.map(mapReconciliationRecord),
      page,
      pageSize,
      total,
    };
  }

  /**
   * Authorized administrator bank transfer verification.
   * Never allowed for M-Pesa STK attempts; requires explicit bank reference and amount check.
   */
  async verifyBankTransfer(
    adminUserId: string,
    paymentAttemptId: string,
    rawBody: unknown,
    requestMeta?: { ip?: string; userAgent?: string },
  ) {
    const parsed = AdminVerifyBankTransferRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid bank transfer verification request',
      );
    }
    const dto = parsed.data;

    return this.prisma.$transaction(async (tx) => {
      const attempt = await tx.paymentAttempt.findUnique({
        where: { id: paymentAttemptId },
        include: { paymentIntent: true },
      });
      if (!attempt) {
        throw new NotFoundException('Payment attempt not found');
      }
      if (attempt.paymentMethod !== PaymentMethod.BANK_TRANSFER) {
        throw new ConflictException(
          'Manual bank verification is only valid for BANK_TRANSFER attempts.',
        );
      }
      if (attempt.paymentIntent.status === PaymentIntentStatus.SUCCEEDED) {
        throw new ConflictException('Payment intent is already SUCCEEDED.');
      }

      const evaluation = this.bankAdapter.evaluateAdminVerification({
        decision: dto.decision,
        bankReference: dto.bankReference,
        verifiedAmountMinor: BigInt(dto.verifiedAmountMinor),
        currency: dto.currency,
        expectedAmountMinor: attempt.amountMinor,
        adminUserId,
        reason: dto.reason,
      });

      const now = new Date();

      if (evaluation.outcome === 'FAILED') {
        await tx.paymentAttempt.update({
          where: { id: attempt.id },
          data: {
            status: PaymentAttemptStatus.FAILED,
            providerTransactionRef: dto.bankReference,
            lastProviderUpdateAt: now,
            failureCode: 'BANK_VERIFICATION_REJECTED',
            failureDescription: dto.reason.slice(0, 255),
          },
        });
        await tx.paymentIntent.update({
          where: { id: attempt.paymentIntentId },
          data: { status: PaymentIntentStatus.FAILED },
        });
        await tx.checkoutGroup.update({
          where: { id: attempt.checkoutGroupId },
          data: { paymentStatus: 'FAILED' },
        });
        await tx.paymentReconciliationRecord.updateMany({
          where: {
            paymentAttemptId: attempt.id,
            status: PaymentReconciliationStatus.OPEN,
          },
          data: {
            status: PaymentReconciliationStatus.RESOLVED,
            resolvedByUserId: adminUserId,
            resolutionNote: `Rejected: ${dto.reason}`,
            resolvedAt: now,
          },
        });
        await tx.auditLog.create({
          data: {
            actorId: adminUserId,
            action: 'ADMIN_BANK_TRANSFER_REJECTED',
            entityType: 'PaymentAttempt',
            entityId: attempt.id,
            after: { bankReference: dto.bankReference, reason: dto.reason },
            ip: requestMeta?.ip ?? null,
            userAgent: requestMeta?.userAgent ?? null,
          },
        });
        return { verified: false, outcome: 'FAILED', reason: evaluation.reason };
      }

      if (!evaluation.verified || evaluation.outcome !== 'SUCCEEDED') {
        throw new ConflictException(evaluation.reason);
      }

      const alloc = await this.allocationService.allocateVerifiedPayment(tx, {
        paymentIntentId: attempt.paymentIntentId,
        paymentAttemptId: attempt.id,
        providerTransactionRef: dto.bankReference,
        verifiedAmountMinor: BigInt(dto.verifiedAmountMinor),
        verifiedCurrency: dto.currency,
        actorType: 'ADMIN',
        actorUserId: adminUserId,
        now,
      });

      await tx.paymentReconciliationRecord.updateMany({
        where: {
          paymentAttemptId: attempt.id,
          status: PaymentReconciliationStatus.OPEN,
        },
        data: {
          status: PaymentReconciliationStatus.RESOLVED,
          resolvedByUserId: adminUserId,
          resolutionNote: `Verified (${dto.bankReference}): ${dto.reason}`,
          resolvedAt: now,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: adminUserId,
          action: 'ADMIN_BANK_TRANSFER_VERIFIED',
          entityType: 'PaymentAttempt',
          entityId: attempt.id,
          after: {
            bankReference: dto.bankReference,
            verifiedAmountMinor: dto.verifiedAmountMinor,
            allocated: alloc.allocated,
            latePayment: alloc.latePayment,
          },
          ip: requestMeta?.ip ?? null,
          userAgent: requestMeta?.userAgent ?? null,
        },
      });

      return {
        verified: true,
        outcome: alloc.allocated ? 'SUCCEEDED' : 'REQUIRES_RECONCILIATION',
        reason: alloc.reason,
      };
    });
  }

  async resolveReconciliation(
    adminUserId: string,
    recordId: string,
    rawBody: unknown,
    requestMeta?: { ip?: string; userAgent?: string },
  ): Promise<AdminReconciliationRecord> {
    const parsed = AdminResolveReconciliationRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid reconciliation resolution payload',
      );
    }

    const existing = await this.prisma.paymentReconciliationRecord.findUnique({
      where: { id: recordId },
    });
    if (!existing) {
      throw new NotFoundException('Reconciliation record not found');
    }

    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.paymentReconciliationRecord.update({
        where: { id: recordId },
        data: {
          status: parsed.data.status,
          resolvedByUserId: adminUserId,
          resolutionNote: parsed.data.resolutionNote,
          resolvedAt:
            parsed.data.status === 'RESOLVED' || parsed.data.status === 'DISMISSED'
              ? now
              : null,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: adminUserId,
          action: 'ADMIN_PAYMENT_RECONCILIATION_UPDATED',
          entityType: 'PaymentReconciliationRecord',
          entityId: recordId,
          before: { status: existing.status },
          after: {
            status: row.status,
            resolutionNote: parsed.data.resolutionNote,
          },
          ip: requestMeta?.ip ?? null,
          userAgent: requestMeta?.userAgent ?? null,
        },
      });

      return row;
    });

    return mapReconciliationRecord(updated);
  }

  async ingestPaybillReconciliation(
    adminUserId: string,
    rawBody: unknown,
    requestMeta?: { ip?: string; userAgent?: string },
  ): Promise<EventProcessResult> {
    const parsed = PaybillReconciliationIntakeSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid Paybill intake payload',
      );
    }

    const env = this.paymentConfig.getActiveEnvironment();
    if (env === 'PRODUCTION') {
      throw new ConflictException('Production Paybill intake is not authorized.');
    }

    const normalized = this.paybillAdapter.normalizePaybillNotification({
      providerTransactionRef: parsed.data.providerTransactionRef,
      accountReference: parsed.data.accountReference,
      amountMinor: BigInt(parsed.data.amountMinor),
      currency: parsed.data.currency,
      receivingShortcode: parsed.data.receivingShortcode,
      transactionTimestamp: new Date(parsed.data.transactionTimestamp),
      maskedPayerRef: parsed.data.maskedPayerRef,
    });

    const result = await this.eventProcessor.ingestAndProcessEvent(normalized, env, {
      actorUserId: adminUserId,
    });

    await this.prisma.auditLog.create({
      data: {
        actorId: adminUserId,
        action: 'ADMIN_PAYBILL_RECONCILIATION_INTAKE',
        entityType: 'PaymentEvent',
        entityId: result.paymentEventId,
        after: {
          providerTransactionRef: parsed.data.providerTransactionRef,
          accountReference: parsed.data.accountReference,
          processingStatus: result.processingStatus,
        },
        ip: requestMeta?.ip ?? null,
        userAgent: requestMeta?.userAgent ?? null,
      },
    });

    return result;
  }

  async queryAttemptStatus(
    adminUserId: string,
    paymentAttemptId: string,
    requestMeta?: { ip?: string; userAgent?: string },
  ) {
    const attempt = await this.prisma.paymentAttempt.findUnique({
      where: { id: paymentAttemptId },
    });
    if (!attempt) {
      throw new NotFoundException('Payment attempt not found');
    }

    const result =
      attempt.provider === PaymentProvider.MPESA_DARAJA
        ? await this.darajaSandbox.reconcileTransaction({
            environment: attempt.environment,
            providerRequestId: attempt.providerRequestId,
            providerTransactionRef: attempt.providerTransactionRef,
            merchantReference: attempt.merchantReference,
            expectedAmountMinor: attempt.amountMinor,
            expectedCurrency: 'KES',
          })
        : {
            status: 'PENDING' as const,
            summary: `Manual/simulation provider ${attempt.provider} does not support remote status query.`,
          };

    await this.prisma.auditLog.create({
      data: {
        actorId: adminUserId,
        action: 'ADMIN_PAYMENT_STATUS_QUERY',
        entityType: 'PaymentAttempt',
        entityId: attempt.id,
        after: {
          provider: attempt.provider,
          status: result.status,
          summary: result.summary,
        },
        ip: requestMeta?.ip ?? null,
        userAgent: requestMeta?.userAgent ?? null,
      },
    });

    return result;
  }
}

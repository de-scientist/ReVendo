import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CheckoutGroupStatus,
  FulfillmentExceptionStatus,
  FulfillmentMethod,
  FulfillmentStatus,
  InventoryReservationStatus,
  Prisma,
  SellerStatus,
  ShopStatus,
  VendorOrderStatus,
} from '@prisma/client';
import {
  type AdminFulfillmentDetail,
  type AdminFulfillmentListResponse,
  type BuyerFulfillmentResponse,
  type CollectionCodeResponse,
  type VendorFulfillmentResponse,
  bigIntToMinorUnits,
} from '@revendo/contracts';
import { PrismaService } from '../database/prisma.service';
import { TokenHasherService } from '../identity/token-hasher.service';
import { InventoryService } from '../inventory/inventory.service';
import {
  AdminListFulfillmentsQueryDto,
  ConfigureFulfillmentDto,
  ConfirmReceiptDto,
  DeliveryAddressDto,
  DispatchFulfillmentDto,
  MarkDeliveredDto,
  OutForDeliveryDto,
  PrepareFulfillmentDto,
  ReadyFulfillmentDto,
  ReportFulfillmentExceptionDto,
  ResolveFulfillmentExceptionDto,
  VerifyCollectionDto,
} from './fulfillment.dto';
import { FULFILLMENT_FULL_INCLUDE, toFulfillmentDetail } from './fulfillment.mapper';
import {
  assertValidFulfillmentTransition,
  getAllowedVendorActions,
} from './fulfillment.state-machine';

const COLLECTION_CODE_TTL_HOURS = 72;
const COLLECTION_CODE_MAX_ATTEMPTS = 5;

@Injectable()
export class FulfillmentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventoryService: InventoryService,
    private readonly tokenHasher: TokenHasherService,
  ) {}

  // =========================================================================
  // Buyer Read & Actions
  // =========================================================================

  async getBuyerFulfillment(
    buyerUserId: string,
    vendorOrderId: string,
  ): Promise<BuyerFulfillmentResponse> {
    const vo = await this.prisma.vendorOrder.findFirst({
      where: { id: vendorOrderId, buyerUserId },
      include: {
        checkoutGroup: { select: { id: true, paymentStatus: true, status: true } },
        fulfillment: { include: FULFILLMENT_FULL_INCLUDE },
      },
    });

    if (!vo) {
      throw new NotFoundException('Order not found');
    }

    const paymentConfirmed = this.isPaymentConfirmed(vo.checkoutGroup.paymentStatus, vo.status);
    const fulfillment = vo.fulfillment ? toFulfillmentDetail(vo.fulfillment) : null;

    const canConfigureMethod =
      paymentConfirmed &&
      (!fulfillment || fulfillment.status === FulfillmentStatus.PENDING);

    const canConfirmReceipt =
      paymentConfirmed &&
      fulfillment !== null &&
      ((fulfillment.method === FulfillmentMethod.DELIVERY &&
        fulfillment.status === FulfillmentStatus.DELIVERED) ||
        (fulfillment.method === FulfillmentMethod.PICKUP &&
          fulfillment.status === FulfillmentStatus.COLLECTED));

    const canReportException =
      paymentConfirmed &&
      fulfillment !== null &&
      fulfillment.status !== FulfillmentStatus.COMPLETED &&
      fulfillment.status !== FulfillmentStatus.CANCELLED &&
      fulfillment.status !== FulfillmentStatus.EXCEPTION;

    const canViewCollectionCode =
      paymentConfirmed &&
      fulfillment !== null &&
      fulfillment.method === FulfillmentMethod.PICKUP &&
      fulfillment.status === FulfillmentStatus.READY_FOR_PICKUP;

    return {
      vendorOrderId: vo.id,
      vendorOrderNumber: vo.vendorOrderNumber,
      vendorOrderStatus: vo.status,
      checkoutGroupId: vo.checkoutGroupId,
      shopId: vo.shopId,
      shopName: vo.shopName,
      paymentConfirmed,
      canConfigureMethod,
      canConfirmReceipt,
      canReportException,
      canViewCollectionCode,
      fulfillment,
    };
  }

  async configureBuyerFulfillment(
    buyerUserId: string,
    vendorOrderId: string,
    dto: ConfigureFulfillmentDto,
  ): Promise<BuyerFulfillmentResponse> {
    if (dto.method === FulfillmentMethod.DELIVERY && !dto.deliveryAddress) {
      throw new BadRequestException('Delivery address is required when method is DELIVERY.');
    }

    await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const lockedVo = await this.lockPaidVendorOrder(tx, vendorOrderId, { buyerUserId });

      const existing = await tx.fulfillment.findUnique({
        where: { vendorOrderId: lockedVo.id },
      });

      if (existing && existing.status !== FulfillmentStatus.PENDING) {
        throw new ConflictException(
          `Fulfillment method cannot be changed once status is ${existing.status}.`,
        );
      }

      const snapshots = await this.buildMethodSnapshots(
        tx,
        lockedVo.shopId,
        dto.method,
        dto.deliveryAddress,
      );

      if (!existing) {
        const fulfillmentNumber = this.generateFulfillmentNumber(now);
        const created = await tx.fulfillment.create({
          data: {
            fulfillmentNumber,
            vendorOrderId: lockedVo.id,
            checkoutGroupId: lockedVo.checkoutGroupId,
            buyerUserId: lockedVo.buyerUserId,
            sellerProfileId: lockedVo.sellerProfileId,
            shopId: lockedVo.shopId,
            method: dto.method,
            status: FulfillmentStatus.PENDING,
            deliveryAddressSnapshot: snapshots.deliveryAddressSnapshot,
            pickupLocationSnapshot: snapshots.pickupLocationSnapshot,
          },
        });

        await tx.fulfillmentEvent.create({
          data: {
            fulfillmentId: created.id,
            vendorOrderId: lockedVo.id,
            actorId: buyerUserId,
            actorType: 'BUYER',
            eventType: 'FULFILLMENT_CONFIGURED',
            fromStatus: null,
            toStatus: FulfillmentStatus.PENDING,
            metadata: { method: dto.method } as Prisma.InputJsonValue,
          },
        });
      } else {
        await tx.fulfillment.update({
          where: { id: existing.id },
          data: {
            method: dto.method,
            deliveryAddressSnapshot: snapshots.deliveryAddressSnapshot,
            pickupLocationSnapshot: snapshots.pickupLocationSnapshot,
          },
        });

        await tx.fulfillmentEvent.create({
          data: {
            fulfillmentId: existing.id,
            vendorOrderId: lockedVo.id,
            actorId: buyerUserId,
            actorType: 'BUYER',
            eventType: 'FULFILLMENT_METHOD_UPDATED',
            fromStatus: existing.status,
            toStatus: existing.status,
            metadata: { method: dto.method } as Prisma.InputJsonValue,
          },
        });
      }
    });

    return this.getBuyerFulfillment(buyerUserId, vendorOrderId);
  }

  async generateBuyerCollectionCode(
    buyerUserId: string,
    vendorOrderId: string,
  ): Promise<CollectionCodeResponse> {
    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const lockedVo = await this.lockPaidVendorOrder(tx, vendorOrderId, { buyerUserId });

      const lockedFulfillments = await tx.$queryRaw<
        Array<{ id: string; method: string; status: string }>
      >`
        SELECT "id", "method"::text AS "method", "status"::text AS "status"
        FROM "Fulfillment"
        WHERE "vendorOrderId" = ${lockedVo.id}
        FOR UPDATE
      `;

      const fulfillment = lockedFulfillments[0];
      if (!fulfillment) {
        throw new ConflictException('Fulfillment has not been initialized yet.');
      }
      if (fulfillment.method !== FulfillmentMethod.PICKUP) {
        throw new ConflictException('Collection codes are only available for PICKUP fulfillment.');
      }
      if (fulfillment.status !== FulfillmentStatus.READY_FOR_PICKUP) {
        throw new ConflictException(
          `Collection code is only available when order is READY_FOR_PICKUP (current=${fulfillment.status}).`,
        );
      }

      // Revoke any previously active unused codes for this fulfillment
      await tx.collectionVerification.updateMany({
        where: {
          fulfillmentId: fulfillment.id,
          usedAt: null,
          revokedAt: null,
        },
        data: { revokedAt: now },
      });

      const rawCode = this.generateCollectionCode();
      const tokenHash = this.tokenHasher.hashToken(rawCode);
      const expiresAt = new Date(now.getTime() + COLLECTION_CODE_TTL_HOURS * 3600 * 1000);

      const created = await tx.collectionVerification.create({
        data: {
          fulfillmentId: fulfillment.id,
          vendorOrderId: lockedVo.id,
          tokenHash,
          expiresAt,
          maxAttempts: COLLECTION_CODE_MAX_ATTEMPTS,
        },
      });

      await tx.fulfillmentEvent.create({
        data: {
          fulfillmentId: fulfillment.id,
          vendorOrderId: lockedVo.id,
          actorId: buyerUserId,
          actorType: 'BUYER',
          eventType: 'COLLECTION_CODE_ISSUED',
          fromStatus: FulfillmentStatus.READY_FOR_PICKUP,
          toStatus: FulfillmentStatus.READY_FOR_PICKUP,
          verificationMethod: 'SINGLE_USE_COLLECTION_CODE',
          metadata: { expiresAt: expiresAt.toISOString() } as Prisma.InputJsonValue,
        },
      });

      return {
        fulfillmentId: fulfillment.id,
        vendorOrderId: lockedVo.id,
        code: rawCode,
        expiresAt: created.expiresAt.toISOString(),
        usedAt: null,
        attemptCount: created.attemptCount,
        maxAttempts: created.maxAttempts,
      };
    });
  }

  async confirmBuyerReceipt(
    buyerUserId: string,
    vendorOrderId: string,
    dto: ConfirmReceiptDto,
  ): Promise<BuyerFulfillmentResponse> {
    await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const lockedVo = await this.lockPaidVendorOrder(tx, vendorOrderId, { buyerUserId });

      const lockedFulfillments = await tx.$queryRaw<
        Array<{
          id: string;
          method: FulfillmentMethod;
          status: FulfillmentStatus;
          inventoryConsumedAt: Date | null;
        }>
      >`
        SELECT "id", "method"::text AS "method", "status"::text AS "status", "inventoryConsumedAt"
        FROM "Fulfillment"
        WHERE "vendorOrderId" = ${lockedVo.id}
        FOR UPDATE
      `;

      const fulfillment = lockedFulfillments[0];
      if (!fulfillment) {
        throw new ConflictException('Fulfillment has not started for this order.');
      }

      // Idempotent if already completed
      if (fulfillment.status === FulfillmentStatus.COMPLETED) {
        return;
      }

      assertValidFulfillmentTransition(
        fulfillment.method,
        fulfillment.status,
        FulfillmentStatus.COMPLETED,
      );

      if (!fulfillment.inventoryConsumedAt) {
        throw new ConflictException(
          'Buyer confirmation is not allowed before verified handover and inventory consumption.',
        );
      }

      await tx.fulfillment.update({
        where: { id: fulfillment.id },
        data: {
          status: FulfillmentStatus.COMPLETED,
          buyerConfirmedAt: now,
          completedAt: now,
        },
      });

      await tx.fulfillmentEvent.create({
        data: {
          fulfillmentId: fulfillment.id,
          vendorOrderId: lockedVo.id,
          actorId: buyerUserId,
          actorType: 'BUYER',
          eventType:
            fulfillment.method === FulfillmentMethod.DELIVERY
              ? 'BUYER_CONFIRMED_DELIVERY'
              : 'BUYER_CONFIRMED_COLLECTION',
          fromStatus: fulfillment.status,
          toStatus: FulfillmentStatus.COMPLETED,
          verificationMethod: 'BUYER_AUTHENTICATED_CONFIRMATION',
          metadata: dto.notes ? ({ notes: dto.notes } as Prisma.InputJsonValue) : undefined,
        },
      });

      // Transition VendorOrder -> COMPLETED
      if (lockedVo.status !== VendorOrderStatus.COMPLETED) {
        await tx.vendorOrder.update({
          where: { id: lockedVo.id },
          data: { status: VendorOrderStatus.COMPLETED },
        });
        await tx.orderStatusHistory.create({
          data: {
            vendorOrderId: lockedVo.id,
            previousStatus: lockedVo.status,
            newStatus: VendorOrderStatus.COMPLETED,
            actorType: 'BUYER',
            actorUserId: buyerUserId,
            reason: 'BUYER_CONFIRMED_FULFILLMENT',
          },
        });
      }

      // Recompute CheckoutGroup status if all VendorOrders are COMPLETED
      const siblingOrders = await tx.vendorOrder.findMany({
        where: { checkoutGroupId: lockedVo.checkoutGroupId },
        select: { status: true },
      });
      if (siblingOrders.every((s) => s.status === VendorOrderStatus.COMPLETED)) {
        const group = await tx.checkoutGroup.findUnique({
          where: { id: lockedVo.checkoutGroupId },
          select: { status: true },
        });
        if (group && group.status !== CheckoutGroupStatus.COMPLETED) {
          await tx.checkoutGroup.update({
            where: { id: lockedVo.checkoutGroupId },
            data: { status: CheckoutGroupStatus.COMPLETED },
          });
          await tx.checkoutGroupStatusHistory.create({
            data: {
              checkoutGroupId: lockedVo.checkoutGroupId,
              previousStatus: group.status,
              newStatus: CheckoutGroupStatus.COMPLETED,
              actorType: 'BUYER',
              actorUserId: buyerUserId,
              reason: 'ALL_VENDOR_ORDERS_COMPLETED',
            },
          });
        }
      }

      await tx.auditLog.create({
        data: {
          actorId: buyerUserId,
          action: 'FULFILLMENT_COMPLETED_BY_BUYER',
          entityType: 'Fulfillment',
          entityId: fulfillment.id,
          before: { status: fulfillment.status },
          after: { status: FulfillmentStatus.COMPLETED, vendorOrderId: lockedVo.id },
        },
      });
    });

    return this.getBuyerFulfillment(buyerUserId, vendorOrderId);
  }

  async reportBuyerException(
    buyerUserId: string,
    vendorOrderId: string,
    dto: ReportFulfillmentExceptionDto,
  ): Promise<BuyerFulfillmentResponse> {
    await this.reportExceptionInternal(buyerUserId, 'BUYER', vendorOrderId, dto);
    return this.getBuyerFulfillment(buyerUserId, vendorOrderId);
  }

  // =========================================================================
  // Vendor Read & Actions
  // =========================================================================

  async getVendorFulfillment(
    vendorUserId: string,
    vendorOrderId: string,
  ): Promise<VendorFulfillmentResponse> {
    const sellerProfile = await this.requireApprovedSeller(vendorUserId);

    const vo = await this.prisma.vendorOrder.findFirst({
      where: { id: vendorOrderId, sellerProfileId: sellerProfile.id },
      include: {
        checkoutGroup: { select: { id: true, paymentStatus: true, status: true } },
        fulfillment: { include: FULFILLMENT_FULL_INCLUDE },
      },
    });

    if (!vo) {
      throw new NotFoundException('Order not found');
    }

    const paymentConfirmed = this.isPaymentConfirmed(vo.checkoutGroup.paymentStatus, vo.status);
    const fulfillment = vo.fulfillment ? toFulfillmentDetail(vo.fulfillment) : null;
    const allowedActions = getAllowedVendorActions(
      fulfillment?.method ?? FulfillmentMethod.DELIVERY,
      fulfillment?.status ?? null,
      paymentConfirmed,
    );

    return {
      vendorOrderId: vo.id,
      vendorOrderNumber: vo.vendorOrderNumber,
      vendorOrderStatus: vo.status,
      checkoutGroupId: vo.checkoutGroupId,
      paymentConfirmed,
      allowedActions,
      fulfillment,
    };
  }

  async prepareVendorFulfillment(
    vendorUserId: string,
    vendorOrderId: string,
    dto: PrepareFulfillmentDto,
  ): Promise<VendorFulfillmentResponse> {
    const sellerProfile = await this.requireApprovedSeller(vendorUserId);

    await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const lockedVo = await this.lockPaidVendorOrder(tx, vendorOrderId, {
        sellerProfileId: sellerProfile.id,
      });

      const existingRows = await tx.$queryRaw<
        Array<{ id: string; method: FulfillmentMethod; status: FulfillmentStatus }>
      >`
        SELECT "id", "method"::text AS "method", "status"::text AS "status"
        FROM "Fulfillment"
        WHERE "vendorOrderId" = ${lockedVo.id}
        FOR UPDATE
      `;

      let fulfillmentId: string;
      let previousStatus: FulfillmentStatus | null = null;

      if (existingRows.length === 0) {
        if (!dto.method) {
          throw new BadRequestException(
            'Fulfillment method (DELIVERY or PICKUP) is required to initialize fulfillment.',
          );
        }
        const snapshots = await this.buildMethodSnapshots(
          tx,
          lockedVo.shopId,
          dto.method,
          dto.deliveryAddress,
        );

        const created = await tx.fulfillment.create({
          data: {
            fulfillmentNumber: this.generateFulfillmentNumber(now),
            vendorOrderId: lockedVo.id,
            checkoutGroupId: lockedVo.checkoutGroupId,
            buyerUserId: lockedVo.buyerUserId,
            sellerProfileId: lockedVo.sellerProfileId,
            shopId: lockedVo.shopId,
            method: dto.method,
            status: FulfillmentStatus.PREPARING,
            deliveryAddressSnapshot: snapshots.deliveryAddressSnapshot,
            pickupLocationSnapshot: snapshots.pickupLocationSnapshot,
            preparedAt: now,
          },
        });
        fulfillmentId = created.id;
      } else {
        const existing = existingRows[0];
        if (existing.status === FulfillmentStatus.PREPARING) {
          return;
        }
        assertValidFulfillmentTransition(
          existing.method,
          existing.status,
          FulfillmentStatus.PREPARING,
        );
        previousStatus = existing.status;
        fulfillmentId = existing.id;

        await tx.fulfillment.update({
          where: { id: fulfillmentId },
          data: {
            status: FulfillmentStatus.PREPARING,
            preparedAt: now,
          },
        });
      }

      if (lockedVo.status === VendorOrderStatus.PAID) {
        await tx.vendorOrder.update({
          where: { id: lockedVo.id },
          data: { status: VendorOrderStatus.PROCESSING },
        });
        await tx.orderStatusHistory.create({
          data: {
            vendorOrderId: lockedVo.id,
            previousStatus: VendorOrderStatus.PAID,
            newStatus: VendorOrderStatus.PROCESSING,
            actorType: 'VENDOR',
            actorUserId: vendorUserId,
            reason: 'FULFILLMENT_PREPARATION_STARTED',
          },
        });
      }

      await tx.fulfillmentEvent.create({
        data: {
          fulfillmentId,
          vendorOrderId: lockedVo.id,
          actorId: vendorUserId,
          actorType: 'VENDOR',
          eventType: 'PREPARATION_STARTED',
          fromStatus: previousStatus,
          toStatus: FulfillmentStatus.PREPARING,
          metadata: dto.notes ? ({ notes: dto.notes } as Prisma.InputJsonValue) : undefined,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: vendorUserId,
          action: 'FULFILLMENT_PREPARING',
          entityType: 'Fulfillment',
          entityId: fulfillmentId,
          before: { status: previousStatus },
          after: { status: FulfillmentStatus.PREPARING, vendorOrderId: lockedVo.id },
        },
      });
    });

    return this.getVendorFulfillment(vendorUserId, vendorOrderId);
  }

  async markVendorReady(
    vendorUserId: string,
    vendorOrderId: string,
    dto: ReadyFulfillmentDto,
  ): Promise<VendorFulfillmentResponse> {
    const sellerProfile = await this.requireApprovedSeller(vendorUserId);

    await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const lockedVo = await this.lockPaidVendorOrder(tx, vendorOrderId, {
        sellerProfileId: sellerProfile.id,
      });

      const lockedFulfillments = await tx.$queryRaw<
        Array<{
          id: string;
          method: FulfillmentMethod;
          status: FulfillmentStatus;
          pickupLocationSnapshot: Prisma.JsonValue;
        }>
      >`
        SELECT "id", "method"::text AS "method", "status"::text AS "status", "pickupLocationSnapshot"
        FROM "Fulfillment"
        WHERE "vendorOrderId" = ${lockedVo.id}
        FOR UPDATE
      `;

      const fulfillment = lockedFulfillments[0];
      if (!fulfillment) {
        throw new ConflictException('Fulfillment must be prepared before marking ready.');
      }

      const targetStatus =
        fulfillment.method === FulfillmentMethod.PICKUP
          ? FulfillmentStatus.READY_FOR_PICKUP
          : FulfillmentStatus.READY_FOR_HANDOVER;

      if (fulfillment.status === targetStatus) {
        return;
      }

      assertValidFulfillmentTransition(fulfillment.method, fulfillment.status, targetStatus);

      let updatedPickupSnapshot: Prisma.InputJsonValue | undefined;
      if (
        fulfillment.method === FulfillmentMethod.PICKUP &&
        dto.pickupInstructions &&
        fulfillment.pickupLocationSnapshot &&
        typeof fulfillment.pickupLocationSnapshot === 'object'
      ) {
        updatedPickupSnapshot = {
          ...(fulfillment.pickupLocationSnapshot as Record<string, unknown>),
          pickupInstructions: dto.pickupInstructions,
        } as Prisma.InputJsonValue;
      }

      await tx.fulfillment.update({
        where: { id: fulfillment.id },
        data: {
          status: targetStatus,
          readyAt: now,
          ...(updatedPickupSnapshot ? { pickupLocationSnapshot: updatedPickupSnapshot } : {}),
        },
      });

      await tx.fulfillmentEvent.create({
        data: {
          fulfillmentId: fulfillment.id,
          vendorOrderId: lockedVo.id,
          actorId: vendorUserId,
          actorType: 'VENDOR',
          eventType:
            fulfillment.method === FulfillmentMethod.PICKUP
              ? 'READY_FOR_PICKUP'
              : 'READY_FOR_CARRIER_HANDOVER',
          fromStatus: fulfillment.status,
          toStatus: targetStatus,
          metadata: dto.notes ? ({ notes: dto.notes } as Prisma.InputJsonValue) : undefined,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: vendorUserId,
          action:
            fulfillment.method === FulfillmentMethod.PICKUP
              ? 'FULFILLMENT_READY_FOR_PICKUP'
              : 'FULFILLMENT_READY_FOR_HANDOVER',
          entityType: 'Fulfillment',
          entityId: fulfillment.id,
          before: { status: fulfillment.status },
          after: { status: targetStatus, vendorOrderId: lockedVo.id },
        },
      });
    });

    return this.getVendorFulfillment(vendorUserId, vendorOrderId);
  }

  /**
   * DELIVERY handover to carrier/representative.
   * Atomically consumes COMMITTED InventoryReservations for the VendorOrder exactly once.
   */
  async dispatchVendorDelivery(
    vendorUserId: string,
    vendorOrderId: string,
    dto: DispatchFulfillmentDto,
  ): Promise<VendorFulfillmentResponse> {
    const sellerProfile = await this.requireApprovedSeller(vendorUserId);

    await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const lockedVo = await this.lockPaidVendorOrder(tx, vendorOrderId, {
        sellerProfileId: sellerProfile.id,
      });

      const lockedFulfillments = await tx.$queryRaw<
        Array<{
          id: string;
          method: FulfillmentMethod;
          status: FulfillmentStatus;
          inventoryConsumedAt: Date | null;
          carrierName: string | null;
          handoverEvidenceRef: string | null;
        }>
      >`
        SELECT "id", "method"::text AS "method", "status"::text AS "status", "inventoryConsumedAt", "carrierName", "handoverEvidenceRef"
        FROM "Fulfillment"
        WHERE "vendorOrderId" = ${lockedVo.id}
        FOR UPDATE
      `;

      const fulfillment = lockedFulfillments[0];
      if (!fulfillment) {
        throw new ConflictException('Fulfillment must be prepared and marked ready before dispatch.');
      }

      if (fulfillment.method !== FulfillmentMethod.DELIVERY) {
        throw new ConflictException('Dispatch is only valid for DELIVERY fulfillment.');
      }

      // Idempotent retry if already dispatched with identical handover evidence
      if (
        fulfillment.status === FulfillmentStatus.IN_TRANSIT &&
        fulfillment.inventoryConsumedAt !== null &&
        fulfillment.carrierName === dto.carrierName &&
        fulfillment.handoverEvidenceRef === dto.handoverEvidenceRef
      ) {
        return;
      }

      assertValidFulfillmentTransition(
        fulfillment.method,
        fulfillment.status,
        FulfillmentStatus.IN_TRANSIT,
      );

      if (fulfillment.inventoryConsumedAt !== null) {
        throw new ConflictException('Inventory has already been consumed for this fulfillment.');
      }

      const consumption = await this.consumeVendorOrderReservations(tx, lockedVo.id, now);

      await tx.fulfillment.update({
        where: { id: fulfillment.id },
        data: {
          status: FulfillmentStatus.IN_TRANSIT,
          carrierName: dto.carrierName,
          carrierContact: dto.carrierContact ?? null,
          trackingReference: dto.trackingReference ?? null,
          handoverEvidenceRef: dto.handoverEvidenceRef,
          dispatchedAt: now,
          handedOverAt: now,
          inventoryConsumedAt: now,
        },
      });

      await tx.fulfillmentEvent.create({
        data: {
          fulfillmentId: fulfillment.id,
          vendorOrderId: lockedVo.id,
          actorId: vendorUserId,
          actorType: 'VENDOR',
          eventType: 'DELIVERY_HANDOVER_DISPATCHED',
          fromStatus: fulfillment.status,
          toStatus: FulfillmentStatus.IN_TRANSIT,
          verificationMethod: 'VENDOR_CARRIER_HANDOVER',
          evidenceReference: dto.handoverEvidenceRef,
          trackingReference: dto.trackingReference ?? null,
          metadata: {
            carrierName: dto.carrierName,
            consumedReservationCount: consumption.consumedCount,
            ...(dto.notes ? { notes: dto.notes } : {}),
          } as Prisma.InputJsonValue,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: vendorUserId,
          action: 'FULFILLMENT_DISPATCHED_INVENTORY_CONSUMED',
          entityType: 'Fulfillment',
          entityId: fulfillment.id,
          before: { status: fulfillment.status },
          after: {
            status: FulfillmentStatus.IN_TRANSIT,
            vendorOrderId: lockedVo.id,
            consumedReservationIds: consumption.consumedReservationIds,
            consumedOfferQuantities: consumption.consumedOfferQuantities,
          },
        },
      });
    });

    return this.getVendorFulfillment(vendorUserId, vendorOrderId);
  }

  async markVendorOutForDelivery(
    vendorUserId: string,
    vendorOrderId: string,
    dto: OutForDeliveryDto,
  ): Promise<VendorFulfillmentResponse> {
    const sellerProfile = await this.requireApprovedSeller(vendorUserId);

    await this.prisma.$transaction(async (tx) => {
      const lockedVo = await this.lockPaidVendorOrder(tx, vendorOrderId, {
        sellerProfileId: sellerProfile.id,
      });

      const lockedFulfillments = await tx.$queryRaw<
        Array<{ id: string; method: FulfillmentMethod; status: FulfillmentStatus }>
      >`
        SELECT "id", "method"::text AS "method", "status"::text AS "status"
        FROM "Fulfillment"
        WHERE "vendorOrderId" = ${lockedVo.id}
        FOR UPDATE
      `;

      const fulfillment = lockedFulfillments[0];
      if (!fulfillment) {
        throw new ConflictException('Fulfillment not found.');
      }

      if (fulfillment.status === FulfillmentStatus.OUT_FOR_DELIVERY) {
        return;
      }

      assertValidFulfillmentTransition(
        fulfillment.method,
        fulfillment.status,
        FulfillmentStatus.OUT_FOR_DELIVERY,
      );

      await tx.fulfillment.update({
        where: { id: fulfillment.id },
        data: {
          status: FulfillmentStatus.OUT_FOR_DELIVERY,
          ...(dto.trackingReference ? { trackingReference: dto.trackingReference } : {}),
        },
      });

      await tx.fulfillmentEvent.create({
        data: {
          fulfillmentId: fulfillment.id,
          vendorOrderId: lockedVo.id,
          actorId: vendorUserId,
          actorType: 'VENDOR',
          eventType: 'OUT_FOR_DELIVERY',
          fromStatus: fulfillment.status,
          toStatus: FulfillmentStatus.OUT_FOR_DELIVERY,
          evidenceReference: dto.evidenceReference ?? null,
          trackingReference: dto.trackingReference ?? null,
          metadata: dto.notes ? ({ notes: dto.notes } as Prisma.InputJsonValue) : undefined,
        },
      });
    });

    return this.getVendorFulfillment(vendorUserId, vendorOrderId);
  }

  async markVendorDelivered(
    vendorUserId: string,
    vendorOrderId: string,
    dto: MarkDeliveredDto,
  ): Promise<VendorFulfillmentResponse> {
    const sellerProfile = await this.requireApprovedSeller(vendorUserId);

    await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const lockedVo = await this.lockPaidVendorOrder(tx, vendorOrderId, {
        sellerProfileId: sellerProfile.id,
      });

      const lockedFulfillments = await tx.$queryRaw<
        Array<{
          id: string;
          method: FulfillmentMethod;
          status: FulfillmentStatus;
          inventoryConsumedAt: Date | null;
        }>
      >`
        SELECT "id", "method"::text AS "method", "status"::text AS "status", "inventoryConsumedAt"
        FROM "Fulfillment"
        WHERE "vendorOrderId" = ${lockedVo.id}
        FOR UPDATE
      `;

      const fulfillment = lockedFulfillments[0];
      if (!fulfillment) {
        throw new ConflictException('Fulfillment not found.');
      }

      if (fulfillment.status === FulfillmentStatus.DELIVERED) {
        return;
      }

      assertValidFulfillmentTransition(
        fulfillment.method,
        fulfillment.status,
        FulfillmentStatus.DELIVERED,
      );

      if (!fulfillment.inventoryConsumedAt) {
        throw new ConflictException('Cannot mark delivered before carrier dispatch handover.');
      }

      await tx.fulfillment.update({
        where: { id: fulfillment.id },
        data: {
          status: FulfillmentStatus.DELIVERED,
          deliveredAt: now,
          handoverEvidenceRef: dto.evidenceReference,
        },
      });

      await tx.fulfillmentEvent.create({
        data: {
          fulfillmentId: fulfillment.id,
          vendorOrderId: lockedVo.id,
          actorId: vendorUserId,
          actorType: 'VENDOR',
          eventType: 'DELIVERY_RECORDED',
          fromStatus: fulfillment.status,
          toStatus: FulfillmentStatus.DELIVERED,
          verificationMethod: 'CARRIER_DELIVERY_EVIDENCE',
          evidenceReference: dto.evidenceReference,
          metadata: dto.notes ? ({ notes: dto.notes } as Prisma.InputJsonValue) : undefined,
        },
      });
    });

    return this.getVendorFulfillment(vendorUserId, vendorOrderId);
  }

  /**
   * PICKUP collection verification.
   * Verifies single-use collection code hash, records failed attempts durably,
   * and on success atomically consumes COMMITTED InventoryReservations exactly once.
   */
  async verifyVendorCollection(
    vendorUserId: string,
    vendorOrderId: string,
    dto: VerifyCollectionDto,
  ): Promise<VendorFulfillmentResponse> {
    const sellerProfile = await this.requireApprovedSeller(vendorUserId);
    const normalizedCode = dto.collectionCode.trim().toUpperCase();
    const submittedHash = this.tokenHasher.hashToken(normalizedCode);

    // Pre-check and record failed attempts in a committed transaction before throwing
    const preCheck = await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const lockedVo = await this.lockPaidVendorOrder(tx, vendorOrderId, {
        sellerProfileId: sellerProfile.id,
      });

      const lockedFulfillments = await tx.$queryRaw<
        Array<{
          id: string;
          method: FulfillmentMethod;
          status: FulfillmentStatus;
          inventoryConsumedAt: Date | null;
        }>
      >`
        SELECT "id", "method"::text AS "method", "status"::text AS "status", "inventoryConsumedAt"
        FROM "Fulfillment"
        WHERE "vendorOrderId" = ${lockedVo.id}
        FOR UPDATE
      `;

      const fulfillment = lockedFulfillments[0];
      if (!fulfillment) {
        return { ok: false as const, error: new ConflictException('Fulfillment not found.') };
      }

      if (fulfillment.method !== FulfillmentMethod.PICKUP) {
        return {
          ok: false as const,
          error: new ConflictException('Collection verification is only valid for PICKUP.'),
        };
      }

      if (fulfillment.status === FulfillmentStatus.COLLECTED) {
        return { ok: true as const, alreadyCollected: true as const };
      }

      if (fulfillment.status !== FulfillmentStatus.READY_FOR_PICKUP) {
        return {
          ok: false as const,
          error: new ConflictException(
            `Cannot verify collection when fulfillment status is ${fulfillment.status}.`,
          ),
        };
      }

      if (fulfillment.inventoryConsumedAt !== null) {
        return {
          ok: false as const,
          error: new ConflictException('Inventory has already been consumed for this fulfillment.'),
        };
      }

      // Lock latest non-revoked verification for this fulfillment
      const verifications = await tx.$queryRaw<
        Array<{
          id: string;
          tokenHash: string;
          expiresAt: Date;
          usedAt: Date | null;
          attemptCount: number;
          maxAttempts: number;
        }>
      >`
        SELECT "id", "tokenHash", "expiresAt", "usedAt", "attemptCount", "maxAttempts"
        FROM "CollectionVerification"
        WHERE "fulfillmentId" = ${fulfillment.id}
          AND "revokedAt" IS NULL
        ORDER BY "createdAt" DESC
        LIMIT 1
        FOR UPDATE
      `;

      const verification = verifications[0];
      if (!verification) {
        return {
          ok: false as const,
          error: new ConflictException(
            'No active collection verification code exists. Ask the buyer to generate their collection code.',
          ),
        };
      }

      if (verification.usedAt !== null) {
        await tx.fulfillmentEvent.create({
          data: {
            fulfillmentId: fulfillment.id,
            vendorOrderId: lockedVo.id,
            actorId: vendorUserId,
            actorType: 'VENDOR',
            eventType: 'COLLECTION_VERIFICATION_FAILED',
            fromStatus: fulfillment.status,
            toStatus: fulfillment.status,
            verificationMethod: 'SINGLE_USE_COLLECTION_CODE',
            metadata: { reason: 'CODE_ALREADY_USED' } as Prisma.InputJsonValue,
          },
        });
        return {
          ok: false as const,
          error: new ConflictException('Collection verification code has already been used.'),
        };
      }

      if (verification.expiresAt <= now) {
        await tx.fulfillmentEvent.create({
          data: {
            fulfillmentId: fulfillment.id,
            vendorOrderId: lockedVo.id,
            actorId: vendorUserId,
            actorType: 'VENDOR',
            eventType: 'COLLECTION_VERIFICATION_FAILED',
            fromStatus: fulfillment.status,
            toStatus: fulfillment.status,
            verificationMethod: 'SINGLE_USE_COLLECTION_CODE',
            metadata: { reason: 'CODE_EXPIRED' } as Prisma.InputJsonValue,
          },
        });
        return {
          ok: false as const,
          error: new ConflictException('Collection verification code has expired.'),
        };
      }

      if (verification.attemptCount >= verification.maxAttempts) {
        return {
          ok: false as const,
          error: new ConflictException(
            'Maximum collection verification attempts exceeded. Buyer must generate a new code.',
          ),
        };
      }

      const nextAttempts = verification.attemptCount + 1;
      const hashMatches = this.constantTimeEqualHex(verification.tokenHash, submittedHash);

      if (!hashMatches) {
        await tx.collectionVerification.update({
          where: { id: verification.id },
          data: { attemptCount: nextAttempts, lastAttemptAt: now },
        });
        await tx.fulfillmentEvent.create({
          data: {
            fulfillmentId: fulfillment.id,
            vendorOrderId: lockedVo.id,
            actorId: vendorUserId,
            actorType: 'VENDOR',
            eventType: 'COLLECTION_VERIFICATION_FAILED',
            fromStatus: fulfillment.status,
            toStatus: fulfillment.status,
            verificationMethod: 'SINGLE_USE_COLLECTION_CODE',
            metadata: {
              reason: 'INVALID_CODE',
              attemptCount: nextAttempts,
            } as Prisma.InputJsonValue,
          },
        });
        await tx.auditLog.create({
          data: {
            actorId: vendorUserId,
            action: 'COLLECTION_VERIFICATION_FAILED',
            entityType: 'Fulfillment',
            entityId: fulfillment.id,
            after: { attemptCount: nextAttempts },
          },
        });
        return {
          ok: false as const,
          error: new BadRequestException('Invalid collection verification code.'),
        };
      }

      // Valid code: mark used, consume inventory, and transition to COLLECTED
      await tx.collectionVerification.update({
        where: { id: verification.id },
        data: {
          usedAt: now,
          usedByActorId: vendorUserId,
          attemptCount: nextAttempts,
          lastAttemptAt: now,
        },
      });

      const consumption = await this.consumeVendorOrderReservations(tx, lockedVo.id, now);

      await tx.fulfillment.update({
        where: { id: fulfillment.id },
        data: {
          status: FulfillmentStatus.COLLECTED,
          collectedAt: now,
          handedOverAt: now,
          inventoryConsumedAt: now,
          handoverEvidenceRef: dto.evidenceReference ?? `COLLECTION_CODE:${verification.id}`,
        },
      });

      await tx.fulfillmentEvent.create({
        data: {
          fulfillmentId: fulfillment.id,
          vendorOrderId: lockedVo.id,
          actorId: vendorUserId,
          actorType: 'VENDOR',
          eventType: 'PICKUP_COLLECTION_VERIFIED',
          fromStatus: fulfillment.status,
          toStatus: FulfillmentStatus.COLLECTED,
          verificationMethod: 'SINGLE_USE_COLLECTION_CODE',
          evidenceReference: dto.evidenceReference ?? `COLLECTION_CODE:${verification.id}`,
          metadata: {
            consumedReservationCount: consumption.consumedCount,
            ...(dto.notes ? { notes: dto.notes } : {}),
          } as Prisma.InputJsonValue,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: vendorUserId,
          action: 'FULFILLMENT_COLLECTED_INVENTORY_CONSUMED',
          entityType: 'Fulfillment',
          entityId: fulfillment.id,
          before: { status: fulfillment.status },
          after: {
            status: FulfillmentStatus.COLLECTED,
            vendorOrderId: lockedVo.id,
            consumedReservationIds: consumption.consumedReservationIds,
            consumedOfferQuantities: consumption.consumedOfferQuantities,
          },
        },
      });

      return { ok: true as const, alreadyCollected: false as const };
    });

    if (!preCheck.ok) {
      throw preCheck.error;
    }

    return this.getVendorFulfillment(vendorUserId, vendorOrderId);
  }

  async reportVendorException(
    vendorUserId: string,
    vendorOrderId: string,
    dto: ReportFulfillmentExceptionDto,
  ): Promise<VendorFulfillmentResponse> {
    const sellerProfile = await this.requireApprovedSeller(vendorUserId);
    await this.reportExceptionInternal(
      vendorUserId,
      'VENDOR',
      vendorOrderId,
      dto,
      sellerProfile.id,
    );
    return this.getVendorFulfillment(vendorUserId, vendorOrderId);
  }

  // =========================================================================
  // Admin Oversight & Exception Resolution
  // =========================================================================

  async listAdminFulfillments(
    query: AdminListFulfillmentsQueryDto,
  ): Promise<AdminFulfillmentListResponse> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;

    const where: Prisma.FulfillmentWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.method ? { method: query.method } : {}),
      ...(query.exceptionStatus
        ? { exceptions: { some: { status: query.exceptionStatus } } }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.fulfillment.findMany({
        where,
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          vendorOrder: {
            select: {
              vendorOrderNumber: true,
              status: true,
              shopName: true,
              merchandiseSubtotalMinor: true,
            },
          },
          checkoutGroup: {
            select: {
              orderNumber: true,
              paymentStatus: true,
            },
          },
          _count: {
            select: {
              exceptions: { where: { status: FulfillmentExceptionStatus.OPEN } },
            },
          },
        },
      }),
      this.prisma.fulfillment.count({ where }),
    ]);

    return {
      data: rows.map((row) => ({
        id: row.id,
        fulfillmentNumber: row.fulfillmentNumber,
        vendorOrderId: row.vendorOrderId,
        vendorOrderNumber: row.vendorOrder.vendorOrderNumber,
        checkoutGroupId: row.checkoutGroupId,
        checkoutGroupOrderNumber: row.checkoutGroup.orderNumber,
        shopId: row.shopId,
        shopName: row.vendorOrder.shopName,
        method: row.method,
        status: row.status,
        vendorOrderStatus: row.vendorOrder.status,
        paymentStatus: row.checkoutGroup.paymentStatus,
        merchandiseSubtotalMinor: bigIntToMinorUnits(row.vendorOrder.merchandiseSubtotalMinor),
        currency: 'KES',
        inventoryConsumed: row.inventoryConsumedAt !== null,
        openExceptionCount: row._count.exceptions,
        trackingReference: row.trackingReference ?? null,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      })),
      page,
      pageSize,
      total,
    };
  }

  async getAdminFulfillmentDetail(fulfillmentId: string): Promise<AdminFulfillmentDetail> {
    const record = await this.prisma.fulfillment.findUnique({
      where: { id: fulfillmentId },
      include: {
        ...FULFILLMENT_FULL_INCLUDE,
        vendorOrder: {
          select: {
            vendorOrderNumber: true,
            status: true,
            shopName: true,
            merchandiseSubtotalMinor: true,
            reservations: {
              orderBy: { id: 'asc' },
              select: {
                id: true,
                reservationRef: true,
                productOfferId: true,
                quantity: true,
                status: true,
                committedAt: true,
                consumedAt: true,
              },
            },
          },
        },
        checkoutGroup: {
          select: {
            orderNumber: true,
            paymentStatus: true,
          },
        },
      },
    });

    if (!record) {
      throw new NotFoundException('Fulfillment not found');
    }

    return {
      fulfillment: toFulfillmentDetail(record),
      vendorOrderNumber: record.vendorOrder.vendorOrderNumber,
      vendorOrderStatus: record.vendorOrder.status,
      checkoutGroupOrderNumber: record.checkoutGroup.orderNumber,
      paymentStatus: record.checkoutGroup.paymentStatus,
      shopName: record.vendorOrder.shopName,
      merchandiseSubtotalMinor: bigIntToMinorUnits(record.vendorOrder.merchandiseSubtotalMinor),
      currency: 'KES',
      reservations: record.vendorOrder.reservations.map((r) => ({
        id: r.id,
        reservationRef: r.reservationRef,
        productOfferId: r.productOfferId,
        quantity: r.quantity,
        status: r.status,
        committedAt: r.committedAt ? r.committedAt.toISOString() : null,
        consumedAt: r.consumedAt ? r.consumedAt.toISOString() : null,
      })),
    };
  }

  async resolveExceptionAdmin(
    adminUserId: string,
    exceptionId: string,
    dto: ResolveFulfillmentExceptionDto,
  ): Promise<AdminFulfillmentDetail> {
    const fulfillmentId = await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const exception = await tx.fulfillmentException.findUnique({
        where: { id: exceptionId },
      });

      if (!exception) {
        throw new NotFoundException('Fulfillment exception not found');
      }

      if (
        exception.status === FulfillmentExceptionStatus.RESOLVED ||
        exception.status === FulfillmentExceptionStatus.DISMISSED
      ) {
        throw new ConflictException(`Exception is already ${exception.status}.`);
      }

      const lockedFulfillments = await tx.$queryRaw<
        Array<{
          id: string;
          method: FulfillmentMethod;
          status: FulfillmentStatus;
          previousStatusBeforeException: FulfillmentStatus | null;
          inventoryConsumedAt: Date | null;
        }>
      >`
        SELECT "id", "method"::text AS "method", "status"::text AS "status", "previousStatusBeforeException", "inventoryConsumedAt"
        FROM "Fulfillment"
        WHERE "id" = ${exception.fulfillmentId}
        FOR UPDATE
      `;

      const fulfillment = lockedFulfillments[0];
      if (!fulfillment) {
        throw new NotFoundException('Fulfillment not found');
      }

      const targetExceptionStatus =
        dto.decision === 'RESOLVE'
          ? FulfillmentExceptionStatus.RESOLVED
          : FulfillmentExceptionStatus.DISMISSED;

      await tx.fulfillmentException.update({
        where: { id: exception.id },
        data: {
          status: targetExceptionStatus,
          resolvedByUserId: adminUserId,
          resolutionNote: dto.resolutionNote,
          resolvedAt: now,
        },
      });

      const remainingOpen = await tx.fulfillmentException.count({
        where: {
          fulfillmentId: fulfillment.id,
          status: {
            in: [FulfillmentExceptionStatus.OPEN, FulfillmentExceptionStatus.IN_REVIEW],
          },
        },
      });

      let nextStatus = fulfillment.status;
      if (remainingOpen === 0 && fulfillment.status === FulfillmentStatus.EXCEPTION) {
        const candidateStatus =
          dto.restoreStatus ??
          fulfillment.previousStatusBeforeException ??
          FulfillmentStatus.PENDING;

        // Enforce safety: cannot restore to a post-consumption status if inventory wasn't consumed
        const postConsumptionStatuses: FulfillmentStatus[] = [
          FulfillmentStatus.IN_TRANSIT,
          FulfillmentStatus.OUT_FOR_DELIVERY,
          FulfillmentStatus.DELIVERED,
          FulfillmentStatus.COLLECTED,
          FulfillmentStatus.COMPLETED,
        ];
        if (
          postConsumptionStatuses.includes(candidateStatus) &&
          fulfillment.inventoryConsumedAt === null
        ) {
          throw new ConflictException(
            `Cannot restore fulfillment to ${candidateStatus} because inventory has not been consumed.`,
          );
        }

        nextStatus = candidateStatus;
        await tx.fulfillment.update({
          where: { id: fulfillment.id },
          data: {
            status: nextStatus,
            previousStatusBeforeException: null,
          },
        });
      }

      await tx.fulfillmentEvent.create({
        data: {
          fulfillmentId: fulfillment.id,
          vendorOrderId: exception.vendorOrderId,
          actorId: adminUserId,
          actorType: 'ADMIN',
          eventType:
            dto.decision === 'RESOLVE' ? 'EXCEPTION_RESOLVED' : 'EXCEPTION_DISMISSED',
          fromStatus: fulfillment.status,
          toStatus: nextStatus,
          metadata: {
            exceptionId: exception.id,
            resolutionNote: dto.resolutionNote,
          } as Prisma.InputJsonValue,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: adminUserId,
          action:
            dto.decision === 'RESOLVE'
              ? 'FULFILLMENT_EXCEPTION_RESOLVED'
              : 'FULFILLMENT_EXCEPTION_DISMISSED',
          entityType: 'FulfillmentException',
          entityId: exception.id,
          before: {
            exceptionStatus: exception.status,
            fulfillmentStatus: fulfillment.status,
          },
          after: {
            exceptionStatus: targetExceptionStatus,
            fulfillmentStatus: nextStatus,
            resolutionNote: dto.resolutionNote,
          },
        },
      });

      return fulfillment.id;
    });

    return this.getAdminFulfillmentDetail(fulfillmentId);
  }

  // =========================================================================
  // Internal Helpers
  // =========================================================================

  private async reportExceptionInternal(
    actorUserId: string,
    actorType: 'BUYER' | 'VENDOR' | 'ADMIN',
    vendorOrderId: string,
    dto: ReportFulfillmentExceptionDto,
    sellerProfileId?: string,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const lockedVo = await this.lockPaidVendorOrder(
        tx,
        vendorOrderId,
        actorType === 'BUYER'
          ? { buyerUserId: actorUserId }
          : actorType === 'VENDOR'
            ? { sellerProfileId }
            : {},
      );

      const lockedFulfillments = await tx.$queryRaw<
        Array<{
          id: string;
          status: FulfillmentStatus;
          previousStatusBeforeException: FulfillmentStatus | null;
        }>
      >`
        SELECT "id", "status"::text AS "status", "previousStatusBeforeException"
        FROM "Fulfillment"
        WHERE "vendorOrderId" = ${lockedVo.id}
        FOR UPDATE
      `;

      const fulfillment = lockedFulfillments[0];
      if (!fulfillment) {
        throw new ConflictException(
          'Fulfillment must be initialized before reporting a fulfillment exception.',
        );
      }

      if (
        fulfillment.status === FulfillmentStatus.COMPLETED ||
        fulfillment.status === FulfillmentStatus.CANCELLED
      ) {
        throw new ConflictException(
          `Cannot report an exception when fulfillment is ${fulfillment.status}.`,
        );
      }

      const previousStatus =
        fulfillment.status === FulfillmentStatus.EXCEPTION
          ? (fulfillment.previousStatusBeforeException ?? FulfillmentStatus.PENDING)
          : fulfillment.status;

      await tx.fulfillmentException.create({
        data: {
          fulfillmentId: fulfillment.id,
          vendorOrderId: lockedVo.id,
          reportedByUserId: actorUserId,
          reportedByActorType: actorType,
          category: dto.category,
          status: FulfillmentExceptionStatus.OPEN,
          description: dto.description,
          evidenceReference: dto.evidenceReference ?? null,
          previousFulfillmentStatus: previousStatus,
        },
      });

      if (fulfillment.status !== FulfillmentStatus.EXCEPTION) {
        await tx.fulfillment.update({
          where: { id: fulfillment.id },
          data: {
            status: FulfillmentStatus.EXCEPTION,
            previousStatusBeforeException: previousStatus,
          },
        });
      }

      await tx.fulfillmentEvent.create({
        data: {
          fulfillmentId: fulfillment.id,
          vendorOrderId: lockedVo.id,
          actorId: actorUserId,
          actorType,
          eventType: 'EXCEPTION_REPORTED',
          fromStatus: fulfillment.status,
          toStatus: FulfillmentStatus.EXCEPTION,
          evidenceReference: dto.evidenceReference ?? null,
          metadata: {
            category: dto.category,
            description: dto.description,
          } as Prisma.InputJsonValue,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: actorUserId,
          action: 'FULFILLMENT_EXCEPTION_REPORTED',
          entityType: 'Fulfillment',
          entityId: fulfillment.id,
          before: { status: fulfillment.status },
          after: {
            status: FulfillmentStatus.EXCEPTION,
            category: dto.category,
            actorType,
          },
        },
      });
    });
  }

  private async consumeVendorOrderReservations(
    tx: Prisma.TransactionClient,
    vendorOrderId: string,
    now: Date,
  ) {
    const [orderItemsCount, reservations] = await Promise.all([
      tx.orderItem.count({ where: { vendorOrderId } }),
      tx.inventoryReservation.findMany({
        where: { vendorOrderId },
        orderBy: { id: 'asc' },
        select: { id: true, status: true },
      }),
    ]);

    if (reservations.length === 0 || reservations.length !== orderItemsCount) {
      throw new ConflictException(
        'All order items must have active committed inventory reservations before handover.',
      );
    }

    const nonCommitted = reservations.filter(
      (r) => r.status !== InventoryReservationStatus.COMMITTED,
    );
    if (nonCommitted.length > 0) {
      throw new ConflictException(
        'All reservations for this order must be COMMITTED before fulfillment handover.',
      );
    }

    return this.inventoryService.consumeCommittedReservationsForFulfillment(
      tx,
      reservations.map((r) => r.id),
      now,
    );
  }

  private async lockPaidVendorOrder(
    tx: Prisma.TransactionClient,
    vendorOrderId: string,
    scope: { buyerUserId?: string; sellerProfileId?: string },
  ) {
    const rows = await tx.$queryRaw<
      Array<{
        id: string;
        checkoutGroupId: string;
        buyerUserId: string;
        sellerProfileId: string;
        shopId: string;
        status: VendorOrderStatus;
        paymentStatus: string;
      }>
    >`
      SELECT
        vo."id",
        vo."checkoutGroupId",
        vo."buyerUserId",
        vo."sellerProfileId",
        vo."shopId",
        vo."status"::text AS "status",
        cg."paymentStatus"
      FROM "VendorOrder" vo
      INNER JOIN "CheckoutGroup" cg ON cg."id" = vo."checkoutGroupId"
      WHERE vo."id" = ${vendorOrderId}
      FOR UPDATE OF vo
    `;

    const vo = rows[0];
    if (!vo) {
      throw new NotFoundException('Order not found');
    }
    if (scope.buyerUserId && vo.buyerUserId !== scope.buyerUserId) {
      throw new NotFoundException('Order not found');
    }
    if (scope.sellerProfileId && vo.sellerProfileId !== scope.sellerProfileId) {
      throw new NotFoundException('Order not found');
    }

    if (!this.isPaymentConfirmed(vo.paymentStatus, vo.status)) {
      throw new ConflictException({
        statusCode: 409,
        error: 'Conflict',
        code: 'ORDER_NOT_PAID',
        message: 'Unpaid, cancelled, or expired orders cannot enter fulfillment.',
      });
    }

    return vo;
  }

  private async buildMethodSnapshots(
    tx: Prisma.TransactionClient,
    shopId: string,
    method: FulfillmentMethod,
    deliveryAddress?: DeliveryAddressDto,
  ): Promise<{
    deliveryAddressSnapshot: Prisma.InputJsonValue | typeof Prisma.DbNull;
    pickupLocationSnapshot: Prisma.InputJsonValue | typeof Prisma.DbNull;
  }> {
    if (method === FulfillmentMethod.DELIVERY) {
      if (!deliveryAddress) {
        throw new BadRequestException(
          'A valid deliveryAddress is required for DELIVERY fulfillment.',
        );
      }
      return {
        deliveryAddressSnapshot: {
          recipientName: deliveryAddress.recipientName,
          recipientPhone: deliveryAddress.recipientPhone,
          county: deliveryAddress.county,
          town: deliveryAddress.town,
          addressLine: deliveryAddress.addressLine,
          ...(deliveryAddress.deliveryNotes
            ? { deliveryNotes: deliveryAddress.deliveryNotes }
            : {}),
        } as Prisma.InputJsonValue,
        pickupLocationSnapshot: Prisma.DbNull,
      };
    }

    // PICKUP: verify active Shop has verified location fields (never fabricate addresses)
    const shop = await tx.shop.findUnique({
      where: { id: shopId },
      select: {
        id: true,
        name: true,
        status: true,
        county: true,
        town: true,
        publicPhone: true,
      },
    });

    if (!shop || shop.status !== ShopStatus.ACTIVE || !shop.county || !shop.town) {
      throw new ConflictException({
        statusCode: 409,
        error: 'Conflict',
        code: 'SHOP_PICKUP_LOCATION_UNAVAILABLE',
        message:
          'Shop pickup location is not configured on an active shop. Configure shop county and town before using PICKUP.',
      });
    }

    return {
      deliveryAddressSnapshot: Prisma.DbNull,
      pickupLocationSnapshot: {
        shopName: shop.name,
        county: shop.county,
        town: shop.town,
        publicPhone: shop.publicPhone ?? null,
      } as Prisma.InputJsonValue,
    };
  }

  private async requireApprovedSeller(userId: string) {
    const sellerProfile = await this.prisma.sellerProfile.findUnique({
      where: { userId },
      select: { id: true, status: true },
    });
    if (!sellerProfile || sellerProfile.status !== SellerStatus.APPROVED) {
      throw new ForbiddenException(
        'An approved vendor profile is required to manage fulfillment.',
      );
    }
    return sellerProfile;
  }

  private isPaymentConfirmed(paymentStatus: string, vendorOrderStatus: VendorOrderStatus): boolean {
    if (paymentStatus !== 'PAID') {
      return false;
    }
    return (
      vendorOrderStatus === VendorOrderStatus.PAID ||
      vendorOrderStatus === VendorOrderStatus.PROCESSING ||
      vendorOrderStatus === VendorOrderStatus.COMPLETED
    );
  }

  private generateFulfillmentNumber(now: Date): string {
    const year = now.getUTCFullYear();
    const token = crypto.randomBytes(5).toString('hex').toUpperCase();
    return `FUL-${year}-${token}`;
  }

  private generateCollectionCode(): string {
    return crypto.randomBytes(5).toString('hex').toUpperCase();
  }

  private constantTimeEqualHex(a: string, b: string): boolean {
    if (a.length !== b.length) return false;
    const bufA = Buffer.from(a, 'utf8');
    const bufB = Buffer.from(b, 'utf8');
    return crypto.timingSafeEqual(bufA, bufB);
  }
}

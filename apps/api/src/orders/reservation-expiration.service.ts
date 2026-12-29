import { Injectable, Logger } from '@nestjs/common';
import {
  CheckoutGroupStatus,
  InventoryReservationStatus,
  VendorOrderStatus,
} from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { InventoryService } from '../inventory/inventory.service';

export interface ExpirationRunResult {
  expiredReservationCount: number;
  expiredVendorOrderCount: number;
  expiredCheckoutGroupCount: number;
  releasedOfferQuantities: Array<{ productOfferId: string; quantity: number }>;
  backgroundSchedulerOperational: false;
  schedulerNotice: string;
}

@Injectable()
export class ReservationExpirationService {
  private readonly logger = new Logger(ReservationExpirationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly inventoryService: InventoryService,
  ) {}

  /**
   * Idempotently expire all ACTIVE reservations whose expiresAt <= now.
   * Safe under concurrent execution (uses FOR UPDATE SKIP LOCKED) and safe to retry.
   */
  async expireDueReservations(options?: {
    now?: Date;
    checkoutGroupId?: string;
    limit?: number;
  }): Promise<ExpirationRunResult> {
    const now = options?.now ?? new Date();
    const limit = Math.min(Math.max(options?.limit ?? 200, 1), 1000);

    return this.prisma.$transaction(async (tx) => {
      const dueRows = options?.checkoutGroupId
        ? await tx.$queryRaw<
            Array<{ id: string; vendorOrderId: string; checkoutGroupId: string }>
          >`
            SELECT "id", "vendorOrderId", "checkoutGroupId"
            FROM "InventoryReservation"
            WHERE "status" = 'ACTIVE'
              AND "expiresAt" <= ${now}
              AND "checkoutGroupId" = ${options.checkoutGroupId}
            ORDER BY "id" ASC
            LIMIT ${limit}
            FOR UPDATE SKIP LOCKED
          `
        : await tx.$queryRaw<
            Array<{ id: string; vendorOrderId: string; checkoutGroupId: string }>
          >`
            SELECT "id", "vendorOrderId", "checkoutGroupId"
            FROM "InventoryReservation"
            WHERE "status" = 'ACTIVE'
              AND "expiresAt" <= ${now}
            ORDER BY "id" ASC
            LIMIT ${limit}
            FOR UPDATE SKIP LOCKED
          `;

      if (dueRows.length === 0) {
        return {
          expiredReservationCount: 0,
          expiredVendorOrderCount: 0,
          expiredCheckoutGroupCount: 0,
          releasedOfferQuantities: [],
          backgroundSchedulerOperational: false,
          schedulerNotice:
            'Redis/BullMQ is not configured in this environment; expiration runs via explicit processor invocation and lazy enforcement.',
        };
      }

      const releaseResult = await this.inventoryService.releaseReservations(
        tx,
        dueRows.map((r) => r.id),
        'EXPIRED',
        'RESERVATION_TTL_EXPIRED',
        now,
      );

      if (releaseResult.releasedCount > 0) {
        await tx.auditLog.create({
          data: {
            actorId: null,
            action: 'INVENTORY_RESERVATION_EXPIRED',
            entityType: 'InventoryReservation',
            entityId: releaseResult.releasedReservationIds[0],
            after: {
              expiredCount: releaseResult.releasedCount,
              reservationIds: releaseResult.releasedReservationIds,
              releasedOfferQuantities: releaseResult.releasedOfferQuantities,
            },
          },
        });
      }

      const affectedVendorOrderIds = [...new Set(dueRows.map((r) => r.vendorOrderId))].sort();
      let expiredVendorOrderCount = 0;

      for (const vendorOrderId of affectedVendorOrderIds) {
        const voRows = await tx.$queryRaw<
          Array<{ id: string; status: VendorOrderStatus; checkoutGroupId: string }>
        >`
          SELECT "id", "status", "checkoutGroupId"
          FROM "VendorOrder"
          WHERE "id" = ${vendorOrderId}
          FOR UPDATE
        `;
        const vo = voRows[0];
        if (!vo || vo.status !== VendorOrderStatus.AWAITING_PAYMENT) {
          continue;
        }

        const remainingActive = await tx.inventoryReservation.count({
          where: {
            vendorOrderId,
            status: InventoryReservationStatus.ACTIVE,
          },
        });

        if (remainingActive === 0) {
          await tx.vendorOrder.update({
            where: { id: vendorOrderId },
            data: {
              status: VendorOrderStatus.EXPIRED,
              expiredAt: now,
            },
          });

          await tx.orderStatusHistory.create({
            data: {
              vendorOrderId,
              previousStatus: VendorOrderStatus.AWAITING_PAYMENT,
              newStatus: VendorOrderStatus.EXPIRED,
              actorType: 'SYSTEM',
              reason: 'RESERVATION_TTL_EXPIRED',
            },
          });

          await tx.auditLog.create({
            data: {
              actorId: null,
              action: 'VENDOR_ORDER_EXPIRED',
              entityType: 'VendorOrder',
              entityId: vendorOrderId,
              before: { status: VendorOrderStatus.AWAITING_PAYMENT },
              after: { status: VendorOrderStatus.EXPIRED, expiredAt: now.toISOString() },
            },
          });

          expiredVendorOrderCount += 1;
        }
      }

      const affectedGroupIds = [...new Set(dueRows.map((r) => r.checkoutGroupId))].sort();
      let expiredCheckoutGroupCount = 0;

      for (const checkoutGroupId of affectedGroupIds) {
        const cgRows = await tx.$queryRaw<Array<{ id: string; status: CheckoutGroupStatus }>>`
          SELECT "id", "status"
          FROM "CheckoutGroup"
          WHERE "id" = ${checkoutGroupId}
          FOR UPDATE
        `;
        const cg = cgRows[0];
        if (!cg || cg.status !== CheckoutGroupStatus.AWAITING_PAYMENT) {
          continue;
        }

        const childOrders = await tx.vendorOrder.findMany({
          where: { checkoutGroupId },
          select: { status: true },
        });

        const allExpired =
          childOrders.length > 0 &&
          childOrders.every((child) => child.status === VendorOrderStatus.EXPIRED);

        if (allExpired) {
          await tx.checkoutGroup.update({
            where: { id: checkoutGroupId },
            data: {
              status: CheckoutGroupStatus.EXPIRED,
              expiredAt: now,
            },
          });

          await tx.checkoutGroupStatusHistory.create({
            data: {
              checkoutGroupId,
              previousStatus: CheckoutGroupStatus.AWAITING_PAYMENT,
              newStatus: CheckoutGroupStatus.EXPIRED,
              actorType: 'SYSTEM',
              reason: 'RESERVATION_TTL_EXPIRED',
            },
          });

          await tx.auditLog.create({
            data: {
              actorId: null,
              action: 'CHECKOUT_GROUP_EXPIRED',
              entityType: 'CheckoutGroup',
              entityId: checkoutGroupId,
              before: { status: CheckoutGroupStatus.AWAITING_PAYMENT },
              after: { status: CheckoutGroupStatus.EXPIRED, expiredAt: now.toISOString() },
            },
          });

          expiredCheckoutGroupCount += 1;
        }
      }

      if (releaseResult.releasedCount > 0) {
        this.logger.log(
          `Expired ${releaseResult.releasedCount} reservation(s), ${expiredVendorOrderCount} vendor order(s), ${expiredCheckoutGroupCount} checkout group(s).`,
        );
      }

      return {
        expiredReservationCount: releaseResult.releasedCount,
        expiredVendorOrderCount,
        expiredCheckoutGroupCount,
        releasedOfferQuantities: releaseResult.releasedOfferQuantities,
        backgroundSchedulerOperational: false,
        schedulerNotice:
          'Redis/BullMQ is not configured in this environment; expiration runs via explicit processor invocation and lazy enforcement.',
      };
    });
  }
}

import crypto from 'node:crypto';
import { ConflictException, Injectable } from '@nestjs/common';
import { InventoryReservationStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';

export interface LockedOfferStockRow {
  id: string;
  stockQuantity: number;
  reservedQuantity: number;
  priceMinor: bigint;
  currency: string;
  status: string;
}

export interface ReserveStockItemInput {
  productOfferId: string;
  productName: string;
  checkoutGroupId: string;
  vendorOrderId: string;
  orderItemId: string;
  quantity: number;
}

export interface StockValidationIssue {
  code: 'OUT_OF_STOCK' | 'INSUFFICIENT_STOCK';
  message: string;
  productOfferId: string;
  productName: string;
  requestedQuantity: number;
  availableQuantity: number;
}

export interface ReconciliationDiscrepancy {
  productOfferId: string;
  offerReservedQuantity: number;
  activeReservationSum: number;
  stockQuantity: number;
  corrected: boolean;
  requiresOperatorIntervention: boolean;
  reason: string;
}

export interface ReconciliationResult {
  checkedOffers: number;
  discrepanciesFound: number;
  correctedCount: number;
  operatorInterventionCount: number;
  discrepancies: ReconciliationDiscrepancy[];
}

@Injectable()
export class InventoryService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Lock ProductOffer rows in deterministic ascending offerId order using SELECT ... FOR UPDATE.
   */
  async lockOffersForUpdate(
    tx: Prisma.TransactionClient,
    offerIds: string[],
  ): Promise<Map<string, LockedOfferStockRow>> {
    const uniqueSortedIds = [...new Set(offerIds)].sort();
    if (uniqueSortedIds.length === 0) {
      return new Map();
    }

    const rows = await tx.$queryRaw<LockedOfferStockRow[]>`
      SELECT
        "id",
        "stockQuantity",
        "reservedQuantity",
        "priceMinor",
        "currency",
        "status"::text AS "status"
      FROM "ProductOffer"
      WHERE "id" = ANY(${uniqueSortedIds})
      ORDER BY "id" ASC
      FOR UPDATE
    `;

    const map = new Map<string, LockedOfferStockRow>();
    for (const row of rows) {
      map.set(row.id, row);
    }
    return map;
  }

  /**
   * Atomically validate available stock (stockQuantity - reservedQuantity) and create
   * InventoryReservation records while incrementing ProductOffer.reservedQuantity.
   * Caller must have already locked the offers or this method will lock them in deterministic order.
   */
  async reserveForOrderItems(
    tx: Prisma.TransactionClient,
    items: ReserveStockItemInput[],
    expiresAt: Date,
    lockedOffers?: Map<string, LockedOfferStockRow>,
  ) {
    const offersMap =
      lockedOffers ??
      (await this.lockOffersForUpdate(
        tx,
        items.map((item) => item.productOfferId),
      ));

    // Aggregate requested quantities per offerId in case multiple items reference same offer
    const requestedByOffer = new Map<string, number>();
    for (const item of items) {
      requestedByOffer.set(
        item.productOfferId,
        (requestedByOffer.get(item.productOfferId) ?? 0) + item.quantity,
      );
    }

    const issues: StockValidationIssue[] = [];
    for (const item of items) {
      const offer = offersMap.get(item.productOfferId);
      const totalRequestedForOffer = requestedByOffer.get(item.productOfferId) ?? item.quantity;
      const availableQuantity = offer
        ? Math.max(0, offer.stockQuantity - offer.reservedQuantity)
        : 0;

      if (!offer || availableQuantity <= 0) {
        issues.push({
          code: 'OUT_OF_STOCK',
          message: `${item.productName} is currently out of stock.`,
          productOfferId: item.productOfferId,
          productName: item.productName,
          requestedQuantity: totalRequestedForOffer,
          availableQuantity: 0,
        });
      } else if (totalRequestedForOffer > availableQuantity) {
        issues.push({
          code: 'INSUFFICIENT_STOCK',
          message: `Only ${availableQuantity} unit(s) of ${item.productName} are currently available.`,
          productOfferId: item.productOfferId,
          productName: item.productName,
          requestedQuantity: totalRequestedForOffer,
          availableQuantity,
        });
      }
    }

    if (issues.length > 0) {
      throw new ConflictException({
        statusCode: 409,
        error: 'Conflict',
        code: issues[0].code,
        message: issues[0].message,
        issues,
      });
    }

    // Increment reservedQuantity in deterministic offerId ASC order
    const sortedOfferIds = [...requestedByOffer.keys()].sort();
    for (const offerId of sortedOfferIds) {
      const qty = requestedByOffer.get(offerId) ?? 0;
      if (qty <= 0) continue;

      const updatedRows = await tx.$executeRaw`
        UPDATE "ProductOffer"
        SET "reservedQuantity" = "reservedQuantity" + ${qty},
            "updatedAt" = NOW()
        WHERE "id" = ${offerId}
          AND ("stockQuantity" - "reservedQuantity") >= ${qty}
      `;

      if (updatedRows !== 1) {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: 'INSUFFICIENT_STOCK',
          message: 'Insufficient available stock to complete reservation.',
        });
      }
    }

    const createdReservations = [];
    for (const item of items) {
      const reservationRef = `RES-${expiresAt.getUTCFullYear()}-${crypto
        .randomBytes(5)
        .toString('hex')
        .toUpperCase()}`;

      const created = await tx.inventoryReservation.create({
        data: {
          reservationRef,
          productOfferId: item.productOfferId,
          checkoutGroupId: item.checkoutGroupId,
          vendorOrderId: item.vendorOrderId,
          orderItemId: item.orderItemId,
          quantity: item.quantity,
          status: InventoryReservationStatus.ACTIVE,
          expiresAt,
        },
      });
      createdReservations.push(created);
    }

    return createdReservations;
  }

  /**
   * Idempotently release ACTIVE reservations (either RELEASED on cancellation or EXPIRED on TTL).
   * Reservations that are already non-ACTIVE are skipped so stock is never released twice.
   */
  async releaseReservations(
    tx: Prisma.TransactionClient,
    reservationIds: string[],
    targetStatus: 'RELEASED' | 'EXPIRED',
    reason: string,
    now: Date = new Date(),
  ): Promise<{
    releasedCount: number;
    releasedReservationIds: string[];
    releasedOfferQuantities: Array<{ productOfferId: string; quantity: number }>;
  }> {
    const uniqueSortedResIds = [...new Set(reservationIds)].sort();
    if (uniqueSortedResIds.length === 0) {
      return {
        releasedCount: 0,
        releasedReservationIds: [],
        releasedOfferQuantities: [],
      };
    }

    // Lock reservation rows in deterministic order
    const lockedReservations = await tx.$queryRaw<
      Array<{
        id: string;
        productOfferId: string;
        quantity: number;
        status: string;
      }>
    >`
      SELECT
        "id",
        "productOfferId",
        "quantity",
        "status"::text AS "status"
      FROM "InventoryReservation"
      WHERE "id" = ANY(${uniqueSortedResIds})
      ORDER BY "id" ASC
      FOR UPDATE
    `;

    const activeReservations = lockedReservations.filter((r) => r.status === 'ACTIVE');
    if (activeReservations.length === 0) {
      return {
        releasedCount: 0,
        releasedReservationIds: [],
        releasedOfferQuantities: [],
      };
    }

    const releaseByOffer = new Map<string, number>();
    for (const res of activeReservations) {
      releaseByOffer.set(
        res.productOfferId,
        (releaseByOffer.get(res.productOfferId) ?? 0) + res.quantity,
      );
    }

    const sortedOfferIds = [...releaseByOffer.keys()].sort();
    await this.lockOffersForUpdate(tx, sortedOfferIds);

    for (const offerId of sortedOfferIds) {
      const releaseQty = releaseByOffer.get(offerId) ?? 0;
      if (releaseQty <= 0) continue;

      const updated = await tx.$executeRaw`
        UPDATE "ProductOffer"
        SET "reservedQuantity" = "reservedQuantity" - ${releaseQty},
            "updatedAt" = NOW()
        WHERE "id" = ${offerId}
          AND "reservedQuantity" >= ${releaseQty}
      `;

      if (updated !== 1) {
        throw new ConflictException(
          `Inventory release invariant failure for offer ${offerId}: reservedQuantity below release amount.`,
        );
      }
    }

    const activeIds = activeReservations.map((r) => r.id);
    await tx.inventoryReservation.updateMany({
      where: {
        id: { in: activeIds },
        status: InventoryReservationStatus.ACTIVE,
      },
      data: {
        status:
          targetStatus === 'EXPIRED'
            ? InventoryReservationStatus.EXPIRED
            : InventoryReservationStatus.RELEASED,
        releasedAt: targetStatus === 'RELEASED' ? now : undefined,
        expiredAt: targetStatus === 'EXPIRED' ? now : undefined,
        releaseReason: reason,
      },
    });

    return {
      releasedCount: activeIds.length,
      releasedReservationIds: activeIds,
      releasedOfferQuantities: sortedOfferIds.map((productOfferId) => ({
        productOfferId,
        quantity: releaseByOffer.get(productOfferId) ?? 0,
      })),
    };
  }

  /**
   * Reconcile ProductOffer.reservedQuantity against SUM(ACTIVE InventoryReservation.quantity).
   * Preserves evidence in AuditLog; only applies deterministic safe corrections where
   * activeReservationSum <= stockQuantity.
   */
  async reconcileReservedQuantities(actorUserId?: string): Promise<ReconciliationResult> {
    return this.prisma.$transaction(async (tx) => {
      const mismatched = await tx.$queryRaw<
        Array<{
          offerId: string;
          stockQuantity: number;
          offerReservedQuantity: number;
          activeReservationSum: bigint | number;
        }>
      >`
        SELECT
          o."id" AS "offerId",
          o."stockQuantity",
          o."reservedQuantity" AS "offerReservedQuantity",
          COALESCE(SUM(r."quantity") FILTER (WHERE r."status" = 'ACTIVE'), 0) AS "activeReservationSum"
        FROM "ProductOffer" o
        LEFT JOIN "InventoryReservation" r ON r."productOfferId" = o."id"
        GROUP BY o."id", o."stockQuantity", o."reservedQuantity"
        HAVING o."reservedQuantity" <> COALESCE(SUM(r."quantity") FILTER (WHERE r."status" = 'ACTIVE'), 0)
        ORDER BY o."id" ASC
      `;

      const totalOffersCount = await tx.productOffer.count();
      const discrepancies: ReconciliationDiscrepancy[] = [];
      let correctedCount = 0;
      let operatorInterventionCount = 0;

      if (mismatched.length > 0) {
        await this.lockOffersForUpdate(
          tx,
          mismatched.map((m) => m.offerId),
        );
      }

      for (const row of mismatched) {
        const activeSum = Number(row.activeReservationSum);
        const safeToCorrect = activeSum >= 0 && activeSum <= row.stockQuantity;

        if (safeToCorrect) {
          await tx.productOffer.update({
            where: { id: row.offerId },
            data: { reservedQuantity: activeSum },
          });
          correctedCount += 1;

          await tx.auditLog.create({
            data: {
              actorId: actorUserId ?? null,
              action: 'RESERVATION_RECONCILIATION_CORRECTED',
              entityType: 'ProductOffer',
              entityId: row.offerId,
              before: {
                reservedQuantity: row.offerReservedQuantity,
                stockQuantity: row.stockQuantity,
              },
              after: {
                reservedQuantity: activeSum,
                activeReservationSum: activeSum,
              },
            },
          });

          discrepancies.push({
            productOfferId: row.offerId,
            offerReservedQuantity: row.offerReservedQuantity,
            activeReservationSum: activeSum,
            stockQuantity: row.stockQuantity,
            corrected: true,
            requiresOperatorIntervention: false,
            reason: 'Deterministic mismatch corrected to match ACTIVE InventoryReservation sum.',
          });
        } else {
          operatorInterventionCount += 1;

          await tx.auditLog.create({
            data: {
              actorId: actorUserId ?? null,
              action: 'RESERVATION_RECONCILIATION_DISCREPANCY',
              entityType: 'ProductOffer',
              entityId: row.offerId,
              before: {
                reservedQuantity: row.offerReservedQuantity,
                stockQuantity: row.stockQuantity,
              },
              after: {
                activeReservationSum: activeSum,
                requiresOperatorIntervention: true,
              },
            },
          });

          discrepancies.push({
            productOfferId: row.offerId,
            offerReservedQuantity: row.offerReservedQuantity,
            activeReservationSum: activeSum,
            stockQuantity: row.stockQuantity,
            corrected: false,
            requiresOperatorIntervention: true,
            reason:
              'ACTIVE reservation sum exceeds physical stockQuantity; requires manual operator intervention.',
          });
        }
      }

      return {
        checkedOffers: totalOffersCount,
        discrepanciesFound: discrepancies.length,
        correctedCount,
        operatorInterventionCount,
        discrepancies,
      };
    });
  }
}

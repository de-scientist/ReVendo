import { Injectable, Optional } from '@nestjs/common';
import {
  CheckoutGroupStatus,
  InventoryReservationStatus,
  PaymentAllocationStatus,
  PaymentAttemptStatus,
  PaymentIntentStatus,
  PaymentReconciliationIssueType,
  PaymentReconciliationStatus,
  Prisma,
  VendorOrderStatus,
} from '@prisma/client';
import { FinancialPostingService } from '../finance/financial-posting.service';
import { NotificationsService } from '../notifications/notifications.service';

export interface AllocationOutcome {
  allocated: boolean;
  latePayment: boolean;
  alreadyAllocated: boolean;
  reason: string;
}

@Injectable()
export class PaymentAllocationService {
  constructor(
    @Optional() private readonly financialPosting?: FinancialPostingService,
    @Optional() private readonly notificationsService?: NotificationsService,
  ) {}
  /**
   * Atomically allocate verified payment funds across all VendorOrders in a CheckoutGroup,
   * transition orders to PAID, and commit ACTIVE InventoryReservations to COMMITTED.
   *
   * Payment confirmation does NOT decrement physical stockQuantity or reservedQuantity;
   * physical stock consumption is deferred to an explicit fulfillment operation.
   *
   * Must be called inside an active Prisma transaction (`tx`).
   */
  async allocateVerifiedPayment(
    tx: Prisma.TransactionClient,
    params: {
      paymentIntentId: string;
      paymentAttemptId: string;
      paymentEventId?: string;
      providerTransactionRef?: string | null;
      verifiedAmountMinor: bigint;
      verifiedCurrency: string;
      actorType: 'PROVIDER_WEBHOOK' | 'ADMIN' | 'SIMULATION';
      actorUserId?: string;
      now?: Date;
    },
  ): Promise<AllocationOutcome> {
    const now = params.now ?? new Date();

    // 1. Lock PaymentIntent
    const lockedIntents = await tx.$queryRaw<
      Array<{
        id: string;
        checkoutGroupId: string;
        amountMinor: bigint;
        capturedAmountMinor: bigint;
        currency: string;
        status: string;
        environment: string;
      }>
    >`
      SELECT "id", "checkoutGroupId", "amountMinor", "capturedAmountMinor", "currency", "status"::text AS "status", "environment"::text AS "environment"
      FROM "PaymentIntent"
      WHERE "id" = ${params.paymentIntentId}
      FOR UPDATE
    `;

    const intent = lockedIntents[0];
    if (!intent) {
      throw new Error(`PaymentIntent ${params.paymentIntentId} not found`);
    }

    if (intent.status === PaymentIntentStatus.SUCCEEDED) {
      return {
        allocated: true,
        latePayment: false,
        alreadyAllocated: true,
        reason: 'PaymentIntent already SUCCEEDED and allocated.',
      };
    }

    // 2. Lock CheckoutGroup
    const lockedGroups = await tx.$queryRaw<
      Array<{
        id: string;
        orderNumber: string;
        buyerUserId: string;
        status: string;
        paymentStatus: string;
        currency: string;
        merchandiseSubtotalMinor: bigint;
        reservationExpiresAt: Date;
      }>
    >`
      SELECT "id", "orderNumber", "buyerUserId", "status"::text AS "status", "paymentStatus", "currency", "merchandiseSubtotalMinor", "reservationExpiresAt"
      FROM "CheckoutGroup"
      WHERE "id" = ${intent.checkoutGroupId}
      FOR UPDATE
    `;

    const group = lockedGroups[0];
    if (!group) {
      throw new Error(`CheckoutGroup ${intent.checkoutGroupId} not found`);
    }

    // 3. Lock VendorOrders in deterministic ascending ID order
    const vendorOrders = await tx.$queryRaw<
      Array<{
        id: string;
        vendorOrderNumber: string;
        sellerProfileId: string;
        status: string;
        currency: string;
        merchandiseSubtotalMinor: bigint;
      }>
    >`
      SELECT "id", "vendorOrderNumber", "sellerProfileId", "status"::text AS "status", "currency", "merchandiseSubtotalMinor"
      FROM "VendorOrder"
      WHERE "checkoutGroupId" = ${group.id}
      ORDER BY "id" ASC
      FOR UPDATE
    `;

    if (vendorOrders.length === 0) {
      throw new Error(`CheckoutGroup ${group.id} has no VendorOrders`);
    }

    // 4. Reconcile VendorOrder sum & currency against PaymentIntent & verified amount
    const orderTotal = vendorOrders.reduce((acc, vo) => acc + vo.merchandiseSubtotalMinor, 0n);
    const currencyMatches =
      group.currency === intent.currency &&
      params.verifiedCurrency === intent.currency &&
      vendorOrders.every((vo) => vo.currency === intent.currency);
    if (
      !currencyMatches ||
      orderTotal !== intent.amountMinor ||
      params.verifiedAmountMinor !== intent.amountMinor
    ) {
      await tx.paymentIntent.update({
        where: { id: intent.id },
        data: { status: PaymentIntentStatus.REQUIRES_RECONCILIATION },
      });
      await tx.paymentAttempt.update({
        where: { id: params.paymentAttemptId },
        data: {
          status: PaymentAttemptStatus.REQUIRES_RECONCILIATION,
          providerTransactionRef: params.providerTransactionRef ?? undefined,
          lastProviderUpdateAt: now,
        },
      });
      await tx.paymentReconciliationRecord.create({
        data: {
          environment: intent.environment as never,
          issueType: PaymentReconciliationIssueType.AMOUNT_MISMATCH,
          status: PaymentReconciliationStatus.OPEN,
          provider: (await tx.paymentAttempt.findUniqueOrThrow({
            where: { id: params.paymentAttemptId },
            select: { provider: true },
          })).provider,
          paymentIntentId: intent.id,
          paymentAttemptId: params.paymentAttemptId,
          paymentEventId: params.paymentEventId ?? null,
          checkoutGroupId: group.id,
          providerTransactionRef: params.providerTransactionRef ?? null,
          expectedAmountMinor: intent.amountMinor,
          observedAmountMinor: params.verifiedAmountMinor,
          currency: intent.currency,
          summary: `Verified amount (${params.verifiedAmountMinor}) or VendorOrder sum (${orderTotal}) does not match PaymentIntent (${intent.amountMinor}).`,
        },
      });
      return {
        allocated: false,
        latePayment: false,
        alreadyAllocated: false,
        reason: 'Amount reconciliation mismatch.',
      };
    }

    // 5. Lock and verify reservation & order eligibility (Domain J 14.1: Late payment after expiry)
    const reservations = await tx.$queryRaw<
      Array<{
        id: string;
        productOfferId: string;
        quantity: number;
        status: string;
        expiresAt: Date;
      }>
    >`
      SELECT "id", "productOfferId", "quantity", "status"::text AS "status", "expiresAt"
      FROM "InventoryReservation"
      WHERE "checkoutGroupId" = ${group.id}
      ORDER BY "id" ASC
      FOR UPDATE
    `;

    const isOrderPayable =
      (group.status === CheckoutGroupStatus.AWAITING_PAYMENT ||
        group.status === CheckoutGroupStatus.PAYMENT_PENDING) &&
      vendorOrders.every(
        (vo) =>
          vo.status === VendorOrderStatus.AWAITING_PAYMENT ||
          vo.status === VendorOrderStatus.PAYMENT_PENDING,
      );
    const isReservationValid =
      group.reservationExpiresAt > now &&
      reservations.length > 0 &&
      reservations.every(
        (r) => r.status === InventoryReservationStatus.ACTIVE && r.expiresAt > now,
      );

    if (!isOrderPayable || !isReservationValid) {
      // Preserve provider evidence, mark reconciliation required, NEVER fulfill or recreate reservations.
      const attempt = await tx.paymentAttempt.update({
        where: { id: params.paymentAttemptId },
        data: {
          status: PaymentAttemptStatus.REQUIRES_RECONCILIATION,
          providerTransactionRef: params.providerTransactionRef ?? undefined,
          lastProviderUpdateAt: now,
        },
        select: { provider: true },
      });

      await tx.paymentIntent.update({
        where: { id: intent.id },
        data: {
          status: PaymentIntentStatus.REQUIRES_RECONCILIATION,
          capturedAmountMinor: params.verifiedAmountMinor,
        },
      });

      await tx.checkoutGroup.update({
        where: { id: group.id },
        data: { paymentStatus: 'REQUIRES_RECONCILIATION' },
      });

      await tx.paymentReconciliationRecord.create({
        data: {
          environment: intent.environment as never,
          issueType: PaymentReconciliationIssueType.LATE_PAYMENT_AFTER_EXPIRY,
          status: PaymentReconciliationStatus.OPEN,
          provider: attempt.provider,
          paymentIntentId: intent.id,
          paymentAttemptId: params.paymentAttemptId,
          paymentEventId: params.paymentEventId ?? null,
          checkoutGroupId: group.id,
          providerTransactionRef: params.providerTransactionRef ?? null,
          expectedAmountMinor: intent.amountMinor,
          observedAmountMinor: params.verifiedAmountMinor,
          currency: intent.currency,
          summary: `Verified payment arrived after order/reservation expiry (orderStatus=${group.status}). Manual reconciliation required.`,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: params.actorUserId ?? null,
          action: 'PAYMENT_LATE_RECONCILIATION_REQUIRED',
          entityType: 'PaymentIntent',
          entityId: intent.id,
          after: {
            checkoutGroupId: group.id,
            orderStatus: group.status,
            providerTransactionRef: params.providerTransactionRef ?? null,
          },
        },
      });

      return {
        allocated: false,
        latePayment: true,
        alreadyAllocated: false,
        reason: 'Verified payment arrived after reservation or order expiry.',
      };
    }

    // 6. Lock ProductOffers in ascending order before consuming reservations
    const offerIds = [...new Set(reservations.map((r) => r.productOfferId))].sort();
    if (offerIds.length > 0) {
      await tx.$queryRaw`
        SELECT "id" FROM "ProductOffer"
        WHERE "id" = ANY(${offerIds})
        ORDER BY "id" ASC
        FOR UPDATE
      `;
    }

    // 7. Create PaymentAllocations atomically (1 per VendorOrder)
    for (const vo of vendorOrders) {
      await tx.paymentAllocation.create({
        data: {
          paymentIntentId: intent.id,
          paymentAttemptId: params.paymentAttemptId,
          checkoutGroupId: group.id,
          vendorOrderId: vo.id,
          allocatedAmountMinor: vo.merchandiseSubtotalMinor,
          currency: vo.currency,
          status: PaymentAllocationStatus.ALLOCATED,
        },
      });

      await tx.vendorOrder.update({
        where: { id: vo.id },
        data: { status: VendorOrderStatus.PAID },
      });

      await tx.orderStatusHistory.create({
        data: {
          vendorOrderId: vo.id,
          previousStatus: vo.status as VendorOrderStatus,
          newStatus: VendorOrderStatus.PAID,
          actorType: params.actorType,
          actorUserId: params.actorUserId ?? null,
          reason: `Payment verified and allocated (${params.providerTransactionRef ?? params.paymentAttemptId}).`,
        },
      });
    }

    // 8. Commit InventoryReservations (ACTIVE -> COMMITTED); preserve physical stockQuantity and reservedQuantity
    for (const res of reservations) {
      const updatedRes = await tx.inventoryReservation.updateMany({
        where: {
          id: res.id,
          status: InventoryReservationStatus.ACTIVE,
          expiresAt: { gt: now },
        },
        data: {
          status: InventoryReservationStatus.COMMITTED,
          committedAt: now,
        },
      });
      if (updatedRes.count !== 1) {
        throw new Error(`Failed to commit InventoryReservation ${res.id}; concurrent state change.`);
      }
    }

    // 9. Update PaymentAttempt, PaymentIntent, CheckoutGroup
    await tx.paymentAttempt.update({
      where: { id: params.paymentAttemptId },
      data: {
        status: PaymentAttemptStatus.SUCCEEDED,
        providerTransactionRef: params.providerTransactionRef ?? undefined,
        lastProviderUpdateAt: now,
      },
    });

    await tx.paymentIntent.update({
      where: { id: intent.id },
      data: {
        status: PaymentIntentStatus.SUCCEEDED,
        capturedAmountMinor: params.verifiedAmountMinor,
        completedAt: now,
      },
    });

    await tx.checkoutGroup.update({
      where: { id: group.id },
      data: {
        status: CheckoutGroupStatus.PAID,
        paymentStatus: 'PAID',
      },
    });

    await tx.checkoutGroupStatusHistory.create({
      data: {
        checkoutGroupId: group.id,
        previousStatus: group.status as CheckoutGroupStatus,
        newStatus: CheckoutGroupStatus.PAID,
        actorType: params.actorType,
        actorUserId: params.actorUserId ?? null,
        reason: `Verified payment allocated across ${vendorOrders.length} vendor order(s).`,
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: params.actorUserId ?? null,
        action: 'PAYMENT_VERIFIED_AND_ALLOCATED',
        entityType: 'PaymentIntent',
        entityId: intent.id,
        after: {
          checkoutGroupId: group.id,
          vendorOrderCount: vendorOrders.length,
          allocatedAmountMinor: params.verifiedAmountMinor.toString(),
          providerTransactionRef: params.providerTransactionRef ?? null,
        },
      },
    });

    if (this.notificationsService) {
      await this.notificationsService.enqueueNotificationInTx(tx, {
        recipientUserId: group.buyerUserId,
        recipientRole: 'BUYER',
        type: 'PAYMENT_CONFIRMED',
        title: `Payment confirmed for order ${group.orderNumber}`,
        body: `Your payment for order ${group.orderNumber} has been verified and allocated.`,
        entityType: 'CheckoutGroup',
        entityId: group.id,
        dedupeKey: `payment-confirmed:${intent.id}:buyer`,
        metadata: {
          checkoutGroupId: group.id,
          orderNumber: group.orderNumber,
          paymentIntentId: intent.id,
        },
      });

      for (const vo of vendorOrders) {
        const seller = await tx.sellerProfile.findUnique({
          where: { id: vo.sellerProfileId },
          select: { userId: true },
        });
        if (seller) {
          await this.notificationsService.enqueueNotificationInTx(tx, {
            recipientUserId: seller.userId,
            recipientRole: 'VENDOR',
            type: 'VENDOR_PAYMENT_CONFIRMED',
            title: `Payment confirmed for ${vo.vendorOrderNumber}`,
            body: `Payment has been confirmed for order ${vo.vendorOrderNumber}. You may now proceed with fulfillment.`,
            entityType: 'VendorOrder',
            entityId: vo.id,
            dedupeKey: `vendor-payment-confirmed:${vo.id}`,
            metadata: {
              vendorOrderId: vo.id,
              vendorOrderNumber: vo.vendorOrderNumber,
              checkoutGroupId: group.id,
            },
          });
        }
      }
    }

    if (this.financialPosting) {
      await this.financialPosting.recordVerifiedPaymentCapture(tx, {
        paymentIntentId: intent.id,
        checkoutGroupId: group.id,
        verifiedAmountMinor: params.verifiedAmountMinor,
        currency: intent.currency,
        providerTransactionRef: params.providerTransactionRef ?? null,
        actorType: params.actorType,
        actorUserId: params.actorUserId ?? null,
      });
    }

    return {
      allocated: true,
      latePayment: false,
      alreadyAllocated: false,
      reason: 'Payment verified and allocated.',
    };
  }
}

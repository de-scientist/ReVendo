import { Prisma } from '@prisma/client';
import { type RefundDetail, bigIntToMinorUnits } from '@revendo/contracts';

export const REFUND_FULL_INCLUDE = {
  items: { orderBy: { id: 'asc' } },
  authorization: true,
  attempts: { orderBy: { createdAt: 'asc' } },
  events: { orderBy: { createdAt: 'asc' } },
} satisfies Prisma.RefundInclude;

export type RefundWithRelations = Prisma.RefundGetPayload<{
  include: typeof REFUND_FULL_INCLUDE;
}>;

export function toRefundDetail(
  row: RefundWithRelations,
  liveExecutionEnabled = false,
): RefundDetail {
  return {
    id: row.id,
    refundNumber: row.refundNumber,
    checkoutGroupId: row.checkoutGroupId,
    vendorOrderId: row.vendorOrderId,
    paymentIntentId: row.paymentIntentId,
    paymentAllocationId: row.paymentAllocationId,
    returnRequestId: row.returnRequestId,
    buyerUserId: row.buyerUserId,
    sellerProfileId: row.sellerProfileId,
    shopId: row.shopId,
    reason: row.reason,
    explanation: row.explanation,
    status: row.status,
    currency: row.currency as 'KES',
    merchandiseAmountMinor: bigIntToMinorUnits(row.merchandiseAmountMinor),
    deliveryAmountMinor: bigIntToMinorUnits(row.deliveryAmountMinor),
    totalAmountMinor: bigIntToMinorUnits(row.totalAmountMinor),
    commissionTreatment: row.commissionTreatment,
    commissionImpactMinor:
      row.commissionImpactMinor !== null
        ? bigIntToMinorUnits(row.commissionImpactMinor)
        : null,
    calculationSnapshot:
      row.calculationSnapshot &&
      typeof row.calculationSnapshot === 'object' &&
      !Array.isArray(row.calculationSnapshot)
        ? (row.calculationSnapshot as Record<string, unknown>)
        : {},
    initiatingActorId: row.initiatingActorId,
    initiatingActorRole: row.initiatingActorRole,
    approvedByUserId: row.approvedByUserId,
    approvedAt: row.approvedAt ? row.approvedAt.toISOString() : null,
    rejectedByUserId: row.rejectedByUserId,
    rejectedAt: row.rejectedAt ? row.rejectedAt.toISOString() : null,
    rejectionReason: row.rejectionReason,
    succeededAt: row.succeededAt ? row.succeededAt.toISOString() : null,
    failedAt: row.failedAt ? row.failedAt.toISOString() : null,
    cancelledAt: row.cancelledAt ? row.cancelledAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    liveExecutionEnabled,
    items: row.items.map((item) => ({
      id: item.id,
      refundId: item.refundId,
      orderItemId: item.orderItemId,
      returnItemId: item.returnItemId,
      quantity: item.quantity,
      unitPriceMinor: bigIntToMinorUnits(item.unitPriceMinor),
      amountMinor: bigIntToMinorUnits(item.amountMinor),
      currency: item.currency as 'KES',
    })),
    authorization: row.authorization
      ? {
          id: row.authorization.id,
          refundId: row.authorization.refundId,
          authorizedAmountMinor: bigIntToMinorUnits(
            row.authorization.authorizedAmountMinor,
          ),
          currency: row.authorization.currency as 'KES',
          paymentAllocationId: row.authorization.paymentAllocationId,
          authorizingUserId: row.authorization.authorizingUserId,
          authorizationReason: row.authorization.authorizationReason,
          authorizationRef: row.authorization.authorizationRef,
          version: row.authorization.version,
          idempotencyKey: row.authorization.idempotencyKey,
          authorizedAt: row.authorization.authorizedAt.toISOString(),
        }
      : null,
    attempts: row.attempts.map((att) => ({
      id: att.id,
      attemptNumber: att.attemptNumber,
      refundId: att.refundId,
      authorizationId: att.authorizationId,
      environment: att.environment,
      provider: att.provider,
      merchantReference: att.merchantReference,
      providerRequestId: att.providerRequestId,
      providerTransactionRef: att.providerTransactionRef,
      amountMinor: bigIntToMinorUnits(att.amountMinor),
      currency: att.currency as 'KES',
      status: att.status,
      failureCode: att.failureCode,
      failureDescription: att.failureDescription,
      initiatedAt: att.initiatedAt ? att.initiatedAt.toISOString() : null,
      completedAt: att.completedAt ? att.completedAt.toISOString() : null,
      createdAt: att.createdAt.toISOString(),
    })),
    events: row.events.map((ev) => ({
      id: ev.id,
      refundId: ev.refundId,
      refundAttemptId: ev.refundAttemptId,
      actorId: ev.actorId,
      actorRole: ev.actorRole,
      eventType: ev.eventType,
      fromStatus: ev.fromStatus,
      toStatus: ev.toStatus,
      provider: ev.provider,
      providerEventId: ev.providerEventId,
      amountMinor: ev.amountMinor !== null ? bigIntToMinorUnits(ev.amountMinor) : null,
      currency: ev.currency as 'KES' | null,
      note: ev.note,
      createdAt: ev.createdAt.toISOString(),
    })),
  };
}

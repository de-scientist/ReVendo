import { Prisma } from '@prisma/client';
import {
  type DeliveryAddressSnapshot,
  type FulfillmentDetail,
  type FulfillmentEvent,
  type FulfillmentExceptionRecord,
  type PickupLocationSnapshot,
} from '@revendo/contracts';

export const FULFILLMENT_FULL_INCLUDE = {
  events: {
    orderBy: [{ createdAt: 'asc' as const }, { id: 'asc' as const }],
  },
  exceptions: {
    orderBy: [{ createdAt: 'desc' as const }, { id: 'desc' as const }],
  },
} satisfies Prisma.FulfillmentInclude;

export type FulfillmentFullRecord = Prisma.FulfillmentGetPayload<{
  include: typeof FULFILLMENT_FULL_INCLUDE;
}>;

export function toFulfillmentEvent(
  event: FulfillmentFullRecord['events'][number],
): FulfillmentEvent {
  return {
    id: event.id,
    fulfillmentId: event.fulfillmentId,
    vendorOrderId: event.vendorOrderId,
    actorId: event.actorId ?? null,
    actorType: event.actorType,
    eventType: event.eventType,
    fromStatus: event.fromStatus ?? null,
    toStatus: event.toStatus,
    verificationMethod: event.verificationMethod ?? null,
    evidenceReference: event.evidenceReference ?? null,
    trackingReference: event.trackingReference ?? null,
    correlationId: event.correlationId ?? null,
    metadata: (event.metadata as Record<string, unknown> | null) ?? null,
    createdAt: event.createdAt.toISOString(),
  };
}

export function toFulfillmentException(
  exc: FulfillmentFullRecord['exceptions'][number],
): FulfillmentExceptionRecord {
  return {
    id: exc.id,
    fulfillmentId: exc.fulfillmentId,
    vendorOrderId: exc.vendorOrderId,
    reportedByUserId: exc.reportedByUserId,
    reportedByActorType: exc.reportedByActorType,
    category: exc.category,
    status: exc.status,
    description: exc.description,
    evidenceReference: exc.evidenceReference ?? null,
    previousFulfillmentStatus: exc.previousFulfillmentStatus,
    resolvedByUserId: exc.resolvedByUserId ?? null,
    resolutionNote: exc.resolutionNote ?? null,
    resolvedAt: exc.resolvedAt ? exc.resolvedAt.toISOString() : null,
    createdAt: exc.createdAt.toISOString(),
    updatedAt: exc.updatedAt.toISOString(),
  };
}

export function toFulfillmentDetail(record: FulfillmentFullRecord): FulfillmentDetail {
  return {
    id: record.id,
    fulfillmentNumber: record.fulfillmentNumber,
    vendorOrderId: record.vendorOrderId,
    checkoutGroupId: record.checkoutGroupId,
    shopId: record.shopId,
    method: record.method,
    status: record.status,
    previousStatusBeforeException: record.previousStatusBeforeException ?? null,
    deliveryAddressSnapshot:
      (record.deliveryAddressSnapshot as DeliveryAddressSnapshot | null) ?? null,
    pickupLocationSnapshot:
      (record.pickupLocationSnapshot as PickupLocationSnapshot | null) ?? null,
    carrierName: record.carrierName ?? null,
    carrierContact: record.carrierContact ?? null,
    trackingReference: record.trackingReference ?? null,
    handoverEvidenceRef: record.handoverEvidenceRef ?? null,
    inventoryConsumed: record.inventoryConsumedAt !== null,
    inventoryConsumedAt: record.inventoryConsumedAt
      ? record.inventoryConsumedAt.toISOString()
      : null,
    preparedAt: record.preparedAt ? record.preparedAt.toISOString() : null,
    readyAt: record.readyAt ? record.readyAt.toISOString() : null,
    dispatchedAt: record.dispatchedAt ? record.dispatchedAt.toISOString() : null,
    handedOverAt: record.handedOverAt ? record.handedOverAt.toISOString() : null,
    deliveredAt: record.deliveredAt ? record.deliveredAt.toISOString() : null,
    collectedAt: record.collectedAt ? record.collectedAt.toISOString() : null,
    buyerConfirmedAt: record.buyerConfirmedAt ? record.buyerConfirmedAt.toISOString() : null,
    completedAt: record.completedAt ? record.completedAt.toISOString() : null,
    cancelledAt: record.cancelledAt ? record.cancelledAt.toISOString() : null,
    cancellationReason: record.cancellationReason ?? null,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
    events: record.events.map(toFulfillmentEvent),
    exceptions: record.exceptions.map(toFulfillmentException),
  };
}

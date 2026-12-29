import { ConflictException } from '@nestjs/common';
import { FulfillmentMethod, FulfillmentStatus } from '@prisma/client';

const DELIVERY_TRANSITIONS: Record<FulfillmentStatus, FulfillmentStatus[]> = {
  PENDING: [FulfillmentStatus.PREPARING, FulfillmentStatus.EXCEPTION],
  PREPARING: [FulfillmentStatus.READY_FOR_HANDOVER, FulfillmentStatus.EXCEPTION],
  READY_FOR_HANDOVER: [FulfillmentStatus.IN_TRANSIT, FulfillmentStatus.EXCEPTION],
  IN_TRANSIT: [
    FulfillmentStatus.OUT_FOR_DELIVERY,
    FulfillmentStatus.DELIVERED,
    FulfillmentStatus.EXCEPTION,
  ],
  OUT_FOR_DELIVERY: [FulfillmentStatus.DELIVERED, FulfillmentStatus.EXCEPTION],
  DELIVERED: [FulfillmentStatus.COMPLETED, FulfillmentStatus.EXCEPTION],
  READY_FOR_PICKUP: [],
  COLLECTED: [],
  COMPLETED: [],
  CANCELLED: [],
  EXCEPTION: [],
};

const PICKUP_TRANSITIONS: Record<FulfillmentStatus, FulfillmentStatus[]> = {
  PENDING: [FulfillmentStatus.PREPARING, FulfillmentStatus.EXCEPTION],
  PREPARING: [FulfillmentStatus.READY_FOR_PICKUP, FulfillmentStatus.EXCEPTION],
  READY_FOR_HANDOVER: [],
  IN_TRANSIT: [],
  OUT_FOR_DELIVERY: [],
  DELIVERED: [],
  READY_FOR_PICKUP: [FulfillmentStatus.COLLECTED, FulfillmentStatus.EXCEPTION],
  COLLECTED: [FulfillmentStatus.COMPLETED, FulfillmentStatus.EXCEPTION],
  COMPLETED: [],
  CANCELLED: [],
  EXCEPTION: [],
};

export function isValidFulfillmentTransition(
  method: FulfillmentMethod,
  from: FulfillmentStatus,
  to: FulfillmentStatus,
): boolean {
  const table = method === FulfillmentMethod.DELIVERY ? DELIVERY_TRANSITIONS : PICKUP_TRANSITIONS;
  return table[from]?.includes(to) ?? false;
}

export function assertValidFulfillmentTransition(
  method: FulfillmentMethod,
  from: FulfillmentStatus,
  to: FulfillmentStatus,
): void {
  if (!isValidFulfillmentTransition(method, from, to)) {
    throw new ConflictException({
      statusCode: 409,
      error: 'Conflict',
      code: 'INVALID_FULFILLMENT_TRANSITION',
      message: `Cannot transition ${method} fulfillment from ${from} to ${to}.`,
    });
  }
}

export function getAllowedVendorActions(
  method: FulfillmentMethod,
  status: FulfillmentStatus | null,
  paymentConfirmed: boolean,
): string[] {
  if (!paymentConfirmed) {
    return [];
  }

  if (status === null) {
    return ['PREPARE'];
  }

  const actions: string[] = [];

  if (status === FulfillmentStatus.PENDING) {
    actions.push('PREPARE');
  } else if (status === FulfillmentStatus.PREPARING) {
    actions.push('READY');
  } else if (method === FulfillmentMethod.DELIVERY) {
    if (status === FulfillmentStatus.READY_FOR_HANDOVER) {
      actions.push('DISPATCH');
    } else if (status === FulfillmentStatus.IN_TRANSIT) {
      actions.push('OUT_FOR_DELIVERY', 'MARK_DELIVERED');
    } else if (status === FulfillmentStatus.OUT_FOR_DELIVERY) {
      actions.push('MARK_DELIVERED');
    }
  } else if (method === FulfillmentMethod.PICKUP) {
    if (status === FulfillmentStatus.READY_FOR_PICKUP) {
      actions.push('VERIFY_COLLECTION');
    }
  }

  if (
    status !== FulfillmentStatus.COMPLETED &&
    status !== FulfillmentStatus.CANCELLED &&
    status !== FulfillmentStatus.EXCEPTION
  ) {
    actions.push('REPORT_EXCEPTION');
  }

  return actions;
}

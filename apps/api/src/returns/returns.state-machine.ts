import { ConflictException } from '@nestjs/common';
import { ReturnRequestStatus } from '@prisma/client';

const RETURN_TRANSITIONS: Record<ReturnRequestStatus, ReturnRequestStatus[]> = {
  SUBMITTED: [
    ReturnRequestStatus.UNDER_REVIEW,
    ReturnRequestStatus.INFO_REQUESTED,
    ReturnRequestStatus.APPROVED,
    ReturnRequestStatus.REJECTED,
    ReturnRequestStatus.WITHDRAWN,
    ReturnRequestStatus.CANCELLED,
  ],
  UNDER_REVIEW: [
    ReturnRequestStatus.INFO_REQUESTED,
    ReturnRequestStatus.APPROVED,
    ReturnRequestStatus.REJECTED,
    ReturnRequestStatus.WITHDRAWN,
    ReturnRequestStatus.CANCELLED,
  ],
  INFO_REQUESTED: [
    ReturnRequestStatus.UNDER_REVIEW,
    ReturnRequestStatus.APPROVED,
    ReturnRequestStatus.REJECTED,
    ReturnRequestStatus.WITHDRAWN,
    ReturnRequestStatus.CANCELLED,
  ],
  APPROVED: [
    ReturnRequestStatus.AWAITING_DISPATCH,
    ReturnRequestStatus.IN_TRANSIT,
    ReturnRequestStatus.RECEIVED,
    ReturnRequestStatus.CANCELLED,
  ],
  AWAITING_DISPATCH: [
    ReturnRequestStatus.IN_TRANSIT,
    ReturnRequestStatus.RECEIVED,
    ReturnRequestStatus.CANCELLED,
  ],
  IN_TRANSIT: [
    ReturnRequestStatus.RECEIVED,
    ReturnRequestStatus.CANCELLED,
  ],
  RECEIVED: [
    ReturnRequestStatus.INSPECTION_PENDING,
    ReturnRequestStatus.INSPECTED,
  ],
  INSPECTION_PENDING: [
    ReturnRequestStatus.INSPECTED,
  ],
  INSPECTED: [
    ReturnRequestStatus.CLOSED,
  ],
  REJECTED: [],
  WITHDRAWN: [],
  CLOSED: [],
  CANCELLED: [],
};

export function isValidReturnTransition(
  from: ReturnRequestStatus,
  to: ReturnRequestStatus,
): boolean {
  return RETURN_TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertValidReturnTransition(
  from: ReturnRequestStatus,
  to: ReturnRequestStatus,
): void {
  if (!isValidReturnTransition(from, to)) {
    throw new ConflictException({
      statusCode: 409,
      error: 'Conflict',
      code: 'INVALID_RETURN_TRANSITION',
      message: `Cannot transition return request from ${from} to ${to}.`,
    });
  }
}

export const ACTIVE_RETURN_QUANTITY_STATUSES: ReturnRequestStatus[] = [
  ReturnRequestStatus.SUBMITTED,
  ReturnRequestStatus.UNDER_REVIEW,
  ReturnRequestStatus.INFO_REQUESTED,
  ReturnRequestStatus.APPROVED,
  ReturnRequestStatus.AWAITING_DISPATCH,
  ReturnRequestStatus.IN_TRANSIT,
  ReturnRequestStatus.RECEIVED,
  ReturnRequestStatus.INSPECTION_PENDING,
  ReturnRequestStatus.INSPECTED,
  ReturnRequestStatus.CLOSED,
];

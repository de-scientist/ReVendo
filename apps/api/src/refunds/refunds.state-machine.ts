import { ConflictException } from '@nestjs/common';
import { RefundStatus } from '@prisma/client';

const REFUND_TRANSITIONS: Record<RefundStatus, RefundStatus[]> = {
  REQUESTED: [
    RefundStatus.UNDER_REVIEW,
    RefundStatus.APPROVED,
    RefundStatus.REJECTED,
    RefundStatus.CANCELLED,
  ],
  UNDER_REVIEW: [
    RefundStatus.APPROVED,
    RefundStatus.REJECTED,
    RefundStatus.CANCELLED,
  ],
  APPROVED: [
    RefundStatus.AUTHORIZED,
    RefundStatus.REJECTED,
    RefundStatus.CANCELLED,
  ],
  AUTHORIZED: [
    RefundStatus.PROCESSING,
    RefundStatus.CANCELLED,
    RefundStatus.RECONCILIATION_REQUIRED,
  ],
  PROCESSING: [
    RefundStatus.SUCCEEDED,
    RefundStatus.FAILED,
    RefundStatus.RECONCILIATION_REQUIRED,
  ],
  FAILED: [
    RefundStatus.AUTHORIZED,
    RefundStatus.CANCELLED,
    RefundStatus.RECONCILIATION_REQUIRED,
  ],
  RECONCILIATION_REQUIRED: [
    RefundStatus.SUCCEEDED,
    RefundStatus.FAILED,
    RefundStatus.CANCELLED,
  ],
  SUCCEEDED: [],
  REJECTED: [],
  CANCELLED: [],
};

export function isValidRefundTransition(from: RefundStatus, to: RefundStatus): boolean {
  return REFUND_TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertValidRefundTransition(from: RefundStatus, to: RefundStatus): void {
  if (!isValidRefundTransition(from, to)) {
    throw new ConflictException({
      statusCode: 409,
      error: 'Conflict',
      code: 'INVALID_REFUND_TRANSITION',
      message: `Cannot transition refund from ${from} to ${to}.`,
    });
  }
}

export const ACTIVE_ALLOCATED_REFUND_STATUSES: RefundStatus[] = [
  RefundStatus.REQUESTED,
  RefundStatus.UNDER_REVIEW,
  RefundStatus.APPROVED,
  RefundStatus.AUTHORIZED,
  RefundStatus.PROCESSING,
  RefundStatus.SUCCEEDED,
  RefundStatus.RECONCILIATION_REQUIRED,
];

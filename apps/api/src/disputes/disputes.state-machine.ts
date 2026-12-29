import { ConflictException } from '@nestjs/common';
import { DisputeStatus } from '@prisma/client';

const DISPUTE_TRANSITIONS: Record<DisputeStatus, DisputeStatus[]> = {
  OPEN: [
    DisputeStatus.UNDER_REVIEW,
    DisputeStatus.EVIDENCE_REQUESTED,
    DisputeStatus.INVESTIGATION,
    DisputeStatus.ESCALATED,
    DisputeStatus.RESOLVED,
    DisputeStatus.REJECTED,
    DisputeStatus.WITHDRAWN,
    DisputeStatus.CLOSED,
  ],
  UNDER_REVIEW: [
    DisputeStatus.EVIDENCE_REQUESTED,
    DisputeStatus.INVESTIGATION,
    DisputeStatus.ESCALATED,
    DisputeStatus.RESOLVED,
    DisputeStatus.REJECTED,
    DisputeStatus.WITHDRAWN,
  ],
  EVIDENCE_REQUESTED: [
    DisputeStatus.UNDER_REVIEW,
    DisputeStatus.INVESTIGATION,
    DisputeStatus.ESCALATED,
    DisputeStatus.RESOLVED,
    DisputeStatus.REJECTED,
    DisputeStatus.WITHDRAWN,
  ],
  INVESTIGATION: [
    DisputeStatus.EVIDENCE_REQUESTED,
    DisputeStatus.ESCALATED,
    DisputeStatus.RESOLVED,
    DisputeStatus.REJECTED,
  ],
  ESCALATED: [
    DisputeStatus.INVESTIGATION,
    DisputeStatus.RESOLVED,
    DisputeStatus.REJECTED,
  ],
  RESOLVED: [DisputeStatus.CLOSED],
  REJECTED: [],
  WITHDRAWN: [],
  CLOSED: [],
};

export function isValidDisputeTransition(
  from: DisputeStatus,
  to: DisputeStatus,
): boolean {
  return DISPUTE_TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertValidDisputeTransition(
  from: DisputeStatus,
  to: DisputeStatus,
): void {
  if (!isValidDisputeTransition(from, to)) {
    throw new ConflictException({
      statusCode: 409,
      error: 'Conflict',
      code: 'INVALID_DISPUTE_TRANSITION',
      message: `Cannot transition dispute from ${from} to ${to}.`,
    });
  }
}

import { DisputeEvidenceVisibility, Prisma } from '@prisma/client';
import type { DisputeDetail } from '@revendo/contracts';

export const DISPUTE_FULL_INCLUDE = {
  evidence: { orderBy: { createdAt: 'asc' } },
  events: { orderBy: { createdAt: 'asc' } },
  resolution: true,
} satisfies Prisma.DisputeInclude;

export type DisputeWithRelations = Prisma.DisputeGetPayload<{
  include: typeof DISPUTE_FULL_INCLUDE;
}>;

export function isEvidenceVisibleToRole(
  visibility: DisputeEvidenceVisibility,
  viewerRole: 'BUYER' | 'VENDOR' | 'ADMIN',
): boolean {
  if (viewerRole === 'ADMIN') return true;
  if (visibility === DisputeEvidenceVisibility.SHARED_PARTIES) return true;
  if (viewerRole === 'BUYER' && visibility === DisputeEvidenceVisibility.BUYER_AND_ADMIN) {
    return true;
  }
  if (viewerRole === 'VENDOR' && visibility === DisputeEvidenceVisibility.VENDOR_AND_ADMIN) {
    return true;
  }
  return false;
}

export function toDisputeDetail(
  row: DisputeWithRelations,
  viewerRole: 'BUYER' | 'VENDOR' | 'ADMIN',
): DisputeDetail {
  return {
    id: row.id,
    disputeNumber: row.disputeNumber,
    checkoutGroupId: row.checkoutGroupId,
    vendorOrderId: row.vendorOrderId,
    fulfillmentId: row.fulfillmentId,
    returnRequestId: row.returnRequestId,
    refundId: row.refundId,
    openedByUserId: row.openedByUserId,
    openedByRole: row.openedByRole,
    buyerUserId: row.buyerUserId,
    sellerProfileId: row.sellerProfileId,
    shopId: row.shopId,
    category: row.category,
    status: row.status,
    title: row.title,
    description: row.description,
    assignedAdminUserId: row.assignedAdminUserId,
    escalatedAt: row.escalatedAt ? row.escalatedAt.toISOString() : null,
    resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
    closedAt: row.closedAt ? row.closedAt.toISOString() : null,
    withdrawnAt: row.withdrawnAt ? row.withdrawnAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    evidence: row.evidence
      .filter((evi) => isEvidenceVisibleToRole(evi.visibility, viewerRole))
      .map((evi) => ({
        id: evi.id,
        disputeId: evi.disputeId,
        submittedByUserId: evi.submittedByUserId,
        submitterRole: evi.submitterRole,
        evidenceType: evi.evidenceType,
        visibility: evi.visibility,
        mediaAssetId: evi.mediaAssetId,
        fileReference: evi.fileReference,
        contentType: evi.contentType,
        checksumSha256: evi.checksumSha256,
        description: evi.description,
        createdAt: evi.createdAt.toISOString(),
      })),
    events: row.events.map((ev) => ({
      id: ev.id,
      disputeId: ev.disputeId,
      actorId: ev.actorId,
      actorRole: ev.actorRole,
      action: ev.action,
      fromStatus: ev.fromStatus,
      toStatus: ev.toStatus,
      note: ev.note,
      correlationId: ev.correlationId,
      createdAt: ev.createdAt.toISOString(),
    })),
    resolution: row.resolution
      ? {
          id: row.resolution.id,
          disputeId: row.resolution.disputeId,
          outcome: row.resolution.outcome,
          rationale: row.resolution.rationale,
          resolvedByUserId: row.resolution.resolvedByUserId,
          financialConsequence: row.resolution.financialConsequence,
          returnConsequence: row.resolution.returnConsequence,
          inventoryConsequence: row.resolution.inventoryConsequence,
          appealEligible: row.resolution.appealEligible,
          appealDeadlineAt: row.resolution.appealDeadlineAt
            ? row.resolution.appealDeadlineAt.toISOString()
            : null,
          resolvedAt: row.resolution.resolvedAt.toISOString(),
        }
      : null,
  };
}

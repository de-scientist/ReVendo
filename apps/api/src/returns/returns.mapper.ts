import { Prisma } from '@prisma/client';
import {
  type ReturnRequestDetail,
  bigIntToMinorUnits,
} from '@revendo/contracts';

export const RETURN_FULL_INCLUDE = {
  shop: { select: { id: true, name: true } },
  items: {
    orderBy: { id: 'asc' },
    include: {
      orderItem: {
        select: {
          id: true,
          productName: true,
          vendorSku: true,
        },
      },
    },
  },
  events: {
    orderBy: { createdAt: 'asc' },
  },
  evidence: {
    orderBy: { createdAt: 'asc' },
  },
} satisfies Prisma.ReturnRequestInclude;

export type ReturnRequestWithRelations = Prisma.ReturnRequestGetPayload<{
  include: typeof RETURN_FULL_INCLUDE;
}>;

export function toReturnRequestDetail(row: ReturnRequestWithRelations): ReturnRequestDetail {
  return {
    id: row.id,
    returnNumber: row.returnNumber,
    checkoutGroupId: row.checkoutGroupId,
    vendorOrderId: row.vendorOrderId,
    buyerUserId: row.buyerUserId,
    sellerProfileId: row.sellerProfileId,
    shopId: row.shopId,
    shopName: row.shop.name,
    reason: row.reason,
    explanation: row.explanation,
    requestedResolution: row.requestedResolution,
    status: row.status,
    requiresAdminReview: row.requiresAdminReview,
    eligibilitySnapshot:
      row.eligibilitySnapshot && typeof row.eligibilitySnapshot === 'object' && !Array.isArray(row.eligibilitySnapshot)
        ? (row.eligibilitySnapshot as Record<string, unknown>)
        : {},
    vendorDecisionNote: row.vendorDecisionNote,
    adminDecisionNote: row.adminDecisionNote,
    carrierName: row.carrierName,
    trackingReference: row.trackingReference,
    submittedAt: row.submittedAt.toISOString(),
    reviewedAt: row.reviewedAt ? row.reviewedAt.toISOString() : null,
    approvedAt: row.approvedAt ? row.approvedAt.toISOString() : null,
    rejectedAt: row.rejectedAt ? row.rejectedAt.toISOString() : null,
    withdrawnAt: row.withdrawnAt ? row.withdrawnAt.toISOString() : null,
    dispatchedAt: row.dispatchedAt ? row.dispatchedAt.toISOString() : null,
    receivedAt: row.receivedAt ? row.receivedAt.toISOString() : null,
    inspectedAt: row.inspectedAt ? row.inspectedAt.toISOString() : null,
    closedAt: row.closedAt ? row.closedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    items: row.items.map((item) => ({
      id: item.id,
      returnRequestId: item.returnRequestId,
      orderItemId: item.orderItemId,
      productOfferId: item.productOfferId,
      productId: item.productId,
      productName: item.orderItem.productName,
      vendorSku: item.orderItem.vendorSku,
      requestedQuantity: item.requestedQuantity,
      authorizedQuantity: item.authorizedQuantity,
      receivedQuantity: item.receivedQuantity,
      inspectedQuantity: item.inspectedQuantity,
      acceptedQuantity: item.acceptedQuantity,
      rejectedQuantity: item.rejectedQuantity,
      restockedQuantity: item.restockedQuantity,
      inspectionOutcome: item.inspectionOutcome,
      inspectionNote: item.inspectionNote,
      inspectedByUserId: item.inspectedByUserId,
      inspectedAt: item.inspectedAt ? item.inspectedAt.toISOString() : null,
      unitPriceMinorSnapshot: bigIntToMinorUnits(item.unitPriceMinorSnapshot),
      currency: item.currency as 'KES',
    })),
    events: row.events.map((ev) => ({
      id: ev.id,
      returnRequestId: ev.returnRequestId,
      vendorOrderId: ev.vendorOrderId,
      actorId: ev.actorId,
      actorRole: ev.actorRole,
      action: ev.action,
      fromStatus: ev.fromStatus,
      toStatus: ev.toStatus,
      note: ev.note,
      correlationId: ev.correlationId,
      createdAt: ev.createdAt.toISOString(),
    })),
    evidence: row.evidence.map((evi) => ({
      id: evi.id,
      returnRequestId: evi.returnRequestId,
      returnItemId: evi.returnItemId,
      uploadedByUserId: evi.uploadedByUserId,
      uploaderRole: evi.uploaderRole,
      evidenceType: evi.evidenceType,
      mediaAssetId: evi.mediaAssetId,
      fileReference: evi.fileReference,
      contentType: evi.contentType,
      checksumSha256: evi.checksumSha256,
      description: evi.description,
      createdAt: evi.createdAt.toISOString(),
    })),
  };
}

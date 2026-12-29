import { z } from 'zod';
import { paginatedResponse } from './primitives';
import { ReturnEvidenceTypeSchema } from './returns';

export const DisputeCategorySchema = z.enum([
  'RETURN_DISPUTE',
  'REFUND_DISPUTE',
  'DELIVERY_HANDOVER_DISPUTE',
  'PRODUCT_DESCRIPTION_DISPUTE',
  'DAMAGED_OR_MISSING_GOODS',
  'CONFLICTING_INSPECTION_EVIDENCE',
  'PAYMENT_DISPUTE',
  'OTHER',
]);
export type DisputeCategory = z.infer<typeof DisputeCategorySchema>;

export const DisputeStatusSchema = z.enum([
  'OPEN',
  'UNDER_REVIEW',
  'EVIDENCE_REQUESTED',
  'INVESTIGATION',
  'ESCALATED',
  'RESOLVED',
  'REJECTED',
  'WITHDRAWN',
  'CLOSED',
]);
export type DisputeStatus = z.infer<typeof DisputeStatusSchema>;

export const DisputeEvidenceVisibilitySchema = z.enum([
  'SHARED_PARTIES',
  'BUYER_AND_ADMIN',
  'VENDOR_AND_ADMIN',
  'ADMIN_ONLY',
]);
export type DisputeEvidenceVisibility = z.infer<typeof DisputeEvidenceVisibilitySchema>;

export const DisputeResolutionOutcomeSchema = z.enum([
  'FAVOR_BUYER_FULL_REFUND_ELIGIBLE',
  'FAVOR_BUYER_PARTIAL_REFUND_ELIGIBLE',
  'FAVOR_VENDOR_NO_REFUND',
  'MUTUAL_SETTLEMENT_PENDING_FINANCE',
  'RETURN_REINSPECTION_REQUIRED',
  'DISMISSED',
]);
export type DisputeResolutionOutcome = z.infer<typeof DisputeResolutionOutcomeSchema>;

export const DisputeEvidenceSummarySchema = z
  .object({
    id: z.string().min(1),
    disputeId: z.string().min(1),
    submittedByUserId: z.string().min(1),
    submitterRole: z.string().min(1),
    evidenceType: ReturnEvidenceTypeSchema,
    visibility: DisputeEvidenceVisibilitySchema,
    mediaAssetId: z.string().nullable(),
    fileReference: z.string().min(1),
    contentType: z.string().nullable(),
    checksumSha256: z.string().nullable(),
    description: z.string().nullable(),
    createdAt: z.string().datetime({ offset: true }),
  })
  .strict();
export type DisputeEvidenceSummary = z.infer<typeof DisputeEvidenceSummarySchema>;

export const DisputeEventSummarySchema = z
  .object({
    id: z.string().min(1),
    disputeId: z.string().min(1),
    actorId: z.string().nullable(),
    actorRole: z.string().min(1),
    action: z.string().min(1),
    fromStatus: DisputeStatusSchema.nullable(),
    toStatus: DisputeStatusSchema,
    note: z.string().nullable(),
    correlationId: z.string().nullable(),
    createdAt: z.string().datetime({ offset: true }),
  })
  .strict();
export type DisputeEventSummary = z.infer<typeof DisputeEventSummarySchema>;

export const DisputeResolutionSummarySchema = z
  .object({
    id: z.string().min(1),
    disputeId: z.string().min(1),
    outcome: DisputeResolutionOutcomeSchema,
    rationale: z.string().min(1),
    resolvedByUserId: z.string().min(1),
    financialConsequence: z.string().min(1),
    returnConsequence: z.string().min(1),
    inventoryConsequence: z.string().min(1),
    appealEligible: z.boolean(),
    appealDeadlineAt: z.string().datetime({ offset: true }).nullable(),
    resolvedAt: z.string().datetime({ offset: true }),
  })
  .strict();
export type DisputeResolutionSummary = z.infer<typeof DisputeResolutionSummarySchema>;

export const DisputeDetailSchema = z
  .object({
    id: z.string().min(1),
    disputeNumber: z.string().min(1),
    checkoutGroupId: z.string().min(1),
    vendorOrderId: z.string().min(1),
    fulfillmentId: z.string().nullable(),
    returnRequestId: z.string().nullable(),
    refundId: z.string().nullable(),
    openedByUserId: z.string().min(1),
    openedByRole: z.string().min(1),
    buyerUserId: z.string().min(1),
    sellerProfileId: z.string().min(1),
    shopId: z.string().min(1),
    category: DisputeCategorySchema,
    status: DisputeStatusSchema,
    title: z.string().min(1),
    description: z.string().min(1),
    assignedAdminUserId: z.string().nullable(),
    escalatedAt: z.string().datetime({ offset: true }).nullable(),
    resolvedAt: z.string().datetime({ offset: true }).nullable(),
    closedAt: z.string().datetime({ offset: true }).nullable(),
    withdrawnAt: z.string().datetime({ offset: true }).nullable(),
    createdAt: z.string().datetime({ offset: true }),
    updatedAt: z.string().datetime({ offset: true }),
    evidence: z.array(DisputeEvidenceSummarySchema),
    events: z.array(DisputeEventSummarySchema),
    resolution: DisputeResolutionSummarySchema.nullable(),
  })
  .strict();
export type DisputeDetail = z.infer<typeof DisputeDetailSchema>;

export const DisputeListResponseSchema = paginatedResponse(DisputeDetailSchema);
export type DisputeListResponse = z.infer<typeof DisputeListResponseSchema>;

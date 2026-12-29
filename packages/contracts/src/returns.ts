import { z } from 'zod';
import { CurrencySchema, MinorUnitsSchema, paginatedResponse } from './primitives';

export const ReturnPolicyScopeSchema = z.enum([
  'GLOBAL_DEFAULT',
  'VENDOR',
  'CATEGORY',
  'PRODUCT_OFFER',
]);
export type ReturnPolicyScope = z.infer<typeof ReturnPolicyScopeSchema>;

export const ReturnReasonSchema = z.enum([
  'WRONG_ITEM_RECEIVED',
  'ITEM_NOT_AS_DESCRIBED',
  'DAMAGED_ON_ARRIVAL',
  'DEFECTIVE_PRODUCT',
  'MISSING_COMPONENTS',
  'INCOMPLETE_ORDER',
  'DUPLICATE_ORDER',
  'BUYER_CHANGED_MIND',
  'DELIVERY_PROBLEM',
  'OTHER',
]);
export type ReturnReason = z.infer<typeof ReturnReasonSchema>;

export const ReturnRequestedResolutionSchema = z.enum([
  'FULL_REFUND',
  'PARTIAL_REFUND',
  'REPLACEMENT_REVIEW',
  'REPAIR_REVIEW',
]);
export type ReturnRequestedResolution = z.infer<typeof ReturnRequestedResolutionSchema>;

export const ReturnRequestStatusSchema = z.enum([
  'SUBMITTED',
  'UNDER_REVIEW',
  'INFO_REQUESTED',
  'APPROVED',
  'REJECTED',
  'WITHDRAWN',
  'AWAITING_DISPATCH',
  'IN_TRANSIT',
  'RECEIVED',
  'INSPECTION_PENDING',
  'INSPECTED',
  'CLOSED',
  'CANCELLED',
]);
export type ReturnRequestStatus = z.infer<typeof ReturnRequestStatusSchema>;

export const ReturnInspectionOutcomeSchema = z.enum([
  'APPROVED_FOR_RESTOCK',
  'REQUIRES_REPAIR',
  'QUARANTINED',
  'REJECTED_FOR_RESTOCK',
  'DISPOSED',
]);
export type ReturnInspectionOutcome = z.infer<typeof ReturnInspectionOutcomeSchema>;

export const ReturnEvidenceTypeSchema = z.enum([
  'PRODUCT_PHOTO',
  'PACKAGING_PHOTO',
  'HANDOVER_EVIDENCE',
  'SHIPPING_REFERENCE',
  'INSPECTION_DOCUMENT',
  'OTHER',
]);
export type ReturnEvidenceType = z.infer<typeof ReturnEvidenceTypeSchema>;

export const InventoryAdjustmentTypeSchema = z.enum(['RETURN_RESTOCK']);
export type InventoryAdjustmentType = z.infer<typeof InventoryAdjustmentTypeSchema>;

export const InventoryAdjustmentStatusSchema = z.enum(['AUTHORIZED_APPLIED']);
export type InventoryAdjustmentStatus = z.infer<typeof InventoryAdjustmentStatusSchema>;

export const ReturnEligibilityItemSchema = z
  .object({
    orderItemId: z.string().min(1),
    productOfferId: z.string().min(1),
    productId: z.string().min(1),
    productName: z.string().min(1),
    vendorSku: z.string().min(1),
    purchasedQuantity: z.number().int().min(1),
    alreadyRequestedQuantity: z.number().int().min(0),
    remainingEligibleQuantity: z.number().int().min(0),
    eligible: z.boolean(),
    requiresAdminReview: z.boolean(),
    eligibilityStatus: z.enum(['ELIGIBLE', 'INELIGIBLE', 'REVIEW_REQUIRED']),
    reasons: z.array(z.string()),
    policySource: z.string().min(1),
    isApprovedPolicy: z.boolean(),
    returnWindowDays: z.number().int().nullable(),
    windowExpiresAt: z.string().datetime({ offset: true }).nullable(),
    authoritativeHandoverAt: z.string().datetime({ offset: true }).nullable(),
    unitPriceMinor: MinorUnitsSchema,
    currency: CurrencySchema,
  })
  .strict();
export type ReturnEligibilityItem = z.infer<typeof ReturnEligibilityItemSchema>;

export const ReturnEligibilityResponseSchema = z
  .object({
    vendorOrderId: z.string().min(1),
    checkoutGroupId: z.string().min(1),
    vendorOrderNumber: z.string().min(1),
    orderStatus: z.string().min(1),
    fulfillmentStatus: z.string().nullable(),
    evaluatedAt: z.string().datetime({ offset: true }),
    hasEligibleItems: z.boolean(),
    items: z.array(ReturnEligibilityItemSchema),
  })
  .strict();
export type ReturnEligibilityResponse = z.infer<typeof ReturnEligibilityResponseSchema>;

export const CreateReturnItemInputSchema = z
  .object({
    orderItemId: z.string().trim().min(1).max(30),
    quantity: z.number().int().min(1).max(1000),
  })
  .strict();
export type CreateReturnItemInput = z.infer<typeof CreateReturnItemInputSchema>;

export const CreateReturnRequestSchema = z
  .object({
    reason: ReturnReasonSchema,
    explanation: z.string().trim().min(10).max(2000),
    requestedResolution: ReturnRequestedResolutionSchema,
    items: z.array(CreateReturnItemInputSchema).min(1).max(50),
  })
  .strict();
export type CreateReturnRequestInput = z.infer<typeof CreateReturnRequestSchema>;

export const SubmitReturnEvidenceSchema = z
  .object({
    returnItemId: z.string().trim().min(1).max(30).optional(),
    evidenceType: ReturnEvidenceTypeSchema,
    mediaAssetId: z.string().trim().min(1).max(30).optional(),
    fileReference: z.string().trim().min(1).max(255),
    contentType: z.string().trim().min(1).max(100).optional(),
    checksumSha256: z.string().trim().min(16).max(64).optional(),
    description: z.string().trim().min(1).max(500).optional(),
  })
  .strict();
export type SubmitReturnEvidenceInput = z.infer<typeof SubmitReturnEvidenceSchema>;

export const ReturnItemSummarySchema = z
  .object({
    id: z.string().min(1),
    returnRequestId: z.string().min(1),
    orderItemId: z.string().min(1),
    productOfferId: z.string().min(1),
    productId: z.string().min(1),
    productName: z.string().min(1),
    vendorSku: z.string().min(1),
    requestedQuantity: z.number().int().min(1),
    authorizedQuantity: z.number().int().min(0),
    receivedQuantity: z.number().int().min(0),
    inspectedQuantity: z.number().int().min(0),
    acceptedQuantity: z.number().int().min(0),
    rejectedQuantity: z.number().int().min(0),
    restockedQuantity: z.number().int().min(0),
    inspectionOutcome: ReturnInspectionOutcomeSchema.nullable(),
    inspectionNote: z.string().nullable(),
    inspectedByUserId: z.string().nullable(),
    inspectedAt: z.string().datetime({ offset: true }).nullable(),
    unitPriceMinorSnapshot: MinorUnitsSchema,
    currency: CurrencySchema,
  })
  .strict();
export type ReturnItemSummary = z.infer<typeof ReturnItemSummarySchema>;

export const ReturnEventSummarySchema = z
  .object({
    id: z.string().min(1),
    returnRequestId: z.string().min(1),
    vendorOrderId: z.string().min(1),
    actorId: z.string().nullable(),
    actorRole: z.string().min(1),
    action: z.string().min(1),
    fromStatus: ReturnRequestStatusSchema.nullable(),
    toStatus: ReturnRequestStatusSchema,
    note: z.string().nullable(),
    correlationId: z.string().nullable(),
    createdAt: z.string().datetime({ offset: true }),
  })
  .strict();
export type ReturnEventSummary = z.infer<typeof ReturnEventSummarySchema>;

export const ReturnEvidenceSummarySchema = z
  .object({
    id: z.string().min(1),
    returnRequestId: z.string().min(1),
    returnItemId: z.string().nullable(),
    uploadedByUserId: z.string().min(1),
    uploaderRole: z.string().min(1),
    evidenceType: ReturnEvidenceTypeSchema,
    mediaAssetId: z.string().nullable(),
    fileReference: z.string().min(1),
    contentType: z.string().nullable(),
    checksumSha256: z.string().nullable(),
    description: z.string().nullable(),
    createdAt: z.string().datetime({ offset: true }),
  })
  .strict();
export type ReturnEvidenceSummary = z.infer<typeof ReturnEvidenceSummarySchema>;

export const ReturnRequestDetailSchema = z
  .object({
    id: z.string().min(1),
    returnNumber: z.string().min(1),
    checkoutGroupId: z.string().min(1),
    vendorOrderId: z.string().min(1),
    buyerUserId: z.string().min(1),
    sellerProfileId: z.string().min(1),
    shopId: z.string().min(1),
    shopName: z.string().min(1),
    reason: ReturnReasonSchema,
    explanation: z.string().min(1),
    requestedResolution: ReturnRequestedResolutionSchema,
    status: ReturnRequestStatusSchema,
    requiresAdminReview: z.boolean(),
    eligibilitySnapshot: z.record(z.string(), z.unknown()),
    vendorDecisionNote: z.string().nullable(),
    adminDecisionNote: z.string().nullable(),
    carrierName: z.string().nullable(),
    trackingReference: z.string().nullable(),
    submittedAt: z.string().datetime({ offset: true }),
    reviewedAt: z.string().datetime({ offset: true }).nullable(),
    approvedAt: z.string().datetime({ offset: true }).nullable(),
    rejectedAt: z.string().datetime({ offset: true }).nullable(),
    withdrawnAt: z.string().datetime({ offset: true }).nullable(),
    dispatchedAt: z.string().datetime({ offset: true }).nullable(),
    receivedAt: z.string().datetime({ offset: true }).nullable(),
    inspectedAt: z.string().datetime({ offset: true }).nullable(),
    closedAt: z.string().datetime({ offset: true }).nullable(),
    createdAt: z.string().datetime({ offset: true }),
    updatedAt: z.string().datetime({ offset: true }),
    items: z.array(ReturnItemSummarySchema),
    events: z.array(ReturnEventSummarySchema),
    evidence: z.array(ReturnEvidenceSummarySchema),
  })
  .strict();
export type ReturnRequestDetail = z.infer<typeof ReturnRequestDetailSchema>;

export const ReturnRequestListResponseSchema = paginatedResponse(ReturnRequestDetailSchema);
export type ReturnRequestListResponse = z.infer<typeof ReturnRequestListResponseSchema>;

export const InventoryAdjustmentSummarySchema = z
  .object({
    id: z.string().min(1),
    adjustmentNumber: z.string().min(1),
    type: InventoryAdjustmentTypeSchema,
    status: InventoryAdjustmentStatusSchema,
    productOfferId: z.string().min(1),
    returnRequestId: z.string().min(1),
    returnItemId: z.string().min(1),
    quantityDelta: z.number().int().min(1),
    stockBefore: z.number().int().min(0),
    stockAfter: z.number().int().min(1),
    inspectionOutcome: ReturnInspectionOutcomeSchema,
    authorizedByUserId: z.string().min(1),
    authorizationNote: z.string().min(1),
    idempotencyKey: z.string().min(1),
    createdAt: z.string().datetime({ offset: true }),
  })
  .strict();
export type InventoryAdjustmentSummary = z.infer<typeof InventoryAdjustmentSummarySchema>;

import { z } from 'zod';
import { CurrencySchema, MinorUnitsSchema, paginatedResponse } from './primitives';

export const RefundStatusSchema = z.enum([
  'REQUESTED',
  'UNDER_REVIEW',
  'APPROVED',
  'AUTHORIZED',
  'PROCESSING',
  'SUCCEEDED',
  'REJECTED',
  'FAILED',
  'CANCELLED',
  'RECONCILIATION_REQUIRED',
]);
export type RefundStatus = z.infer<typeof RefundStatusSchema>;

export const RefundAttemptStatusSchema = z.enum([
  'CREATED',
  'INITIATED',
  'AWAITING_PROVIDER',
  'SUCCEEDED',
  'FAILED',
  'UNKNOWN',
  'REQUIRES_RECONCILIATION',
  'CANCELLED',
]);
export type RefundAttemptStatus = z.infer<typeof RefundAttemptStatusSchema>;

export const RefundProviderSchema = z.enum([
  'SIMULATION',
  'MPESA_DARAJA_DISABLED',
  'BANK_TRANSFER_DISABLED',
]);
export type RefundProvider = z.infer<typeof RefundProviderSchema>;

export const RefundCommissionTreatmentSchema = z.enum([
  'PENDING_POLICY_DECISION',
  'COMMISSION_RETAINED',
  'COMMISSION_PROPORTIONAL_REVERSAL',
]);
export type RefundCommissionTreatment = z.infer<typeof RefundCommissionTreatmentSchema>;

export const RefundReconciliationIssueTypeSchema = z.enum([
  'AMOUNT_MISMATCH',
  'CURRENCY_MISMATCH',
  'ALLOCATION_MISMATCH',
  'DUPLICATE_CALLBACK',
  'UNKNOWN_PROVIDER_STATUS',
  'REVERSED_OR_DISPUTED_REFUND',
  'PROVIDER_FAILURE',
  'DELAYED_CONFIRMATION',
]);
export type RefundReconciliationIssueType = z.infer<typeof RefundReconciliationIssueTypeSchema>;

export const RefundItemSummarySchema = z
  .object({
    id: z.string().min(1),
    refundId: z.string().min(1),
    orderItemId: z.string().min(1),
    returnItemId: z.string().nullable(),
    quantity: z.number().int().min(1),
    unitPriceMinor: MinorUnitsSchema,
    amountMinor: MinorUnitsSchema,
    currency: CurrencySchema,
  })
  .strict();
export type RefundItemSummary = z.infer<typeof RefundItemSummarySchema>;

export const RefundAuthorizationSummarySchema = z
  .object({
    id: z.string().min(1),
    refundId: z.string().min(1),
    authorizedAmountMinor: MinorUnitsSchema,
    currency: CurrencySchema,
    paymentAllocationId: z.string().nullable(),
    authorizingUserId: z.string().min(1),
    authorizationReason: z.string().min(1),
    authorizationRef: z.string().min(1),
    version: z.number().int().min(1),
    idempotencyKey: z.string().min(1),
    authorizedAt: z.string().datetime({ offset: true }),
  })
  .strict();
export type RefundAuthorizationSummary = z.infer<typeof RefundAuthorizationSummarySchema>;

export const RefundAttemptSummarySchema = z
  .object({
    id: z.string().min(1),
    attemptNumber: z.string().min(1),
    refundId: z.string().min(1),
    authorizationId: z.string().min(1),
    environment: z.enum(['SIMULATION', 'SANDBOX', 'PRODUCTION']),
    provider: RefundProviderSchema,
    merchantReference: z.string().min(1),
    providerRequestId: z.string().nullable(),
    providerTransactionRef: z.string().nullable(),
    amountMinor: MinorUnitsSchema,
    currency: CurrencySchema,
    status: RefundAttemptStatusSchema,
    failureCode: z.string().nullable(),
    failureDescription: z.string().nullable(),
    initiatedAt: z.string().datetime({ offset: true }).nullable(),
    completedAt: z.string().datetime({ offset: true }).nullable(),
    createdAt: z.string().datetime({ offset: true }),
  })
  .strict();
export type RefundAttemptSummary = z.infer<typeof RefundAttemptSummarySchema>;

export const RefundEventSummarySchema = z
  .object({
    id: z.string().min(1),
    refundId: z.string().min(1),
    refundAttemptId: z.string().nullable(),
    actorId: z.string().nullable(),
    actorRole: z.string().min(1),
    eventType: z.string().min(1),
    fromStatus: RefundStatusSchema.nullable(),
    toStatus: RefundStatusSchema,
    provider: RefundProviderSchema.nullable(),
    providerEventId: z.string().nullable(),
    amountMinor: MinorUnitsSchema.nullable(),
    currency: CurrencySchema.nullable(),
    note: z.string().nullable(),
    createdAt: z.string().datetime({ offset: true }),
  })
  .strict();
export type RefundEventSummary = z.infer<typeof RefundEventSummarySchema>;

export const RefundDetailSchema = z
  .object({
    id: z.string().min(1),
    refundNumber: z.string().min(1),
    checkoutGroupId: z.string().min(1),
    vendorOrderId: z.string().min(1),
    paymentIntentId: z.string().nullable(),
    paymentAllocationId: z.string().nullable(),
    returnRequestId: z.string().nullable(),
    buyerUserId: z.string().min(1),
    sellerProfileId: z.string().min(1),
    shopId: z.string().min(1),
    reason: z.string().min(1),
    explanation: z.string().nullable(),
    status: RefundStatusSchema,
    currency: CurrencySchema,
    merchandiseAmountMinor: MinorUnitsSchema,
    deliveryAmountMinor: MinorUnitsSchema,
    totalAmountMinor: MinorUnitsSchema,
    commissionTreatment: RefundCommissionTreatmentSchema,
    commissionImpactMinor: MinorUnitsSchema.nullable(),
    calculationSnapshot: z.record(z.string(), z.unknown()),
    initiatingActorId: z.string().min(1),
    initiatingActorRole: z.string().min(1),
    approvedByUserId: z.string().nullable(),
    approvedAt: z.string().datetime({ offset: true }).nullable(),
    rejectedByUserId: z.string().nullable(),
    rejectedAt: z.string().datetime({ offset: true }).nullable(),
    rejectionReason: z.string().nullable(),
    succeededAt: z.string().datetime({ offset: true }).nullable(),
    failedAt: z.string().datetime({ offset: true }).nullable(),
    cancelledAt: z.string().datetime({ offset: true }).nullable(),
    createdAt: z.string().datetime({ offset: true }),
    updatedAt: z.string().datetime({ offset: true }),
    liveExecutionEnabled: z.boolean(),
    items: z.array(RefundItemSummarySchema),
    authorization: RefundAuthorizationSummarySchema.nullable(),
    attempts: z.array(RefundAttemptSummarySchema),
    events: z.array(RefundEventSummarySchema),
  })
  .strict();
export type RefundDetail = z.infer<typeof RefundDetailSchema>;

export const RefundListResponseSchema = paginatedResponse(RefundDetailSchema);
export type RefundListResponse = z.infer<typeof RefundListResponseSchema>;

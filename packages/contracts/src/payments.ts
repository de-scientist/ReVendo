import { z } from 'zod';
import {
  CurrencySchema,
  MinorUnitsSchema,
  PositiveMinorUnitsSchema,
  paginatedResponse,
} from './primitives';

export const PaymentEnvironmentSchema = z.enum(['SIMULATION', 'SANDBOX', 'PRODUCTION']);
export type PaymentEnvironment = z.infer<typeof PaymentEnvironmentSchema>;

export const PaymentMethodSchema = z.enum([
  'SIMULATION',
  'MPESA_STK',
  'MPESA_PAYBILL',
  'BANK_TRANSFER',
]);
export type PaymentMethod = z.infer<typeof PaymentMethodSchema>;

export const PaymentProviderSchema = z.enum(['SIMULATION', 'MPESA_DARAJA', 'BANK_MANUAL']);
export type PaymentProvider = z.infer<typeof PaymentProviderSchema>;

export const PaymentIntentStatusSchema = z.enum([
  'CREATED',
  'PENDING',
  'SUCCEEDED',
  'FAILED',
  'EXPIRED',
  'CANCELLED',
  'REQUIRES_RECONCILIATION',
  'REVERSED',
]);
export type PaymentIntentStatus = z.infer<typeof PaymentIntentStatusSchema>;

export const PaymentAttemptStatusSchema = z.enum([
  'CREATED',
  'INITIATED',
  'AWAITING_PROVIDER',
  'SUCCEEDED',
  'FAILED',
  'CANCELLED',
  'EXPIRED',
  'UNKNOWN',
  'REQUIRES_RECONCILIATION',
]);
export type PaymentAttemptStatus = z.infer<typeof PaymentAttemptStatusSchema>;

export const PaymentEventVerificationStatusSchema = z.enum([
  'UNVERIFIED',
  'VERIFIED',
  'REJECTED',
  'UNMATCHED',
]);
export type PaymentEventVerificationStatus = z.infer<typeof PaymentEventVerificationStatusSchema>;

export const PaymentEventProcessingStatusSchema = z.enum([
  'RECEIVED',
  'PROCESSED',
  'IGNORED_DUPLICATE',
  'FAILED',
  'REQUIRES_RECONCILIATION',
]);
export type PaymentEventProcessingStatus = z.infer<typeof PaymentEventProcessingStatusSchema>;

export const PaymentAllocationStatusSchema = z.enum(['ALLOCATED', 'REVERSED']);
export type PaymentAllocationStatus = z.infer<typeof PaymentAllocationStatusSchema>;

export const PaymentReconciliationIssueTypeSchema = z.enum([
  'UNMATCHED_PAYMENT',
  'AMOUNT_MISMATCH',
  'REFERENCE_MISMATCH',
  'LATE_PAYMENT_AFTER_EXPIRY',
  'DUPLICATE_PAYMENT',
  'EXCESS_PAYMENT',
  'UNKNOWN_OUTCOME',
  'REVERSAL_RECEIVED',
  'MANUAL_BANK_VERIFICATION',
]);
export type PaymentReconciliationIssueType = z.infer<typeof PaymentReconciliationIssueTypeSchema>;

export const PaymentReconciliationStatusSchema = z.enum([
  'OPEN',
  'IN_REVIEW',
  'RESOLVED',
  'DISMISSED',
]);
export type PaymentReconciliationStatus = z.infer<typeof PaymentReconciliationStatusSchema>;

export const MaskedPhoneSchema = z
  .string()
  .regex(/^\+254\d\*{3,5}\d{3}$/, 'Expected masked Kenyan phone format (+2547***678)');

export const CommercialReadinessStatusSchema = z
  .object({
    readyForSandboxTest: z.boolean(),
    readyForProduction: z.literal(false),
    merchandiseOnlyTestScenario: z.boolean(),
    unresolvedDecisions: z.array(z.string()),
    notes: z.array(z.string()),
  })
  .strict();
export type CommercialReadinessStatus = z.infer<typeof CommercialReadinessStatusSchema>;

export const PaymentMethodAvailabilitySchema = z
  .object({
    method: PaymentMethodSchema,
    label: z.string().min(1),
    enabled: z.boolean(),
    environment: PaymentEnvironmentSchema,
    description: z.string().min(1),
    disabledReason: z.string().nullable(),
  })
  .strict();
export type PaymentMethodAvailability = z.infer<typeof PaymentMethodAvailabilitySchema>;

export const InitiatePaymentRequestSchema = z
  .object({
    checkoutGroupId: z.string().trim().min(1).max(40),
    paymentMethod: PaymentMethodSchema,
    phoneNumber: z.string().trim().min(9).max(20).optional(),
    buyerDeclaredReference: z.string().trim().min(3).max(80).optional(),
    buyerNote: z.string().trim().max(255).optional(),
    simulateOutcome: z.enum(['SUCCEED', 'FAIL', 'PENDING']).optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.paymentMethod === 'MPESA_STK' && !val.phoneNumber) {
      ctx.addIssue({
        code: 'custom',
        path: ['phoneNumber'],
        message: 'Kenyan M-Pesa phone number is required for STK Push',
      });
    }
  });
export type InitiatePaymentRequest = z.infer<typeof InitiatePaymentRequestSchema>;

export const PaymentAttemptSummarySchema = z
  .object({
    id: z.string().min(1),
    attemptNumber: z.string().min(1),
    paymentIntentId: z.string().min(1),
    environment: PaymentEnvironmentSchema,
    provider: PaymentProviderSchema,
    paymentMethod: PaymentMethodSchema,
    merchantReference: z.string().min(1),
    providerRequestId: z.string().nullable(),
    providerTransactionRef: z.string().nullable(),
    amountMinor: PositiveMinorUnitsSchema,
    currency: CurrencySchema,
    status: PaymentAttemptStatusSchema,
    maskedPayerRef: z.string().nullable(),
    initiatedAt: z.string().datetime({ offset: true }).nullable(),
    lastProviderUpdateAt: z.string().datetime({ offset: true }).nullable(),
    expiresAt: z.string().datetime({ offset: true }).nullable(),
    failureCode: z.string().nullable(),
    failureDescription: z.string().nullable(),
    createdAt: z.string().datetime({ offset: true }),
  })
  .strict();
export type PaymentAttemptSummary = z.infer<typeof PaymentAttemptSummarySchema>;

export const PaymentAllocationSummarySchema = z
  .object({
    id: z.string().min(1),
    paymentIntentId: z.string().min(1),
    paymentAttemptId: z.string().min(1),
    checkoutGroupId: z.string().min(1),
    vendorOrderId: z.string().min(1),
    allocatedAmountMinor: PositiveMinorUnitsSchema,
    currency: CurrencySchema,
    status: PaymentAllocationStatusSchema,
    createdAt: z.string().datetime({ offset: true }),
    reversedAt: z.string().datetime({ offset: true }).nullable(),
  })
  .strict();
export type PaymentAllocationSummary = z.infer<typeof PaymentAllocationSummarySchema>;

export const PaymentEventSummarySchema = z
  .object({
    id: z.string().min(1),
    environment: PaymentEnvironmentSchema,
    provider: PaymentProviderSchema,
    providerEventId: z.string().nullable(),
    providerTransactionRef: z.string().nullable(),
    providerRequestId: z.string().nullable(),
    merchantReference: z.string().nullable(),
    eventType: z.string().min(1),
    verificationStatus: PaymentEventVerificationStatusSchema,
    processingStatus: PaymentEventProcessingStatusSchema,
    processingResult: z.string().nullable(),
    amountMinor: MinorUnitsSchema.nullable(),
    currency: CurrencySchema.nullable(),
    payloadDigest: z.string().length(64),
    providerTimestamp: z.string().datetime({ offset: true }).nullable(),
    receivedAt: z.string().datetime({ offset: true }),
    processedAt: z.string().datetime({ offset: true }).nullable(),
  })
  .strict();
export type PaymentEventSummary = z.infer<typeof PaymentEventSummarySchema>;

export const PaymentIntentSummarySchema = z
  .object({
    id: z.string().min(1),
    intentNumber: z.string().min(1),
    checkoutGroupId: z.string().min(1),
    buyerUserId: z.string().min(1),
    environment: PaymentEnvironmentSchema,
    amountMinor: PositiveMinorUnitsSchema,
    capturedAmountMinor: MinorUnitsSchema,
    currency: CurrencySchema,
    status: PaymentIntentStatusSchema,
    selectedMethod: PaymentMethodSchema,
    referenceCode: z.string().min(1),
    expiresAt: z.string().datetime({ offset: true }),
    completedAt: z.string().datetime({ offset: true }).nullable(),
    createdAt: z.string().datetime({ offset: true }),
    updatedAt: z.string().datetime({ offset: true }),
  })
  .strict();
export type PaymentIntentSummary = z.infer<typeof PaymentIntentSummarySchema>;

export const CheckoutGroupPaymentStatusResponseSchema = z
  .object({
    checkoutGroupId: z.string().min(1),
    orderNumber: z.string().min(1),
    orderStatus: z.string().min(1),
    paymentStatus: z.string().min(1),
    currency: CurrencySchema,
    payableAmountMinor: PositiveMinorUnitsSchema,
    reservationExpiresAt: z.string().datetime({ offset: true }),
    activeEnvironment: PaymentEnvironmentSchema,
    commercialReadiness: CommercialReadinessStatusSchema,
    availableMethods: z.array(PaymentMethodAvailabilitySchema),
    paymentIntent: PaymentIntentSummarySchema.nullable(),
    attempts: z.array(PaymentAttemptSummarySchema),
    allocations: z.array(PaymentAllocationSummarySchema),
    statusMessage: z.string().min(1),
  })
  .strict()
  .superRefine((val, ctx) => {
    const allocatedTotal = val.allocations
      .filter((a) => a.status === 'ALLOCATED')
      .reduce((acc, a) => acc + BigInt(a.allocatedAmountMinor), 0n);
    if (val.paymentIntent && allocatedTotal > BigInt(val.paymentIntent.capturedAmountMinor)) {
      ctx.addIssue({
        code: 'custom',
        path: ['allocations'],
        message: 'Allocated total cannot exceed captured amount',
      });
    }
  });
export type CheckoutGroupPaymentStatusResponse = z.infer<
  typeof CheckoutGroupPaymentStatusResponseSchema
>;

export const InitiatePaymentResponseSchema = z
  .object({
    paymentIntent: PaymentIntentSummarySchema,
    attempt: PaymentAttemptSummarySchema,
    nextAction: z
      .object({
        type: z.enum([
          'AWAIT_STK_PROMPT',
          'AWAIT_PAYBILL_TRANSFER',
          'AWAIT_BANK_VERIFICATION',
          'CHECK_STATUS',
          'NONE',
        ]),
        instructions: z.string().min(1),
        referenceCode: z.string().min(1),
      })
      .strict(),
  })
  .strict();
export type InitiatePaymentResponse = z.infer<typeof InitiatePaymentResponseSchema>;

export const BuyerPaymentHistoryItemSchema = z
  .object({
    attemptId: z.string().min(1),
    attemptNumber: z.string().min(1),
    paymentIntentId: z.string().min(1),
    checkoutGroupId: z.string().min(1),
    method: PaymentMethodSchema,
    amountMinor: PositiveMinorUnitsSchema,
    currency: CurrencySchema,
    status: PaymentAttemptStatusSchema,
    maskedPayerRef: z.string().nullable(),
    providerTransactionRef: z.string().nullable(),
    createdAt: z.string().datetime({ offset: true }),
  })
  .strict();
export type BuyerPaymentHistoryItem = z.infer<typeof BuyerPaymentHistoryItemSchema>;

export const BuyerPaymentHistoryResponseSchema = paginatedResponse(BuyerPaymentHistoryItemSchema);
export type BuyerPaymentHistoryResponse = z.infer<typeof BuyerPaymentHistoryResponseSchema>;

export const BankTransferDeclarationRequestSchema = z
  .object({
    buyerDeclaredReference: z.string().trim().min(3).max(80),
    buyerNote: z.string().trim().max(255).optional(),
  })
  .strict();
export type BankTransferDeclarationRequest = z.infer<typeof BankTransferDeclarationRequestSchema>;

export const AdminVerifyBankTransferRequestSchema = z
  .object({
    decision: z.enum(['VERIFY', 'REJECT']),
    bankReference: z.string().trim().min(3).max(120),
    verifiedAmountMinor: PositiveMinorUnitsSchema,
    currency: CurrencySchema.default('KES'),
    reason: z.string().trim().min(5).max(500),
  })
  .strict();
export type AdminVerifyBankTransferRequest = z.infer<typeof AdminVerifyBankTransferRequestSchema>;

export const AdminReconciliationRecordSchema = z
  .object({
    id: z.string().min(1),
    environment: PaymentEnvironmentSchema,
    issueType: PaymentReconciliationIssueTypeSchema,
    status: PaymentReconciliationStatusSchema,
    provider: PaymentProviderSchema,
    paymentIntentId: z.string().nullable(),
    paymentAttemptId: z.string().nullable(),
    paymentEventId: z.string().nullable(),
    checkoutGroupId: z.string().nullable(),
    providerTransactionRef: z.string().nullable(),
    expectedAmountMinor: MinorUnitsSchema.nullable(),
    observedAmountMinor: MinorUnitsSchema.nullable(),
    currency: CurrencySchema,
    summary: z.string().min(1),
    resolvedByUserId: z.string().nullable(),
    resolutionNote: z.string().nullable(),
    resolvedAt: z.string().datetime({ offset: true }).nullable(),
    createdAt: z.string().datetime({ offset: true }),
    updatedAt: z.string().datetime({ offset: true }),
  })
  .strict();
export type AdminReconciliationRecord = z.infer<typeof AdminReconciliationRecordSchema>;

export const AdminReconciliationListResponseSchema = paginatedResponse(
  AdminReconciliationRecordSchema,
);
export type AdminReconciliationListResponse = z.infer<
  typeof AdminReconciliationListResponseSchema
>;

export const AdminResolveReconciliationRequestSchema = z
  .object({
    status: z.enum(['IN_REVIEW', 'RESOLVED', 'DISMISSED']),
    resolutionNote: z.string().trim().min(5).max(500),
  })
  .strict();
export type AdminResolveReconciliationRequest = z.infer<
  typeof AdminResolveReconciliationRequestSchema
>;

export const AdminPaymentIntentListItemSchema = z
  .object({
    intent: PaymentIntentSummarySchema,
    orderNumber: z.string().min(1),
    buyerEmail: z.string().email(),
    attemptCount: z.number().int().min(0),
    latestAttemptStatus: PaymentAttemptStatusSchema.nullable(),
    openReconciliationCount: z.number().int().min(0),
  })
  .strict();
export type AdminPaymentIntentListItem = z.infer<typeof AdminPaymentIntentListItemSchema>;

export const AdminPaymentIntentListResponseSchema = paginatedResponse(
  AdminPaymentIntentListItemSchema,
);
export type AdminPaymentIntentListResponse = z.infer<typeof AdminPaymentIntentListResponseSchema>;

export const AdminPaymentDetailResponseSchema = z
  .object({
    intent: PaymentIntentSummarySchema,
    orderNumber: z.string().min(1),
    orderStatus: z.string().min(1),
    paymentStatus: z.string().min(1),
    attempts: z.array(PaymentAttemptSummarySchema),
    events: z.array(PaymentEventSummarySchema),
    allocations: z.array(PaymentAllocationSummarySchema),
    reconciliations: z.array(AdminReconciliationRecordSchema),
  })
  .strict();
export type AdminPaymentDetailResponse = z.infer<typeof AdminPaymentDetailResponseSchema>;

export const MpesaStkCallbackMetadataItemSchema = z.object({
  Name: z.string().min(1),
  Value: z.union([z.string(), z.number()]).optional(),
});

export const MpesaStkCallbackBodySchema = z.object({
  Body: z.object({
    stkCallback: z.object({
      MerchantRequestID: z.string().min(1).max(120),
      CheckoutRequestID: z.string().min(1).max(120),
      ResultCode: z.number().int(),
      ResultDesc: z.string().min(1).max(255),
      CallbackMetadata: z
        .object({
          Item: z.array(MpesaStkCallbackMetadataItemSchema),
        })
        .optional(),
    }),
  }),
});
export type MpesaStkCallbackBody = z.infer<typeof MpesaStkCallbackBodySchema>;

export const PaybillReconciliationIntakeSchema = z
  .object({
    providerTransactionRef: z.string().trim().min(4).max(120),
    accountReference: z.string().trim().min(2).max(60),
    amountMinor: PositiveMinorUnitsSchema,
    currency: CurrencySchema.default('KES'),
    receivingShortcode: z.string().trim().min(4).max(20),
    transactionTimestamp: z.string().datetime({ offset: true }),
    maskedPayerRef: z.string().trim().max(40).optional(),
  })
  .strict();
export type PaybillReconciliationIntake = z.infer<typeof PaybillReconciliationIntakeSchema>;

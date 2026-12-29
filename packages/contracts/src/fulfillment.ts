import { z } from 'zod';
import { CurrencySchema, MinorUnitsSchema, paginatedResponse } from './primitives';

export const FulfillmentMethodSchema = z.enum(['DELIVERY', 'PICKUP']);
export type FulfillmentMethod = z.infer<typeof FulfillmentMethodSchema>;

export const FulfillmentStatusSchema = z.enum([
  'PENDING',
  'PREPARING',
  'READY_FOR_HANDOVER',
  'IN_TRANSIT',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'READY_FOR_PICKUP',
  'COLLECTED',
  'COMPLETED',
  'CANCELLED',
  'EXCEPTION',
]);
export type FulfillmentStatus = z.infer<typeof FulfillmentStatusSchema>;

export const FulfillmentExceptionCategorySchema = z.enum([
  'CARRIER_NO_SHOW',
  'DISPATCH_DELAYED',
  'BUYER_UNAVAILABLE',
  'COLLECTION_VERIFICATION_FAILED',
  'INCOMPLETE_ADDRESS',
  'GOODS_MISSING',
  'GOODS_DAMAGED_OR_INCORRECT',
  'BUYER_DISPUTES_RECEIPT',
  'HANDOVER_EVIDENCE_INCOMPLETE',
  'INVENTORY_STATE_MISMATCH',
  'OTHER',
]);
export type FulfillmentExceptionCategory = z.infer<typeof FulfillmentExceptionCategorySchema>;

export const FulfillmentExceptionStatusSchema = z.enum([
  'OPEN',
  'IN_REVIEW',
  'RESOLVED',
  'DISMISSED',
]);
export type FulfillmentExceptionStatus = z.infer<typeof FulfillmentExceptionStatusSchema>;

export const DeliveryAddressSnapshotSchema = z
  .object({
    recipientName: z.string().trim().min(2).max(120),
    recipientPhone: z.string().trim().min(7).max(25),
    county: z.string().trim().min(2).max(80),
    town: z.string().trim().min(2).max(80),
    addressLine: z.string().trim().min(4).max(255),
    deliveryNotes: z.string().trim().max(300).optional(),
  })
  .strict();
export type DeliveryAddressSnapshot = z.infer<typeof DeliveryAddressSnapshotSchema>;

export const PickupLocationSnapshotSchema = z
  .object({
    shopName: z.string().trim().min(1).max(120),
    county: z.string().trim().min(2).max(80),
    town: z.string().trim().min(2).max(80),
    publicPhone: z.string().trim().max(30).nullable().optional(),
    pickupInstructions: z.string().trim().max(300).optional(),
  })
  .strict();
export type PickupLocationSnapshot = z.infer<typeof PickupLocationSnapshotSchema>;

export const FulfillmentEventSchema = z
  .object({
    id: z.string().min(1),
    fulfillmentId: z.string().min(1),
    vendorOrderId: z.string().min(1),
    actorId: z.string().nullable(),
    actorType: z.string().min(1),
    eventType: z.string().min(1),
    fromStatus: FulfillmentStatusSchema.nullable(),
    toStatus: FulfillmentStatusSchema,
    verificationMethod: z.string().nullable(),
    evidenceReference: z.string().nullable(),
    trackingReference: z.string().nullable(),
    correlationId: z.string().nullable(),
    metadata: z.record(z.string(), z.unknown()).nullable(),
    createdAt: z.string().datetime({ offset: true }),
  })
  .strict();
export type FulfillmentEvent = z.infer<typeof FulfillmentEventSchema>;

export const FulfillmentExceptionRecordSchema = z
  .object({
    id: z.string().min(1),
    fulfillmentId: z.string().min(1),
    vendorOrderId: z.string().min(1),
    reportedByUserId: z.string().min(1),
    reportedByActorType: z.string().min(1),
    category: FulfillmentExceptionCategorySchema,
    status: FulfillmentExceptionStatusSchema,
    description: z.string().min(1),
    evidenceReference: z.string().nullable(),
    previousFulfillmentStatus: FulfillmentStatusSchema,
    resolvedByUserId: z.string().nullable(),
    resolutionNote: z.string().nullable(),
    resolvedAt: z.string().datetime({ offset: true }).nullable(),
    createdAt: z.string().datetime({ offset: true }),
    updatedAt: z.string().datetime({ offset: true }),
  })
  .strict();
export type FulfillmentExceptionRecord = z.infer<typeof FulfillmentExceptionRecordSchema>;

export const FulfillmentDetailSchema = z
  .object({
    id: z.string().min(1),
    fulfillmentNumber: z.string().min(1),
    vendorOrderId: z.string().min(1),
    checkoutGroupId: z.string().min(1),
    shopId: z.string().min(1),
    method: FulfillmentMethodSchema,
    status: FulfillmentStatusSchema,
    previousStatusBeforeException: FulfillmentStatusSchema.nullable(),
    deliveryAddressSnapshot: DeliveryAddressSnapshotSchema.nullable(),
    pickupLocationSnapshot: PickupLocationSnapshotSchema.nullable(),
    carrierName: z.string().nullable(),
    carrierContact: z.string().nullable(),
    trackingReference: z.string().nullable(),
    handoverEvidenceRef: z.string().nullable(),
    inventoryConsumed: z.boolean(),
    inventoryConsumedAt: z.string().datetime({ offset: true }).nullable(),
    preparedAt: z.string().datetime({ offset: true }).nullable(),
    readyAt: z.string().datetime({ offset: true }).nullable(),
    dispatchedAt: z.string().datetime({ offset: true }).nullable(),
    handedOverAt: z.string().datetime({ offset: true }).nullable(),
    deliveredAt: z.string().datetime({ offset: true }).nullable(),
    collectedAt: z.string().datetime({ offset: true }).nullable(),
    buyerConfirmedAt: z.string().datetime({ offset: true }).nullable(),
    completedAt: z.string().datetime({ offset: true }).nullable(),
    cancelledAt: z.string().datetime({ offset: true }).nullable(),
    cancellationReason: z.string().nullable(),
    createdAt: z.string().datetime({ offset: true }),
    updatedAt: z.string().datetime({ offset: true }),
    events: z.array(FulfillmentEventSchema),
    exceptions: z.array(FulfillmentExceptionRecordSchema),
  })
  .strict();
export type FulfillmentDetail = z.infer<typeof FulfillmentDetailSchema>;

export const BuyerFulfillmentResponseSchema = z
  .object({
    vendorOrderId: z.string().min(1),
    vendorOrderNumber: z.string().min(1),
    vendorOrderStatus: z.string().min(1),
    checkoutGroupId: z.string().min(1),
    shopId: z.string().min(1),
    shopName: z.string().min(1),
    paymentConfirmed: z.boolean(),
    canConfigureMethod: z.boolean(),
    canConfirmReceipt: z.boolean(),
    canReportException: z.boolean(),
    canViewCollectionCode: z.boolean(),
    fulfillment: FulfillmentDetailSchema.nullable(),
  })
  .strict();
export type BuyerFulfillmentResponse = z.infer<typeof BuyerFulfillmentResponseSchema>;

export const VendorFulfillmentResponseSchema = z
  .object({
    vendorOrderId: z.string().min(1),
    vendorOrderNumber: z.string().min(1),
    vendorOrderStatus: z.string().min(1),
    checkoutGroupId: z.string().min(1),
    paymentConfirmed: z.boolean(),
    allowedActions: z.array(z.string()),
    fulfillment: FulfillmentDetailSchema.nullable(),
  })
  .strict();
export type VendorFulfillmentResponse = z.infer<typeof VendorFulfillmentResponseSchema>;

export const CollectionCodeResponseSchema = z
  .object({
    fulfillmentId: z.string().min(1),
    vendorOrderId: z.string().min(1),
    code: z.string().min(6).max(32),
    expiresAt: z.string().datetime({ offset: true }),
    usedAt: z.string().datetime({ offset: true }).nullable(),
    attemptCount: z.number().int().min(0),
    maxAttempts: z.number().int().min(1),
  })
  .strict();
export type CollectionCodeResponse = z.infer<typeof CollectionCodeResponseSchema>;

export const ConfigureFulfillmentInputSchema = z
  .object({
    method: FulfillmentMethodSchema,
    deliveryAddress: DeliveryAddressSnapshotSchema.optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.method === 'DELIVERY' && !val.deliveryAddress) {
      ctx.addIssue({
        code: 'custom',
        message: 'deliveryAddress is required when method is DELIVERY',
        path: ['deliveryAddress'],
      });
    }
  });
export type ConfigureFulfillmentInput = z.infer<typeof ConfigureFulfillmentInputSchema>;

export const PrepareFulfillmentInputSchema = z
  .object({
    method: FulfillmentMethodSchema.optional(),
    deliveryAddress: DeliveryAddressSnapshotSchema.optional(),
    notes: z.string().trim().max(300).optional(),
  })
  .strict();
export type PrepareFulfillmentInput = z.infer<typeof PrepareFulfillmentInputSchema>;

export const ReadyFulfillmentInputSchema = z
  .object({
    pickupInstructions: z.string().trim().max(300).optional(),
    notes: z.string().trim().max(300).optional(),
  })
  .strict();
export type ReadyFulfillmentInput = z.infer<typeof ReadyFulfillmentInputSchema>;

export const DispatchFulfillmentInputSchema = z
  .object({
    carrierName: z.string().trim().min(2).max(120),
    carrierContact: z.string().trim().min(4).max(40).optional(),
    trackingReference: z.string().trim().min(2).max(120).optional(),
    handoverEvidenceRef: z.string().trim().min(2).max(255),
    notes: z.string().trim().max(300).optional(),
  })
  .strict();
export type DispatchFulfillmentInput = z.infer<typeof DispatchFulfillmentInputSchema>;

export const OutForDeliveryInputSchema = z
  .object({
    trackingReference: z.string().trim().min(2).max(120).optional(),
    evidenceReference: z.string().trim().min(2).max(255).optional(),
    notes: z.string().trim().max(300).optional(),
  })
  .strict();
export type OutForDeliveryInput = z.infer<typeof OutForDeliveryInputSchema>;

export const MarkDeliveredInputSchema = z
  .object({
    evidenceReference: z.string().trim().min(2).max(255),
    notes: z.string().trim().max(300).optional(),
  })
  .strict();
export type MarkDeliveredInput = z.infer<typeof MarkDeliveredInputSchema>;

export const VerifyCollectionInputSchema = z
  .object({
    collectionCode: z.string().trim().min(6).max(32),
    evidenceReference: z.string().trim().min(2).max(255).optional(),
    notes: z.string().trim().max(300).optional(),
  })
  .strict();
export type VerifyCollectionInput = z.infer<typeof VerifyCollectionInputSchema>;

export const ConfirmReceiptInputSchema = z
  .object({
    notes: z.string().trim().max(300).optional(),
  })
  .strict();
export type ConfirmReceiptInput = z.infer<typeof ConfirmReceiptInputSchema>;

export const ReportFulfillmentExceptionInputSchema = z
  .object({
    category: FulfillmentExceptionCategorySchema,
    description: z.string().trim().min(5).max(1000),
    evidenceReference: z.string().trim().min(2).max(255).optional(),
  })
  .strict();
export type ReportFulfillmentExceptionInput = z.infer<
  typeof ReportFulfillmentExceptionInputSchema
>;

export const ResolveFulfillmentExceptionInputSchema = z
  .object({
    decision: z.enum(['RESOLVE', 'DISMISS']),
    resolutionNote: z.string().trim().min(5).max(500),
    restoreStatus: FulfillmentStatusSchema.optional(),
  })
  .strict();
export type ResolveFulfillmentExceptionInput = z.infer<
  typeof ResolveFulfillmentExceptionInputSchema
>;

export const AdminFulfillmentSummarySchema = z
  .object({
    id: z.string().min(1),
    fulfillmentNumber: z.string().min(1),
    vendorOrderId: z.string().min(1),
    vendorOrderNumber: z.string().min(1),
    checkoutGroupId: z.string().min(1),
    checkoutGroupOrderNumber: z.string().min(1),
    shopId: z.string().min(1),
    shopName: z.string().min(1),
    method: FulfillmentMethodSchema,
    status: FulfillmentStatusSchema,
    vendorOrderStatus: z.string().min(1),
    paymentStatus: z.string().min(1),
    merchandiseSubtotalMinor: MinorUnitsSchema,
    currency: CurrencySchema,
    inventoryConsumed: z.boolean(),
    openExceptionCount: z.number().int().min(0),
    trackingReference: z.string().nullable(),
    createdAt: z.string().datetime({ offset: true }),
    updatedAt: z.string().datetime({ offset: true }),
  })
  .strict();
export type AdminFulfillmentSummary = z.infer<typeof AdminFulfillmentSummarySchema>;

export const AdminFulfillmentListResponseSchema = paginatedResponse(AdminFulfillmentSummarySchema);
export type AdminFulfillmentListResponse = z.infer<typeof AdminFulfillmentListResponseSchema>;

export const AdminFulfillmentDetailSchema = z
  .object({
    fulfillment: FulfillmentDetailSchema,
    vendorOrderNumber: z.string().min(1),
    vendorOrderStatus: z.string().min(1),
    checkoutGroupOrderNumber: z.string().min(1),
    paymentStatus: z.string().min(1),
    shopName: z.string().min(1),
    merchandiseSubtotalMinor: MinorUnitsSchema,
    currency: CurrencySchema,
    reservations: z.array(
      z.object({
        id: z.string().min(1),
        reservationRef: z.string().min(1),
        productOfferId: z.string().min(1),
        quantity: z.number().int().min(1),
        status: z.string().min(1),
        committedAt: z.string().datetime({ offset: true }).nullable(),
        consumedAt: z.string().datetime({ offset: true }).nullable(),
      }),
    ),
  })
  .strict();
export type AdminFulfillmentDetail = z.infer<typeof AdminFulfillmentDetailSchema>;

import { z } from 'zod';
import { CommissionRuleScopeSchema } from './checkout';
import {
  ProductOfferConditionSchema,
  ReturnPolicyTypeSchema,
  WarrantyTypeSchema,
} from './offers';
import {
  CurrencySchema,
  MinorUnitsSchema,
  PaginationInputSchema,
  paginatedResponse,
} from './primitives';

export const ORDER_PAYMENT_UNPROCESSED_NOTICE =
  'Payment has not been processed. Inventory is temporarily reserved pending payment integration in a subsequent phase.';

export const CheckoutGroupStatusSchema = z.enum([
  'AWAITING_PAYMENT',
  'PAYMENT_PENDING',
  'PARTIALLY_PAID',
  'PAID',
  'CANCELLED',
  'EXPIRED',
  'COMPLETED',
]);
export type CheckoutGroupStatus = z.infer<typeof CheckoutGroupStatusSchema>;

export const VendorOrderStatusSchema = z.enum([
  'AWAITING_PAYMENT',
  'PAYMENT_PENDING',
  'PAID',
  'CANCELLED',
  'EXPIRED',
  'PROCESSING',
  'COMPLETED',
  'DISPUTED',
]);
export type VendorOrderStatus = z.infer<typeof VendorOrderStatusSchema>;

export const InventoryReservationStatusSchema = z.enum([
  'ACTIVE',
  'COMMITTED',
  'RELEASED',
  'CONSUMED',
  'EXPIRED',
]);
export type InventoryReservationStatus = z.infer<typeof InventoryReservationStatusSchema>;

export const InventoryReservationSummarySchema = z
  .object({
    id: z.string().min(1),
    reservationRef: z.string().min(1),
    productOfferId: z.string().min(1),
    quantity: z.number().int().min(1),
    status: InventoryReservationStatusSchema,
    expiresAt: z.string().datetime({ offset: true }),
    committedAt: z.string().datetime({ offset: true }).nullable(),
    releasedAt: z.string().datetime({ offset: true }).nullable(),
    expiredAt: z.string().datetime({ offset: true }).nullable(),
    consumedAt: z.string().datetime({ offset: true }).nullable(),
    releaseReason: z.string().nullable(),
  })
  .strict();
export type InventoryReservationSummary = z.infer<typeof InventoryReservationSummarySchema>;

export const OrderCommissionSnapshotSchema = z
  .object({
    commissionRuleId: z.string().min(1),
    ruleScope: CommissionRuleScopeSchema,
    ruleVersion: z.number().int().min(1),
    rateBps: z.number().int().min(0).max(10000),
    fixedFeeMinor: MinorUnitsSchema,
    applyToDelivery: z.boolean(),
    baseAmountMinor: MinorUnitsSchema,
    commissionMinor: MinorUnitsSchema,
    vendorProceedsMinor: MinorUnitsSchema,
    currency: CurrencySchema,
    roundingMode: z.literal('HALF_UP'),
    calculatedAt: z.string().datetime({ offset: true }),
  })
  .strict();
export type OrderCommissionSnapshot = z.infer<typeof OrderCommissionSnapshotSchema>;

export const OrderItemSnapshotSchema = z
  .object({
    id: z.string().min(1),
    sourceQuoteItemId: z.string().min(1).nullable(),
    productId: z.string().min(1),
    productOfferId: z.string().min(1),
    shopId: z.string().min(1),
    sellerProfileId: z.string().min(1),
    categoryId: z.string().min(1),
    productName: z.string().min(1),
    productSlug: z.string().min(1),
    productModel: z.string().min(1),
    brandName: z.string().min(1),
    shopName: z.string().min(1),
    vendorSku: z.string().min(1),
    condition: ProductOfferConditionSchema,
    warrantyType: WarrantyTypeSchema,
    warrantyDurationMonths: z.number().int().min(0).nullable(),
    returnPolicyType: ReturnPolicyTypeSchema,
    returnWindowDays: z.number().int().min(0).nullable(),
    quantity: z.number().int().min(1),
    unitPriceMinor: MinorUnitsSchema,
    lineSubtotalMinor: MinorUnitsSchema,
    currency: CurrencySchema,
    commissionSnapshot: OrderCommissionSnapshotSchema.nullable(),
    reservation: InventoryReservationSummarySchema.nullable(),
  })
  .strict();
export type OrderItemSnapshot = z.infer<typeof OrderItemSnapshotSchema>;

export const VendorOrderFulfillmentSummarySchema = z
  .object({
    id: z.string().min(1),
    fulfillmentNumber: z.string().min(1),
    method: z.enum(['DELIVERY', 'PICKUP']),
    status: z.enum([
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
    ]),
    trackingReference: z.string().nullable(),
    inventoryConsumed: z.boolean(),
    updatedAt: z.string().datetime({ offset: true }),
  })
  .strict();
export type VendorOrderFulfillmentSummary = z.infer<
  typeof VendorOrderFulfillmentSummarySchema
>;

export const VendorOrderDetailSchema = z
  .object({
    id: z.string().min(1),
    vendorOrderNumber: z.string().min(1),
    checkoutGroupId: z.string().min(1),
    sellerProfileId: z.string().min(1),
    shopId: z.string().min(1),
    shopName: z.string().min(1),
    shopSlug: z.string().min(1),
    shopCounty: z.string().nullable(),
    shopTown: z.string().nullable(),
    status: VendorOrderStatusSchema,
    currency: CurrencySchema,
    itemCount: z.number().int().min(1),
    totalQuantity: z.number().int().min(1),
    merchandiseSubtotalMinor: MinorUnitsSchema,
    deliveryFeeMinor: MinorUnitsSchema.nullable(),
    commissionTotalMinor: MinorUnitsSchema,
    vendorProceedsTotalMinor: MinorUnitsSchema,
    canCancel: z.boolean(),
    reservationExpiresAt: z.string().datetime({ offset: true }),
    cancelledAt: z.string().datetime({ offset: true }).nullable(),
    cancellationReason: z.string().nullable(),
    expiredAt: z.string().datetime({ offset: true }).nullable(),
    createdAt: z.string().datetime({ offset: true }),
    updatedAt: z.string().datetime({ offset: true }),
    fulfillmentSummary: VendorOrderFulfillmentSummarySchema.nullable().optional(),
    items: z.array(OrderItemSnapshotSchema).min(1),
  })
  .strict();
export type VendorOrderDetail = z.infer<typeof VendorOrderDetailSchema>;

export const CheckoutGroupPolicySnapshotSchema = z
  .object({
    deliveryPolicyStatus: z.enum(['CONFIGURED', 'UNRESOLVED']),
    taxPolicyStatus: z.enum(['CONFIGURED', 'UNRESOLVED']),
    paymentMethodReady: z.boolean(),
    reservationTtlSeconds: z.number().int().min(1),
    reservationTtlOwnerApproved: z.boolean(),
  })
  .strict();
export type CheckoutGroupPolicySnapshot = z.infer<typeof CheckoutGroupPolicySnapshotSchema>;

function safeBigInt(value: string): bigint | null {
  if (!/^(0|[1-9]\d*)$/.test(value)) return null;
  try {
    return BigInt(value);
  } catch {
    return null;
  }
}

export const CheckoutGroupDetailSchema = z
  .object({
    id: z.string().min(1),
    orderNumber: z.string().min(1),
    sourceQuoteId: z.string().min(1),
    status: CheckoutGroupStatusSchema,
    currency: CurrencySchema,
    itemCount: z.number().int().min(1),
    totalQuantity: z.number().int().min(1),
    vendorOrderCount: z.number().int().min(1),
    merchandiseSubtotalMinor: MinorUnitsSchema,
    deliveryTotalMinor: MinorUnitsSchema.nullable(),
    taxTotalMinor: MinorUnitsSchema.nullable(),
    paymentFeeMinor: MinorUnitsSchema.nullable(),
    grandTotalMinor: MinorUnitsSchema.nullable(),
    paymentStatus: z.literal('UNPAID'),
    paymentProcessed: z.literal(false),
    paymentNotice: z.string().min(1),
    canCancel: z.boolean(),
    policySnapshot: CheckoutGroupPolicySnapshotSchema,
    reservationExpiresAt: z.string().datetime({ offset: true }),
    cancelledAt: z.string().datetime({ offset: true }).nullable(),
    cancellationReason: z.string().nullable(),
    expiredAt: z.string().datetime({ offset: true }).nullable(),
    createdAt: z.string().datetime({ offset: true }),
    updatedAt: z.string().datetime({ offset: true }),
    vendorOrders: z.array(VendorOrderDetailSchema).min(1),
  })
  .strict()
  .superRefine((group, ctx) => {
    if (group.vendorOrderCount !== group.vendorOrders.length) {
      ctx.addIssue({
        code: 'custom',
        message: 'vendorOrderCount must equal vendorOrders.length',
        path: ['vendorOrderCount'],
      });
    }

    let aggregateSubtotal = 0n;
    let aggregateItemCount = 0;
    let aggregateQuantity = 0;

    for (let voIdx = 0; voIdx < group.vendorOrders.length; voIdx += 1) {
      const vo = group.vendorOrders[voIdx];
      let voSubtotal = 0n;
      let voQuantity = 0;

      for (let iIdx = 0; iIdx < vo.items.length; iIdx += 1) {
        const item = vo.items[iIdx];
        const unitPrice = safeBigInt(item.unitPriceMinor);
        const lineSubtotal = safeBigInt(item.lineSubtotalMinor);
        if (unitPrice !== null && lineSubtotal !== null) {
          if (unitPrice * BigInt(item.quantity) !== lineSubtotal) {
            ctx.addIssue({
              code: 'custom',
              message: 'OrderItem lineSubtotalMinor must equal unitPriceMinor * quantity',
              path: ['vendorOrders', voIdx, 'items', iIdx, 'lineSubtotalMinor'],
            });
          }
          voSubtotal += lineSubtotal;
        }
        voQuantity += item.quantity;
      }

      if (vo.itemCount !== vo.items.length) {
        ctx.addIssue({
          code: 'custom',
          message: 'VendorOrder itemCount must equal items.length',
          path: ['vendorOrders', voIdx, 'itemCount'],
        });
      }
      if (vo.totalQuantity !== voQuantity) {
        ctx.addIssue({
          code: 'custom',
          message: 'VendorOrder totalQuantity must equal sum of item quantities',
          path: ['vendorOrders', voIdx, 'totalQuantity'],
        });
      }
      const declaredVoSubtotal = safeBigInt(vo.merchandiseSubtotalMinor);
      if (declaredVoSubtotal !== null && declaredVoSubtotal !== voSubtotal) {
        ctx.addIssue({
          code: 'custom',
          message: 'VendorOrder merchandiseSubtotalMinor must equal sum of item line subtotals',
          path: ['vendorOrders', voIdx, 'merchandiseSubtotalMinor'],
        });
      }

      aggregateSubtotal += voSubtotal;
      aggregateItemCount += vo.itemCount;
      aggregateQuantity += vo.totalQuantity;
    }

    if (aggregateItemCount !== group.itemCount) {
      ctx.addIssue({
        code: 'custom',
        message: 'CheckoutGroup itemCount must equal sum of vendor order item counts',
        path: ['itemCount'],
      });
    }
    if (aggregateQuantity !== group.totalQuantity) {
      ctx.addIssue({
        code: 'custom',
        message: 'CheckoutGroup totalQuantity must equal sum of vendor order quantities',
        path: ['totalQuantity'],
      });
    }
    const declaredGroupSubtotal = safeBigInt(group.merchandiseSubtotalMinor);
    if (declaredGroupSubtotal !== null && declaredGroupSubtotal !== aggregateSubtotal) {
      ctx.addIssue({
        code: 'custom',
        message: 'CheckoutGroup merchandiseSubtotalMinor must equal sum of vendor order subtotals',
        path: ['merchandiseSubtotalMinor'],
      });
    }
  });
export type CheckoutGroupDetail = z.infer<typeof CheckoutGroupDetailSchema>;

export const CheckoutGroupSummarySchema = z
  .object({
    id: z.string().min(1),
    orderNumber: z.string().min(1),
    sourceQuoteId: z.string().min(1),
    status: CheckoutGroupStatusSchema,
    currency: CurrencySchema,
    itemCount: z.number().int().min(1),
    totalQuantity: z.number().int().min(1),
    vendorOrderCount: z.number().int().min(1),
    merchandiseSubtotalMinor: MinorUnitsSchema,
    paymentStatus: z.literal('UNPAID'),
    reservationExpiresAt: z.string().datetime({ offset: true }),
    createdAt: z.string().datetime({ offset: true }),
  })
  .strict();
export type CheckoutGroupSummary = z.infer<typeof CheckoutGroupSummarySchema>;

export const CheckoutGroupListResponseSchema = paginatedResponse(CheckoutGroupSummarySchema);
export type CheckoutGroupListResponse = z.infer<typeof CheckoutGroupListResponseSchema>;

export const BuyerVendorOrderResponseSchema = z
  .object({
    checkoutGroupId: z.string().min(1),
    checkoutGroupOrderNumber: z.string().min(1),
    checkoutGroupStatus: CheckoutGroupStatusSchema,
    paymentStatus: z.literal('UNPAID'),
    paymentProcessed: z.literal(false),
    paymentNotice: z.string().min(1),
    vendorOrder: VendorOrderDetailSchema,
  })
  .strict();
export type BuyerVendorOrderResponse = z.infer<typeof BuyerVendorOrderResponseSchema>;

export const ConvertQuoteToOrderRequestSchema = z.object({}).strict();
export type ConvertQuoteToOrderRequest = z.infer<typeof ConvertQuoteToOrderRequestSchema>;

export const CancelOrderRequestSchema = z
  .object({
    reason: z.string().trim().min(1).max(255).optional(),
  })
  .strict();
export type CancelOrderRequest = z.infer<typeof CancelOrderRequestSchema>;

export const ListBuyerOrdersQuerySchema = PaginationInputSchema.extend({
  status: CheckoutGroupStatusSchema.optional(),
}).strict();
export type ListBuyerOrdersQuery = z.infer<typeof ListBuyerOrdersQuerySchema>;

export const ListVendorOrdersQuerySchema = PaginationInputSchema.extend({
  status: VendorOrderStatusSchema.optional(),
}).strict();
export type ListVendorOrdersQuery = z.infer<typeof ListVendorOrdersQuerySchema>;

export const VendorPortalOrderResponseSchema = VendorOrderDetailSchema;
export type VendorPortalOrderResponse = z.infer<typeof VendorPortalOrderResponseSchema>;

export const VendorPortalOrderListResponseSchema = paginatedResponse(VendorPortalOrderResponseSchema);
export type VendorPortalOrderListResponse = z.infer<typeof VendorPortalOrderListResponseSchema>;

export const OrderCreationErrorCodeSchema = z.enum([
  'QUOTE_NOT_FOUND',
  'QUOTE_EXPIRED',
  'QUOTE_ALREADY_CONVERTED',
  'QUOTE_SUPERSEDED',
  'QUOTE_CANCELLED',
  'QUOTE_INVALIDATED',
  'QUOTE_EMPTY',
  'PRICE_CHANGED',
  'INSUFFICIENT_STOCK',
  'OUT_OF_STOCK',
  'OFFER_UNAVAILABLE',
  'SHOP_UNAVAILABLE',
  'VENDOR_UNAVAILABLE',
  'PRODUCT_UNAVAILABLE',
  'COMMERCIAL_POLICY_UNRESOLVED',
  'COMMISSION_POLICY_UNAVAILABLE',
  'SELF_PURCHASE_NOT_ALLOWED',
]);
export type OrderCreationErrorCode = z.infer<typeof OrderCreationErrorCodeSchema>;

export const OrderCreationErrorDetailSchema = z
  .object({
    code: OrderCreationErrorCodeSchema,
    message: z.string().min(1),
    productOfferId: z.string().min(1).optional(),
    productName: z.string().min(1).optional(),
    requestedQuantity: z.number().int().min(1).optional(),
    availableQuantity: z.number().int().min(0).optional(),
    blockingPolicies: z.array(z.string()).optional(),
  })
  .strict();
export type OrderCreationErrorDetail = z.infer<typeof OrderCreationErrorDetailSchema>;

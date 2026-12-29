import { z } from 'zod';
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

export const CHECKOUT_QUOTE_DISCLAIMER =
  'Authoritative merchandise pricing quote. Does not reserve stock, lock inventory, or create an order. Delivery fees, taxes, and payment processing terms remain subject to configured policies.';

export const CheckoutQuoteStatusSchema = z.enum([
  'READY',
  'CONVERTED',
  'INVALIDATED',
  'EXPIRED',
  'CANCELLED',
  'SUPERSEDED',
]);
export type CheckoutQuoteStatus = z.infer<typeof CheckoutQuoteStatusSchema>;

export const CommissionRuleScopeSchema = z.enum([
  'VENDOR_CATEGORY',
  'VENDOR',
  'CATEGORY',
  'GLOBAL_DEFAULT',
]);
export type CommissionRuleScope = z.infer<typeof CommissionRuleScopeSchema>;

export const CheckoutPolicyStatusSchema = z.enum(['CONFIGURED', 'UNRESOLVED']);
export type CheckoutPolicyStatus = z.infer<typeof CheckoutPolicyStatusSchema>;

export const CheckoutPaymentFeePolicyStatusSchema = z.enum([
  'PLATFORM_ABSORBED_EXPECTED',
  'UNRESOLVED',
]);
export type CheckoutPaymentFeePolicyStatus = z.infer<
  typeof CheckoutPaymentFeePolicyStatusSchema
>;

export const CheckoutVendorCommercialPolicyStatusSchema = z.enum([
  'MERCHANDISE_ONLY',
  'UNRESOLVED_CHARGES',
  'READY',
]);
export type CheckoutVendorCommercialPolicyStatus = z.infer<
  typeof CheckoutVendorCommercialPolicyStatusSchema
>;

export const CheckoutQuoteIssueCodeSchema = z.enum([
  'DELIVERY_POLICY_UNRESOLVED',
  'TAX_POLICY_UNRESOLVED',
  'PAYMENT_METHOD_UNRESOLVED',
  'COMMISSION_POLICY_UNAVAILABLE',
  'QUOTE_TTL_UNAPPROVED_DEFAULT',
  'QUOTE_EXPIRED',
  'QUOTE_INVALIDATED',
  'QUOTE_CANCELLED',
  'QUOTE_SUPERSEDED',
]);
export type CheckoutQuoteIssueCode = z.infer<typeof CheckoutQuoteIssueCodeSchema>;

export const CheckoutQuoteIssueSchema = z
  .object({
    code: CheckoutQuoteIssueCodeSchema,
    severity: z.enum(['INFO', 'WARNING', 'BLOCKING']),
    domain: z.enum(['DELIVERY', 'TAX', 'PAYMENT', 'COMMISSION', 'LIFECYCLE', 'CART']),
    message: z.string().min(1),
  })
  .strict();
export type CheckoutQuoteIssue = z.infer<typeof CheckoutQuoteIssueSchema>;

export const CheckoutQuoteCommissionSnapshotSchema = z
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
export type CheckoutQuoteCommissionSnapshot = z.infer<
  typeof CheckoutQuoteCommissionSnapshotSchema
>;

export const CheckoutQuoteItemSnapshotSchema = z
  .object({
    id: z.string().min(1),
    cartItemId: z.string().min(1).nullable(),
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
    priceObservedAt: z.string().datetime({ offset: true }),
    priceAcknowledgedAt: z.string().datetime({ offset: true }).nullable(),
    availableStockAtQuote: z.number().int().min(0),
    commissionSnapshot: CheckoutQuoteCommissionSnapshotSchema.nullable(),
  })
  .strict();
export type CheckoutQuoteItemSnapshot = z.infer<typeof CheckoutQuoteItemSnapshotSchema>;

export const CheckoutVendorGroupSnapshotSchema = z
  .object({
    id: z.string().min(1),
    shopId: z.string().min(1),
    sellerProfileId: z.string().min(1),
    shopName: z.string().min(1),
    shopSlug: z.string().min(1),
    shopCounty: z.string().nullable(),
    shopTown: z.string().nullable(),
    currency: CurrencySchema,
    itemCount: z.number().int().min(1),
    totalQuantity: z.number().int().min(1),
    merchandiseSubtotalMinor: MinorUnitsSchema,
    deliveryFeeMinor: MinorUnitsSchema.nullable(),
    deliveryPolicyStatus: CheckoutPolicyStatusSchema,
    commercialPolicyStatus: CheckoutVendorCommercialPolicyStatusSchema,
    estimatedCommissionMinor: MinorUnitsSchema.nullable(),
    estimatedVendorProceedsMinor: MinorUnitsSchema.nullable(),
    items: z.array(CheckoutQuoteItemSnapshotSchema).min(1),
  })
  .strict();
export type CheckoutVendorGroupSnapshot = z.infer<typeof CheckoutVendorGroupSnapshotSchema>;

export const CheckoutQuoteReadinessSchema = z
  .object({
    pricingReady: z.boolean(),
    deliveryPricingReady: z.boolean(),
    taxPricingReady: z.boolean(),
    paymentMethodReady: z.boolean(),
    commissionReady: z.boolean(),
    readyForOrderCreation: z.boolean(),
  })
  .strict();
export type CheckoutQuoteReadiness = z.infer<typeof CheckoutQuoteReadinessSchema>;

export const CheckoutQuotePolicySnapshotSchema = z
  .object({
    deliveryPolicyStatus: CheckoutPolicyStatusSchema,
    taxPolicyStatus: CheckoutPolicyStatusSchema,
    paymentFeePolicyStatus: CheckoutPaymentFeePolicyStatusSchema,
    commissionApplyToDelivery: z.boolean(),
    quoteTtlSeconds: z.number().int().min(1),
    quoteTtlOwnerApproved: z.boolean(),
  })
  .strict();
export type CheckoutQuotePolicySnapshot = z.infer<typeof CheckoutQuotePolicySnapshotSchema>;

export const CheckoutQuoteResponseSchema = z
  .object({
    id: z.string().min(1),
    quoteNumber: z.string().min(1),
    cartId: z.string().min(1),
    status: CheckoutQuoteStatusSchema,
    supersedesQuoteId: z.string().min(1).nullable(),
    supersededByQuoteId: z.string().min(1).nullable(),
    currency: CurrencySchema,
    itemCount: z.number().int().min(1),
    totalQuantity: z.number().int().min(1),
    vendorGroupCount: z.number().int().min(1),
    merchandiseSubtotalMinor: MinorUnitsSchema,
    deliveryTotalMinor: MinorUnitsSchema.nullable(),
    taxTotalMinor: MinorUnitsSchema.nullable(),
    paymentFeeMinor: MinorUnitsSchema.nullable(),
    grandTotalMinor: MinorUnitsSchema.nullable(),
    estimatedCommissionTotalMinor: MinorUnitsSchema.nullable(),
    estimatedVendorProceedsTotalMinor: MinorUnitsSchema.nullable(),
    readiness: CheckoutQuoteReadinessSchema,
    policySnapshot: CheckoutQuotePolicySnapshotSchema,
    vendorGroups: z.array(CheckoutVendorGroupSnapshotSchema).min(1),
    issues: z.array(CheckoutQuoteIssueSchema),
    canRefresh: z.boolean(),
    canCancel: z.boolean(),
    reservesStock: z.literal(false),
    createsOrder: z.literal(false),
    pricingDisclaimer: z.string().min(1),
    createdAt: z.string().datetime({ offset: true }),
    expiresAt: z.string().datetime({ offset: true }),
    invalidatedAt: z.string().datetime({ offset: true }).nullable(),
    invalidationReason: z.string().nullable(),
    cancelledAt: z.string().datetime({ offset: true }).nullable(),
  })
  .strict()
  .superRefine((quote, ctx) => {
    const safeBigInt = (value: string): bigint | null => {
      if (!/^(0|[1-9]\d*)$/.test(value)) return null;
      try {
        return BigInt(value);
      } catch {
        return null;
      }
    };

    if (quote.vendorGroupCount !== quote.vendorGroups.length) {
      ctx.addIssue({
        code: 'custom',
        message: 'vendorGroupCount must equal vendorGroups.length',
        path: ['vendorGroupCount'],
      });
    }

    let aggregateSubtotal = 0n;
    let aggregateItemCount = 0;
    let aggregateQuantity = 0;

    for (let gIdx = 0; gIdx < quote.vendorGroups.length; gIdx += 1) {
      const group = quote.vendorGroups[gIdx];
      let groupSubtotal = 0n;
      let groupQuantity = 0;

      for (let iIdx = 0; iIdx < group.items.length; iIdx += 1) {
        const item = group.items[iIdx];
        const unitPrice = safeBigInt(item.unitPriceMinor);
        const lineSubtotal = safeBigInt(item.lineSubtotalMinor);
        if (unitPrice === null || lineSubtotal === null) {
          continue;
        }
        const expectedLine = unitPrice * BigInt(item.quantity);
        if (expectedLine !== lineSubtotal) {
          ctx.addIssue({
            code: 'custom',
            message: 'Item lineSubtotalMinor must equal unitPriceMinor * quantity',
            path: ['vendorGroups', gIdx, 'items', iIdx, 'lineSubtotalMinor'],
          });
        }
        groupSubtotal += lineSubtotal;
        groupQuantity += item.quantity;
      }

      if (group.itemCount !== group.items.length) {
        ctx.addIssue({
          code: 'custom',
          message: 'Vendor group itemCount must equal items.length',
          path: ['vendorGroups', gIdx, 'itemCount'],
        });
      }

      if (group.totalQuantity !== groupQuantity) {
        ctx.addIssue({
          code: 'custom',
          message: 'Vendor group totalQuantity must equal sum of item quantities',
          path: ['vendorGroups', gIdx, 'totalQuantity'],
        });
      }

      const declaredGroupSubtotal = safeBigInt(group.merchandiseSubtotalMinor);
      if (declaredGroupSubtotal !== null && groupSubtotal !== declaredGroupSubtotal) {
        ctx.addIssue({
          code: 'custom',
          message: 'Vendor group merchandiseSubtotalMinor must equal sum of item line subtotals',
          path: ['vendorGroups', gIdx, 'merchandiseSubtotalMinor'],
        });
      }

      aggregateSubtotal += groupSubtotal;
      aggregateItemCount += group.itemCount;
      aggregateQuantity += group.totalQuantity;
    }

    if (aggregateItemCount !== quote.itemCount) {
      ctx.addIssue({
        code: 'custom',
        message: 'Quote itemCount must equal sum of vendor group item counts',
        path: ['itemCount'],
      });
    }

    if (aggregateQuantity !== quote.totalQuantity) {
      ctx.addIssue({
        code: 'custom',
        message: 'Quote totalQuantity must equal sum of vendor group quantities',
        path: ['totalQuantity'],
      });
    }

    const declaredQuoteSubtotal = safeBigInt(quote.merchandiseSubtotalMinor);
    if (declaredQuoteSubtotal !== null && aggregateSubtotal !== declaredQuoteSubtotal) {
      ctx.addIssue({
        code: 'custom',
        message:
          'Quote merchandiseSubtotalMinor must reconcile with sum of vendor group subtotals',
        path: ['merchandiseSubtotalMinor'],
      });
    }
  });
export type CheckoutQuoteResponse = z.infer<typeof CheckoutQuoteResponseSchema>;

export const CheckoutQuoteSummarySchema = z
  .object({
    id: z.string().min(1),
    quoteNumber: z.string().min(1),
    cartId: z.string().min(1),
    status: CheckoutQuoteStatusSchema,
    currency: CurrencySchema,
    itemCount: z.number().int().min(1),
    totalQuantity: z.number().int().min(1),
    vendorGroupCount: z.number().int().min(1),
    merchandiseSubtotalMinor: MinorUnitsSchema,
    readyForOrderCreation: z.boolean(),
    createdAt: z.string().datetime({ offset: true }),
    expiresAt: z.string().datetime({ offset: true }),
  })
  .strict();
export type CheckoutQuoteSummary = z.infer<typeof CheckoutQuoteSummarySchema>;

export const CheckoutQuoteListResponseSchema = paginatedResponse(CheckoutQuoteSummarySchema);
export type CheckoutQuoteListResponse = z.infer<typeof CheckoutQuoteListResponseSchema>;

export const CreateCheckoutQuoteRequestSchema = z
  .object({
    cartId: z.string().trim().min(1).max(30).optional(),
  })
  .strict();
export type CreateCheckoutQuoteRequest = z.infer<typeof CreateCheckoutQuoteRequestSchema>;

export const RefreshCheckoutQuoteRequestSchema = z.object({}).strict();
export type RefreshCheckoutQuoteRequest = z.infer<typeof RefreshCheckoutQuoteRequestSchema>;

export const CancelCheckoutQuoteRequestSchema = z
  .object({
    reason: z.string().trim().min(1).max(255).optional(),
  })
  .strict();
export type CancelCheckoutQuoteRequest = z.infer<typeof CancelCheckoutQuoteRequestSchema>;

export const ListCheckoutQuotesQuerySchema = PaginationInputSchema.extend({
  status: CheckoutQuoteStatusSchema.optional(),
}).strict();
export type ListCheckoutQuotesQuery = z.infer<typeof ListCheckoutQuotesQuerySchema>;

import {
  CHECKOUT_QUOTE_DISCLAIMER,
  CancelCheckoutQuoteRequestSchema,
  CheckoutQuoteListResponseSchema,
  CheckoutQuoteResponseSchema,
  CreateCheckoutQuoteRequestSchema,
  ListCheckoutQuotesQuerySchema,
  RefreshCheckoutQuoteRequestSchema,
} from './checkout';

const NOW = '2026-12-29T13:00:00.000Z';
const EXPIRES = '2026-12-29T13:15:00.000Z';

function buildValidQuote() {
  return {
    id: 'quote_1',
    quoteNumber: 'QT-2026-000001',
    cartId: 'cart_1',
    status: 'READY' as const,
    supersedesQuoteId: null,
    supersededByQuoteId: null,
    currency: 'KES' as const,
    itemCount: 2,
    totalQuantity: 3,
    vendorGroupCount: 2,
    merchandiseSubtotalMinor: '350000',
    deliveryTotalMinor: null,
    taxTotalMinor: null,
    paymentFeeMinor: null,
    grandTotalMinor: null,
    estimatedCommissionTotalMinor: '35000',
    estimatedVendorProceedsTotalMinor: '315000',
    readiness: {
      pricingReady: true,
      deliveryPricingReady: false,
      taxPricingReady: false,
      paymentMethodReady: false,
      commissionReady: true,
      readyForOrderCreation: false,
    },
    policySnapshot: {
      deliveryPolicyStatus: 'UNRESOLVED' as const,
      taxPolicyStatus: 'UNRESOLVED' as const,
      paymentFeePolicyStatus: 'PLATFORM_ABSORBED_EXPECTED' as const,
      commissionApplyToDelivery: false,
      quoteTtlSeconds: 900,
      quoteTtlOwnerApproved: false,
    },
    vendorGroups: [
      {
        id: 'vg_1',
        shopId: 'shop_1',
        sellerProfileId: 'seller_1',
        shopName: 'Nairobi Tech Hub',
        shopSlug: 'nairobi-tech-hub',
        shopCounty: 'Nairobi',
        shopTown: 'Westlands',
        currency: 'KES' as const,
        itemCount: 1,
        totalQuantity: 2,
        merchandiseSubtotalMinor: '200000',
        deliveryFeeMinor: null,
        deliveryPolicyStatus: 'UNRESOLVED' as const,
        commercialPolicyStatus: 'MERCHANDISE_ONLY' as const,
        estimatedCommissionMinor: '20000',
        estimatedVendorProceedsMinor: '180000',
        items: [
          {
            id: 'qi_1',
            cartItemId: 'ci_1',
            productId: 'prod_1',
            productOfferId: 'offer_1',
            shopId: 'shop_1',
            sellerProfileId: 'seller_1',
            categoryId: 'cat_1',
            productName: 'ThinkPad T14 Gen 3',
            productSlug: 'thinkpad-t14-gen-3',
            productModel: 'T14-G3',
            brandName: 'Lenovo',
            shopName: 'Nairobi Tech Hub',
            vendorSku: 'NTH-T14-01',
            condition: 'NEW' as const,
            warrantyType: 'MANUFACTURER' as const,
            warrantyDurationMonths: 12,
            returnPolicyType: 'ACCEPTED' as const,
            returnWindowDays: 7,
            quantity: 2,
            unitPriceMinor: '100000',
            lineSubtotalMinor: '200000',
            currency: 'KES' as const,
            priceObservedAt: NOW,
            priceAcknowledgedAt: null,
            availableStockAtQuote: 5,
            commissionSnapshot: {
              commissionRuleId: 'cr_global_default_kes_v1',
              ruleScope: 'GLOBAL_DEFAULT' as const,
              ruleVersion: 1,
              rateBps: 1000,
              fixedFeeMinor: '0',
              applyToDelivery: false,
              baseAmountMinor: '200000',
              commissionMinor: '20000',
              vendorProceedsMinor: '180000',
              currency: 'KES' as const,
              roundingMode: 'HALF_UP' as const,
              calculatedAt: NOW,
            },
          },
        ],
      },
      {
        id: 'vg_2',
        shopId: 'shop_2',
        sellerProfileId: 'seller_2',
        shopName: 'Mombasa IT Centre',
        shopSlug: 'mombasa-it-centre',
        shopCounty: 'Mombasa',
        shopTown: 'Nyali',
        currency: 'KES' as const,
        itemCount: 1,
        totalQuantity: 1,
        merchandiseSubtotalMinor: '150000',
        deliveryFeeMinor: null,
        deliveryPolicyStatus: 'UNRESOLVED' as const,
        commercialPolicyStatus: 'MERCHANDISE_ONLY' as const,
        estimatedCommissionMinor: '15000',
        estimatedVendorProceedsMinor: '135000',
        items: [
          {
            id: 'qi_2',
            cartItemId: 'ci_2',
            productId: 'prod_2',
            productOfferId: 'offer_2',
            shopId: 'shop_2',
            sellerProfileId: 'seller_2',
            categoryId: 'cat_2',
            productName: 'Dell UltraSharp 27',
            productSlug: 'dell-ultrasharp-27',
            productModel: 'U2723QE',
            brandName: 'Dell',
            shopName: 'Mombasa IT Centre',
            vendorSku: 'MIC-U27-01',
            condition: 'NEW' as const,
            warrantyType: 'SELLER' as const,
            warrantyDurationMonths: 6,
            returnPolicyType: 'CONDITIONAL' as const,
            returnWindowDays: 7,
            quantity: 1,
            unitPriceMinor: '150000',
            lineSubtotalMinor: '150000',
            currency: 'KES' as const,
            priceObservedAt: NOW,
            priceAcknowledgedAt: NOW,
            availableStockAtQuote: 3,
            commissionSnapshot: {
              commissionRuleId: 'cr_global_default_kes_v1',
              ruleScope: 'GLOBAL_DEFAULT' as const,
              ruleVersion: 1,
              rateBps: 1000,
              fixedFeeMinor: '0',
              applyToDelivery: false,
              baseAmountMinor: '150000',
              commissionMinor: '15000',
              vendorProceedsMinor: '135000',
              currency: 'KES' as const,
              roundingMode: 'HALF_UP' as const,
              calculatedAt: NOW,
            },
          },
        ],
      },
    ],
    issues: [
      {
        code: 'DELIVERY_POLICY_UNRESOLVED' as const,
        severity: 'WARNING' as const,
        domain: 'DELIVERY' as const,
        message: 'Delivery pricing is not yet configured.',
      },
    ],
    canRefresh: true,
    canCancel: true,
    reservesStock: false as const,
    createsOrder: false as const,
    pricingDisclaimer: CHECKOUT_QUOTE_DISCLAIMER,
    createdAt: NOW,
    expiresAt: EXPIRES,
    invalidatedAt: null,
    invalidationReason: null,
    cancelledAt: null,
  };
}

describe('Phase 6.3 checkout contracts', () => {
  it('validates a well-formed multi-vendor checkout quote', () => {
    const parsed = CheckoutQuoteResponseSchema.safeParse(buildValidQuote());
    expect(parsed.success).toBe(true);
  });

  it('rejects mismatched vendor group subtotal reconciliation', () => {
    const quote = buildValidQuote();
    quote.merchandiseSubtotalMinor = '360000';
    const parsed = CheckoutQuoteResponseSchema.safeParse(quote);
    expect(parsed.success).toBe(false);
  });

  it('rejects malformed monetary values', () => {
    const quote = buildValidQuote();
    quote.vendorGroups[0].items[0].unitPriceMinor = '1000.50';
    const parsed = CheckoutQuoteResponseSchema.safeParse(quote);
    expect(parsed.success).toBe(false);
  });

  it('rejects lineSubtotalMinor != unitPriceMinor * quantity', () => {
    const quote = buildValidQuote();
    quote.vendorGroups[0].items[0].lineSubtotalMinor = '199999';
    const parsed = CheckoutQuoteResponseSchema.safeParse(quote);
    expect(parsed.success).toBe(false);
  });

  it('validates request and list schemas', () => {
    expect(CreateCheckoutQuoteRequestSchema.safeParse({}).success).toBe(true);
    expect(CreateCheckoutQuoteRequestSchema.safeParse({ cartId: 'cart_1' }).success).toBe(true);
    expect(
      CreateCheckoutQuoteRequestSchema.safeParse({ merchandiseSubtotalMinor: '100' }).success,
    ).toBe(false);
    expect(RefreshCheckoutQuoteRequestSchema.safeParse({}).success).toBe(true);
    expect(CancelCheckoutQuoteRequestSchema.safeParse({ reason: 'Changed mind' }).success).toBe(
      true,
    );
    expect(ListCheckoutQuotesQuerySchema.safeParse({ page: 1, pageSize: 10 }).success).toBe(true);
    expect(
      CheckoutQuoteListResponseSchema.safeParse({
        data: [
          {
            id: 'quote_1',
            quoteNumber: 'QT-2026-000001',
            cartId: 'cart_1',
            status: 'READY',
            currency: 'KES',
            itemCount: 2,
            totalQuantity: 3,
            vendorGroupCount: 2,
            merchandiseSubtotalMinor: '350000',
            readyForOrderCreation: false,
            createdAt: NOW,
            expiresAt: EXPIRES,
          },
        ],
        page: 1,
        pageSize: 10,
        total: 1,
      }).success,
    ).toBe(true);
  });
});

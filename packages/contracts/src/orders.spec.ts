import {
  CheckoutGroupDetailSchema,
  ORDER_PAYMENT_UNPROCESSED_NOTICE,
} from './orders';

describe('Phase 6.4 Order Contracts', () => {
  const baseReservation = {
    id: 'res_1',
    reservationRef: 'RES-2026-ABC123',
    productOfferId: 'offer_1',
    quantity: 2,
    status: 'ACTIVE' as const,
    expiresAt: '2026-12-29T17:15:00.000Z',
    committedAt: null,
    releasedAt: null,
    expiredAt: null,
    consumedAt: null,
    releaseReason: null,
  };

  const baseCommission = {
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
    calculatedAt: '2026-12-29T17:00:00.000Z',
  };

  const validGroup = {
    id: 'cg_1',
    orderNumber: 'RV-2026-000123',
    sourceQuoteId: 'cq_1',
    status: 'AWAITING_PAYMENT' as const,
    currency: 'KES' as const,
    itemCount: 1,
    totalQuantity: 2,
    vendorOrderCount: 1,
    merchandiseSubtotalMinor: '200000',
    deliveryTotalMinor: null,
    taxTotalMinor: null,
    paymentFeeMinor: null,
    grandTotalMinor: null,
    paymentStatus: 'UNPAID' as const,
    paymentProcessed: false as const,
    paymentNotice: ORDER_PAYMENT_UNPROCESSED_NOTICE,
    canCancel: true,
    policySnapshot: {
      deliveryPolicyStatus: 'UNRESOLVED' as const,
      taxPolicyStatus: 'UNRESOLVED' as const,
      paymentMethodReady: false,
      reservationTtlSeconds: 900,
      reservationTtlOwnerApproved: false,
    },
    reservationExpiresAt: '2026-12-29T17:15:00.000Z',
    cancelledAt: null,
    cancellationReason: null,
    expiredAt: null,
    createdAt: '2026-12-29T17:00:00.000Z',
    updatedAt: '2026-12-29T17:00:00.000Z',
    vendorOrders: [
      {
        id: 'vo_1',
        vendorOrderNumber: 'RV-2026-000123-1',
        checkoutGroupId: 'cg_1',
        sellerProfileId: 'sp_1',
        shopId: 'shop_1',
        shopName: 'Nairobi Tech Hub',
        shopSlug: 'nairobi-tech-hub',
        shopCounty: 'Nairobi',
        shopTown: 'Nairobi',
        status: 'AWAITING_PAYMENT' as const,
        currency: 'KES' as const,
        itemCount: 1,
        totalQuantity: 2,
        merchandiseSubtotalMinor: '200000',
        deliveryFeeMinor: null,
        commissionTotalMinor: '20000',
        vendorProceedsTotalMinor: '180000',
        canCancel: true,
        reservationExpiresAt: '2026-12-29T17:15:00.000Z',
        cancelledAt: null,
        cancellationReason: null,
        expiredAt: null,
        createdAt: '2026-12-29T17:00:00.000Z',
        updatedAt: '2026-12-29T17:00:00.000Z',
        items: [
          {
            id: 'oi_1',
            sourceQuoteItemId: 'cqi_1',
            productId: 'prod_1',
            productOfferId: 'offer_1',
            shopId: 'shop_1',
            sellerProfileId: 'sp_1',
            categoryId: 'cat_1',
            productName: 'ThinkPad X1 Carbon',
            productSlug: 'thinkpad-x1-carbon',
            productModel: 'Gen 11',
            brandName: 'Lenovo',
            shopName: 'Nairobi Tech Hub',
            vendorSku: 'SKU-1',
            condition: 'NEW' as const,
            warrantyType: 'MANUFACTURER' as const,
            warrantyDurationMonths: 12,
            returnPolicyType: 'ACCEPTED' as const,
            returnWindowDays: 7,
            quantity: 2,
            unitPriceMinor: '100000',
            lineSubtotalMinor: '200000',
            currency: 'KES' as const,
            commissionSnapshot: baseCommission,
            reservation: baseReservation,
          },
        ],
      },
    ],
  };

  it('validates a consistent CheckoutGroupDetail payload', () => {
    const parsed = CheckoutGroupDetailSchema.safeParse(validGroup);
    expect(parsed.success).toBe(true);
  });

  it('rejects mismatched CheckoutGroup merchandiseSubtotalMinor', () => {
    const parsed = CheckoutGroupDetailSchema.safeParse({
      ...validGroup,
      merchandiseSubtotalMinor: '250000',
    });
    expect(parsed.success).toBe(false);
  });

  it('rejects mismatched OrderItem lineSubtotalMinor', () => {
    const invalid = structuredClone(validGroup);
    invalid.vendorOrders[0].items[0].lineSubtotalMinor = '150000';
    const parsed = CheckoutGroupDetailSchema.safeParse(invalid);
    expect(parsed.success).toBe(false);
  });

  it('rejects paymentStatus other than UNPAID or paymentProcessed true', () => {
    const parsed = CheckoutGroupDetailSchema.safeParse({
      ...validGroup,
      paymentStatus: 'PAID',
    });
    expect(parsed.success).toBe(false);
  });
});

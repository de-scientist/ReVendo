import {
  AcknowledgeCartItemPriceRequestSchema,
  AddCartItemRequestSchema,
  CartItemValidationStatusSchema,
  CartResponseSchema,
  CartValidationIssueCodeSchema,
  CartValidationResponseSchema,
  MAX_CART_ITEM_QUANTITY,
  UpdateCartItemRequestSchema,
} from './cart';

function makeValidCartPayload() {
  return {
    id: 'cart_1',
    status: 'ACTIVE' as const,
    currency: 'KES' as const,
    itemCount: 1,
    totalQuantity: 2,
    eligibleItemCount: 1,
    excludedItemCount: 0,
    actionRequiredItemCount: 0,
    merchandiseSubtotalMinor: '25000000',
    eligibleMerchandiseSubtotalMinor: '25000000',
    requiresAttention: false,
    requiresBuyerAction: false,
    isCartValid: true,
    validatedAt: '2026-12-29T12:00:00.000Z',
    pricingDisclaimer: 'Estimated merchandise subtotal.',
    expiresAt: '2027-03-29T12:00:00.000Z',
    createdAt: '2026-12-29T12:00:00.000Z',
    updatedAt: '2026-12-29T12:00:00.000Z',
    items: [
      {
        id: 'item_1',
        productOfferId: 'offer_1',
        quantity: 2,
        unitPriceMinor: '12500000',
        observedUnitPriceMinor: '12500000',
        currentUnitPriceMinor: '12500000',
        priceChanged: false,
        previousUnitPriceMinor: null,
        priceChangeDirection: null,
        requiresPriceAcknowledgement: false,
        priceObservedAt: '2026-12-29T12:00:00.000Z',
        priceAcknowledgedAt: null,
        lineSubtotalMinor: '25000000',
        currency: 'KES' as const,
        availabilityStatus: 'AVAILABLE' as const,
        validationStatus: 'VALID' as const,
        issueCodes: [],
        issues: [],
        isAvailable: true,
        isEligibleForCheckout: true,
        actionRequired: 'NONE' as const,
        unavailableReason: null,
        availableStock: 5,
        condition: 'REFURBISHED' as const,
        vendorSku: 'TP-X1-001',
        warrantyType: 'SELLER' as const,
        warrantyDurationMonths: 6,
        warrantyDescription: null,
        returnPolicyType: 'ACCEPTED' as const,
        returnWindowDays: 7,
        returnPolicyDescription: null,
        product: {
          id: 'prod_1',
          name: 'ThinkPad X1 Carbon Gen 9',
          slug: 'thinkpad-x1-carbon-gen-9',
          model: 'X1-G9',
          brand: {
            id: 'brand_1',
            name: 'Lenovo',
            slug: 'lenovo',
          },
        },
        shop: {
          id: 'shop_1',
          name: 'Nairobi Tech Hub',
          slug: 'nairobi-tech-hub',
          county: 'Nairobi',
          town: 'Westlands',
        },
        image: null,
        createdAt: '2026-12-29T12:00:00.000Z',
        updatedAt: '2026-12-29T12:00:00.000Z',
      },
    ],
  };
}

describe('Cart contracts', () => {
  it('validates valid AddCartItemRequest', () => {
    const parsed = AddCartItemRequestSchema.parse({
      productOfferId: 'offer_123',
      quantity: 2,
    });
    expect(parsed).toEqual({ productOfferId: 'offer_123', quantity: 2 });
  });

  it('defaults quantity to 1 when omitted on AddCartItemRequest', () => {
    const parsed = AddCartItemRequestSchema.parse({
      productOfferId: 'offer_123',
    });
    expect(parsed.quantity).toBe(1);
  });

  it('rejects non-integer, zero, negative, and over-limit quantities', () => {
    expect(AddCartItemRequestSchema.safeParse({ productOfferId: 'o1', quantity: 0 }).success).toBe(
      false,
    );
    expect(AddCartItemRequestSchema.safeParse({ productOfferId: 'o1', quantity: -1 }).success).toBe(
      false,
    );
    expect(
      AddCartItemRequestSchema.safeParse({ productOfferId: 'o1', quantity: 1.5 }).success,
    ).toBe(false);
    expect(
      AddCartItemRequestSchema.safeParse({
        productOfferId: 'o1',
        quantity: MAX_CART_ITEM_QUANTITY + 1,
      }).success,
    ).toBe(false);
  });

  it('rejects unknown fields on strict cart request schemas', () => {
    expect(
      AddCartItemRequestSchema.safeParse({
        productOfferId: 'o1',
        quantity: 1,
        userId: 'evil_user',
      }).success,
    ).toBe(false);

    expect(
      UpdateCartItemRequestSchema.safeParse({
        quantity: 2,
        unitPriceMinor: '100',
      }).success,
    ).toBe(false);

    expect(
      AcknowledgeCartItemPriceRequestSchema.safeParse({
        unitPriceMinor: '100',
      }).success,
    ).toBe(false);
  });

  it('validates AcknowledgeCartItemPriceRequest with optional expectedUnitPriceMinor', () => {
    expect(AcknowledgeCartItemPriceRequestSchema.parse({})).toEqual({});
    expect(
      AcknowledgeCartItemPriceRequestSchema.parse({ expectedUnitPriceMinor: '15000000' }),
    ).toEqual({ expectedUnitPriceMinor: '15000000' });
    expect(
      AcknowledgeCartItemPriceRequestSchema.safeParse({ expectedUnitPriceMinor: '150.00' }).success,
    ).toBe(false);
  });

  it('validates CartResponse and CartValidationResponse with decimal string BigInt minor units', () => {
    const payload = makeValidCartPayload();
    const parsed = CartResponseSchema.parse(payload);
    const parsedValidation = CartValidationResponseSchema.parse(payload);
    expect(parsed.merchandiseSubtotalMinor).toBe('25000000');
    expect(parsedValidation.eligibleMerchandiseSubtotalMinor).toBe('25000000');
  });

  it('rejects invalid monetary strings, unknown statuses, unrecognized issue codes, and missing required fields', () => {
    const invalidMoney = makeValidCartPayload();
    invalidMoney.eligibleMerchandiseSubtotalMinor = '12500.50';
    expect(CartValidationResponseSchema.safeParse(invalidMoney).success).toBe(false);

    const invalidStatus = makeValidCartPayload();
    (invalidStatus.items[0] as { validationStatus: string }).validationStatus = 'UNKNOWN_STATUS';
    expect(CartValidationResponseSchema.safeParse(invalidStatus).success).toBe(false);

    const invalidIssueCode = makeValidCartPayload();
    (invalidIssueCode.items[0] as { issueCodes: string[] }).issueCodes = ['BAD_ISSUE_CODE'];
    expect(CartValidationResponseSchema.safeParse(invalidIssueCode).success).toBe(false);

    const missingField = makeValidCartPayload();
    delete (missingField as { validatedAt?: string }).validatedAt;
    expect(CartValidationResponseSchema.safeParse(missingField).success).toBe(false);

    expect(CartItemValidationStatusSchema.safeParse('PRICE_CHANGED').success).toBe(true);
    expect(CartValidationIssueCodeSchema.safeParse('PRICE_INCREASED').success).toBe(true);
  });
});

import {
  AddCartItemRequestSchema,
  CartResponseSchema,
  MAX_CART_ITEM_QUANTITY,
  UpdateCartItemRequestSchema,
} from './cart';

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
  });

  it('validates CartResponse with decimal string BigInt minor units', () => {
    const parsed = CartResponseSchema.parse({
      id: 'cart_1',
      status: 'ACTIVE',
      currency: 'KES',
      itemCount: 1,
      totalQuantity: 2,
      merchandiseSubtotalMinor: '25000000',
      requiresAttention: false,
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
          lineSubtotalMinor: '25000000',
          currency: 'KES',
          availabilityStatus: 'AVAILABLE',
          isAvailable: true,
          unavailableReason: null,
          availableStock: 5,
          condition: 'REFURBISHED',
          vendorSku: 'TP-X1-001',
          warrantyType: 'SELLER',
          warrantyDurationMonths: 6,
          warrantyDescription: null,
          returnPolicyType: 'ACCEPTED',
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
    });
    expect(parsed.merchandiseSubtotalMinor).toBe('25000000');
  });
});

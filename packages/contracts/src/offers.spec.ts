import {
  AdminListOffersQuerySchema,
  AdminOfferModerationReasonSchema,
  CreateOfferRequestSchema,
  PublicListProductOffersQuerySchema,
  PublicOfferItemSchema,
  PublicShopProductsResponseSchema,
  UpdateOfferRequestSchema,
  VendorListOffersQuerySchema,
  VendorSkuSchema,
  normalizeVendorSku,
} from './index';

describe('Phase 3.4 offer contracts', () => {
  const validOfferInput = {
    productId: 'prod_thinkpad_t14',
    vendorSku: '  len-t14-g5 001 ',
    priceMinor: '14500000',
    currency: 'KES' as const,
    stockQuantity: 12,
    condition: 'NEW' as const,
    offerTitle: 'Brand new sealed ThinkPad T14 Gen 5',
    offerDescription: 'Includes Kenyan 3-pin power adapter and sealed box.',
    warrantyType: 'MANUFACTURER' as const,
    warrantyDurationMonths: 12,
    warrantyDescription: 'Lenovo onsite warranty in Kenya',
    returnPolicyType: 'ACCEPTED' as const,
    returnWindowDays: 14,
    returnPolicyDescription: 'Unopened or defective within 14 days',
  };

  it('normalizes vendor SKU and validates valid offer creation payloads', () => {
    expect(normalizeVendorSku('  len-t14-g5 001 ')).toBe('LEN-T14-G5-001');
    const parsed = CreateOfferRequestSchema.parse(validOfferInput);
    expect(parsed.vendorSku).toBe('LEN-T14-G5-001');
    expect(parsed.currency).toBe('KES');
    expect(parsed.priceMinor).toBe('14500000');
    expect(parsed.stockQuantity).toBe(12);
  });

  it('rejects invalid SKUs, negative/zero/fractional prices, and negative/fractional stock', () => {
    expect(VendorSkuSchema.safeParse('A').success).toBe(false);
    expect(VendorSkuSchema.safeParse('-BAD-SKU-').success).toBe(false);
    expect(VendorSkuSchema.safeParse('SKU$123').success).toBe(false);

    expect(
      CreateOfferRequestSchema.safeParse({ ...validOfferInput, priceMinor: '0' }).success,
    ).toBe(false);
    expect(
      CreateOfferRequestSchema.safeParse({ ...validOfferInput, priceMinor: '-500' }).success,
    ).toBe(false);
    expect(
      CreateOfferRequestSchema.safeParse({ ...validOfferInput, priceMinor: '1250.50' }).success,
    ).toBe(false);
    expect(
      CreateOfferRequestSchema.safeParse({ ...validOfferInput, currency: 'USD' }).success,
    ).toBe(false);
    expect(
      CreateOfferRequestSchema.safeParse({ ...validOfferInput, stockQuantity: -1 }).success,
    ).toBe(false);
    expect(
      CreateOfferRequestSchema.safeParse({ ...validOfferInput, stockQuantity: 2.5 }).success,
    ).toBe(false);
  });

  it('rejects unauthorized ownership and protected lifecycle fields via strict schemas', () => {
    expect(
      CreateOfferRequestSchema.safeParse({
        ...validOfferInput,
        sellerProfileId: 'seller_other',
      }).success,
    ).toBe(false);
    expect(
      CreateOfferRequestSchema.safeParse({
        ...validOfferInput,
        shopId: 'shop_other',
      }).success,
    ).toBe(false);
    expect(
      CreateOfferRequestSchema.safeParse({
        ...validOfferInput,
        status: 'ACTIVE',
      }).success,
    ).toBe(false);
    expect(
      UpdateOfferRequestSchema.safeParse({
        priceMinor: '15000000',
        status: 'ACTIVE',
      }).success,
    ).toBe(false);
    expect(
      UpdateOfferRequestSchema.safeParse({
        priceMinor: '15000000',
        rejectionReason: 'Cleared by vendor',
      }).success,
    ).toBe(false);
    expect(UpdateOfferRequestSchema.safeParse({}).success).toBe(false);
  });

  it('validates warranty and return policy combinations', () => {
    expect(
      CreateOfferRequestSchema.safeParse({
        ...validOfferInput,
        warrantyType: 'NONE',
        warrantyDurationMonths: 6,
      }).success,
    ).toBe(false);

    expect(
      CreateOfferRequestSchema.safeParse({
        ...validOfferInput,
        warrantyType: 'MANUFACTURER',
        warrantyDurationMonths: null,
      }).success,
    ).toBe(false);

    expect(
      CreateOfferRequestSchema.safeParse({
        ...validOfferInput,
        warrantyType: 'OTHER',
        warrantyDurationMonths: null,
        warrantyDescription: null,
      }).success,
    ).toBe(false);

    expect(
      CreateOfferRequestSchema.safeParse({
        ...validOfferInput,
        returnPolicyType: 'NOT_ACCEPTED',
        returnWindowDays: 7,
      }).success,
    ).toBe(false);

    expect(
      CreateOfferRequestSchema.safeParse({
        ...validOfferInput,
        returnPolicyType: 'CONDITIONAL',
        returnWindowDays: 7,
        returnPolicyDescription: null,
      }).success,
    ).toBe(false);
  });

  it('validates query, moderation, and public response schemas', () => {
    expect(
      VendorListOffersQuerySchema.parse({ status: 'ACTIVE', sort: 'price_asc' }),
    ).toMatchObject({ page: 1, pageSize: 20, status: 'ACTIVE', sort: 'price_asc' });

    expect(
      AdminListOffersQuerySchema.parse({ search: 'LEN-T14', sort: 'newest' }),
    ).toMatchObject({ page: 1, pageSize: 20, search: 'LEN-T14', sort: 'newest' });

    expect(
      PublicListProductOffersQuerySchema.parse({ condition: 'REFURBISHED' }),
    ).toMatchObject({ page: 1, pageSize: 20, condition: 'REFURBISHED', sort: 'price_asc' });

    expect(AdminOfferModerationReasonSchema.safeParse({ reason: 'bad' }).success).toBe(false);
    expect(
      AdminOfferModerationReasonSchema.safeParse({ reason: 'Inaccurate condition claim' }).success,
    ).toBe(true);

    expect(
      PublicOfferItemSchema.safeParse({
        id: 'offer_1',
        vendorSku: 'LEN-T14-G5-001',
        priceMinor: '14500000',
        currency: 'KES',
        stockQuantity: 3,
        inStock: true,
        condition: 'NEW',
        offerTitle: null,
        offerDescription: null,
        warrantyType: 'NONE',
        warrantyDurationMonths: null,
        warrantyDescription: null,
        returnPolicyType: 'NOT_ACCEPTED',
        returnWindowDays: null,
        returnPolicyDescription: null,
        publishedAt: '2026-12-28T10:00:00.000Z',
        shop: {
          id: 'shop_1',
          name: 'Nairobi Tech Hub',
          slug: 'nairobi-tech-hub',
          county: 'Nairobi',
          town: 'Westlands',
        },
      }).success,
    ).toBe(true);

    expect(
      PublicShopProductsResponseSchema.safeParse({
        data: [],
        page: 1,
        pageSize: 20,
        total: 0,
      }).success,
    ).toBe(true);
  });
});

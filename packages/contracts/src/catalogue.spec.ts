import {
  CreateCategoryAttributeDefinitionRequestSchema,
  CreateCategoryRequestSchema,
  CreateProductRequestSchema,
  GtinSchema,
  ProductResponseSchema,
  PublicListProductsQuerySchema,
  PublicProductDetailSchema,
  PublicProductListResponseSchema,
  PublicShopProductsQuerySchema,
  UpdateCategoryRequestSchema,
  UpdateProductRequestSchema,
  isForbiddenSpecificationKey,
  normalizeCatalogueSlug,
  normalizeManufacturerPartNumber,
  normalizeProductModel,
  normalizePublicSearchQuery,
} from './index';

describe('Phase 3.3 Catalogue Contracts', () => {
  it('validates category creation and rejects unexpected fields', () => {
    const valid = CreateCategoryRequestSchema.safeParse({
      name: 'Laptops',
      slug: 'laptops',
      sortOrder: 10,
    });
    expect(valid.success).toBe(true);

    const extra = CreateCategoryRequestSchema.safeParse({
      name: 'Laptops',
      id: 'forced-id',
    });
    expect(extra.success).toBe(false);
  });

  it('requires at least one field on category and product updates', () => {
    expect(UpdateCategoryRequestSchema.safeParse({}).success).toBe(false);
    expect(UpdateProductRequestSchema.safeParse({}).success).toBe(false);
  });

  it('rejects commercial/vendor keys in canonical attribute definitions', () => {
    expect(isForbiddenSpecificationKey('price')).toBe(true);
    expect(isForbiddenSpecificationKey('stock')).toBe(true);
    expect(isForbiddenSpecificationKey('condition')).toBe(true);
    expect(isForbiddenSpecificationKey('warranty')).toBe(true);

    const res = CreateCategoryAttributeDefinitionRequestSchema.safeParse({
      key: 'price',
      label: 'Price',
      dataType: 'NUMBER',
    });
    expect(res.success).toBe(false);
  });

  it('requires allowedValues for ENUM attributes and rejects them for non-ENUM', () => {
    const missingEnum = CreateCategoryAttributeDefinitionRequestSchema.safeParse({
      key: 'panel_type',
      label: 'Panel Type',
      dataType: 'ENUM',
    });
    expect(missingEnum.success).toBe(false);

    const validEnum = CreateCategoryAttributeDefinitionRequestSchema.safeParse({
      key: 'panel_type',
      label: 'Panel Type',
      dataType: 'ENUM',
      allowedValues: ['IPS', 'VA', 'OLED'],
    });
    expect(validEnum.success).toBe(true);

    const invalidNonEnum = CreateCategoryAttributeDefinitionRequestSchema.safeParse({
      key: 'ram_gb',
      label: 'RAM',
      dataType: 'NUMBER',
      allowedValues: ['16'],
    });
    expect(invalidNonEnum.success).toBe(false);
  });

  it('validates GTIN formats (8, 12, 13, 14 digits) and rejects invalid ones', () => {
    expect(GtinSchema.safeParse('12345678').success).toBe(true);
    expect(GtinSchema.safeParse('0195949112683').success).toBe(true);
    expect(GtinSchema.safeParse('12345').success).toBe(false);
    expect(GtinSchema.safeParse('ABC1234567890').success).toBe(false);
  });

  it('rejects vendor commercial fields on canonical Product creation', () => {
    const res = CreateProductRequestSchema.safeParse({
      name: 'Lenovo ThinkPad T14 Gen 5',
      description: 'Enterprise 14-inch business laptop with Intel Core Ultra.',
      brandId: 'brand_1',
      model: 'ThinkPad T14 Gen 5',
      categoryId: 'cat_laptops',
      priceMinor: '15000000',
      stock: 5,
    });
    expect(res.success).toBe(false);
  });

  it('normalizes slugs, models, and MPNs consistently', () => {
    expect(normalizeCatalogueSlug('All-in-One Computers!')).toBe('all-in-one-computers');
    expect(normalizeProductModel('  ThinkPad   T14 Gen 5 ')).toBe('thinkpad t14 gen 5');
    expect(normalizeManufacturerPartNumber(' 21ml 0012 us ')).toBe('21ML0012US');
  });

  it('validates ProductResponseSchema without commercial fields', () => {
    const parsed = ProductResponseSchema.safeParse({
      id: 'prod_1',
      name: 'Lenovo ThinkPad T14 Gen 5',
      slug: 'lenovo-thinkpad-t14-gen-5',
      description: 'Enterprise 14-inch business laptop.',
      brandId: 'brand_1',
      brand: { id: 'brand_1', name: 'Lenovo', slug: 'lenovo', status: 'ACTIVE' },
      model: 'ThinkPad T14 Gen 5',
      manufacturerPartNumber: '21ML0012US',
      gtin: '0197532888123',
      categoryId: 'cat_1',
      category: { id: 'cat_1', name: 'Laptops', slug: 'laptops', status: 'ACTIVE' },
      status: 'DRAFT',
      publishedAt: null,
      archivedAt: null,
      specifications: [],
      createdAt: '2026-12-28T10:00:00.000Z',
      updatedAt: '2026-12-28T10:00:00.000Z',
    });
    expect(parsed.success).toBe(true);
  });

  it('validates public product discovery query parameters and rejects invalid ranges', () => {
    expect(normalizePublicSearchQuery('   thinkpad   t14  ')).toBe('thinkpad t14');
    expect(normalizePublicSearchQuery('    ')).toBeUndefined();

    const valid = PublicListProductsQuerySchema.safeParse({
      search: '  ThinkPad  ',
      categorySlug: 'laptops',
      minPriceMinor: '10000',
      maxPriceMinor: '500000',
      condition: 'REFURBISHED',
      sort: 'price_asc',
      page: 1,
      pageSize: 20,
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.search).toBe('ThinkPad');
    }

    const emptySearch = PublicListProductsQuerySchema.safeParse({ search: '   ' });
    expect(emptySearch.success).toBe(true);
    if (emptySearch.success) {
      expect(emptySearch.data.search).toBeUndefined();
    }

    const invertedRange = PublicListProductsQuerySchema.safeParse({
      minPriceMinor: '500000',
      maxPriceMinor: '10000',
    });
    expect(invertedRange.success).toBe(false);

    const negativePrice = PublicListProductsQuerySchema.safeParse({
      minPriceMinor: '-100',
    });
    expect(negativePrice.success).toBe(false);

    const oversizedPage = PublicListProductsQuerySchema.safeParse({
      pageSize: 500,
    });
    expect(oversizedPage.success).toBe(false);

    const invalidSort = PublicListProductsQuerySchema.safeParse({
      sort: 'random_sort',
    });
    expect(invalidSort.success).toBe(false);
  });

  it('validates PublicProductListResponseSchema and PublicProductDetailSchema', () => {
    const listRes = PublicProductListResponseSchema.safeParse({
      data: [
        {
          id: 'prod_1',
          name: 'Lenovo ThinkPad T14 Gen 5',
          slug: 'lenovo-thinkpad-t14-gen-5',
          model: 'ThinkPad T14 Gen 5',
          manufacturerPartNumber: '21ML0012US',
          brand: { id: 'brand_1', name: 'Lenovo', slug: 'lenovo' },
          category: { id: 'cat_1', name: 'Laptops', slug: 'laptops' },
          primaryMedia: null,
          offerSummary: {
            offerCount: 2,
            lowestPriceMinor: '12500000',
            highestPriceMinor: '14000000',
            currency: 'KES',
            inStock: true,
          },
          publishedAt: '2026-12-28T10:00:00.000Z',
        },
      ],
      page: 1,
      pageSize: 20,
      total: 1,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    });
    expect(listRes.success).toBe(true);

    const detailRes = PublicProductDetailSchema.safeParse({
      id: 'prod_1',
      name: 'Lenovo ThinkPad T14 Gen 5',
      slug: 'lenovo-thinkpad-t14-gen-5',
      description: 'Enterprise 14-inch business laptop.',
      model: 'ThinkPad T14 Gen 5',
      manufacturerPartNumber: '21ML0012US',
      gtin: '0197532888123',
      brand: { id: 'brand_1', name: 'Lenovo', slug: 'lenovo' },
      category: { id: 'cat_1', name: 'Laptops', slug: 'laptops' },
      categoryPath: [
        { id: 'cat_root', name: 'Computers', slug: 'computers' },
        { id: 'cat_1', name: 'Laptops', slug: 'laptops' },
      ],
      specifications: [
        { key: 'ram_gb', label: 'RAM', dataType: 'NUMBER', unit: 'GB', value: 16 },
      ],
      media: [],
      offerSummary: {
        offerCount: 2,
        lowestPriceMinor: '12500000',
        highestPriceMinor: '14000000',
        currency: 'KES',
        inStock: true,
      },
      publishedAt: '2026-12-28T10:00:00.000Z',
    });
    expect(detailRes.success).toBe(true);

    const shopQuery = PublicShopProductsQuerySchema.safeParse({
      search: 'ThinkPad',
      condition: 'NEW',
      minPriceMinor: '1000',
      maxPriceMinor: '50000',
      sort: 'price_asc',
    });
    expect(shopQuery.success).toBe(true);
  });
});

import { z } from 'zod';
import {
  CurrencySchema,
  MediaReferenceIdSchema,
  MinorUnitsSchema,
  PaginationInputSchema,
  paginatedResponse,
} from './primitives';
import { EntityMediaItemSchema, PublicMediaItemSchema } from './media';

// ---------------------------------------------------------------- catalogue enums
export const CategoryStatusSchema = z.enum(['DRAFT', 'ACTIVE', 'ARCHIVED']);
export type CategoryStatus = z.infer<typeof CategoryStatusSchema>;

export const BrandStatusSchema = z.enum(['ACTIVE', 'INACTIVE']);
export type BrandStatus = z.infer<typeof BrandStatusSchema>;

export const ProductStatusSchema = z.enum(['DRAFT', 'ACTIVE', 'ARCHIVED']);
export type ProductStatus = z.infer<typeof ProductStatusSchema>;

export const AttributeDataTypeSchema = z.enum(['STRING', 'NUMBER', 'BOOLEAN', 'ENUM']);
export type AttributeDataType = z.infer<typeof AttributeDataTypeSchema>;

// ---------------------------------------------------------------- normalization helpers
export function normalizeCatalogueSlug(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function normalizeBrandName(input: string): string {
  return input.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function normalizeProductModel(input: string): string {
  return input.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function normalizeManufacturerPartNumber(input: string): string {
  return input.trim().toUpperCase().replace(/\s+/g, '');
}

/**
 * Commercial / vendor-specific attribute keys that are strictly prohibited
 * on canonical product specifications (belong to ProductOffer in Phase 3.4).
 */
export const FORBIDDEN_SPECIFICATION_KEYS = [
  'price',
  'price_minor',
  'cost',
  'currency',
  'stock',
  'quantity',
  'inventory',
  'condition',
  'warranty',
  'return_policy',
  'returns',
  'vendor',
  'seller',
  'shop',
  'shipping',
  'delivery',
  'fulfilment',
  'fulfillment',
] as const;

const FORBIDDEN_SPEC_KEY_SET = new Set<string>(FORBIDDEN_SPECIFICATION_KEYS);

export function isForbiddenSpecificationKey(key: string): boolean {
  return FORBIDDEN_SPEC_KEY_SET.has(key.trim().toLowerCase());
}

// ---------------------------------------------------------------- shared field schemas
export const CatalogueSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, 'Slug must be at least 2 characters')
  .max(140, 'Slug must be at most 140 characters')
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    'Slug may only contain lowercase letters, numbers, and single hyphens',
  );

export const ProductSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, 'Product slug must be at least 2 characters')
  .max(220, 'Product slug must be at most 220 characters')
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    'Product slug may only contain lowercase letters, numbers, and single hyphens',
  );

export const CategoryNameSchema = z
  .string()
  .trim()
  .min(2, 'Category name must be at least 2 characters')
  .max(120, 'Category name must be at most 120 characters');

export const CategoryDescriptionSchema = z
  .string()
  .trim()
  .min(3, 'Category description must be at least 3 characters')
  .max(1000, 'Category description must be at most 1000 characters');

export const AttributeKeySchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, 'Attribute key must be at least 2 characters')
  .max(80, 'Attribute key must be at most 80 characters')
  .regex(
    /^[a-z][a-z0-9_]*$/,
    'Attribute key must start with a letter and contain only lowercase letters, numbers, and underscores',
  )
  .refine(
    (key) => !isForbiddenSpecificationKey(key),
    'Commercial or vendor-specific keys are not allowed in canonical product specifications',
  );

export const GtinSchema = z
  .string()
  .trim()
  .regex(
    /^(?:\d{8}|\d{12}|\d{13}|\d{14})$/,
    'GTIN must be an 8, 12, 13, or 14 digit global trade item number',
  );

export const MpnSchema = z
  .string()
  .trim()
  .min(2, 'Manufacturer part number must be at least 2 characters')
  .max(100, 'Manufacturer part number must be at most 100 characters')
  .regex(
    /^[a-zA-Z0-9][a-zA-Z0-9._/-]*$/,
    'Manufacturer part number contains invalid characters',
  );

// ---------------------------------------------------------------- categories
export const CreateCategoryRequestSchema = z
  .object({
    name: CategoryNameSchema,
    slug: CatalogueSlugSchema.optional(),
    description: CategoryDescriptionSchema.nullable().optional(),
    parentId: z.string().trim().min(1).max(30).nullable().optional(),
    sortOrder: z.number().int().min(0).max(100_000).optional(),
    status: z.enum(['DRAFT', 'ACTIVE']).optional(),
  })
  .strict();
export type CreateCategoryRequest = z.infer<typeof CreateCategoryRequestSchema>;

export const UpdateCategoryRequestSchema = z
  .object({
    name: CategoryNameSchema.optional(),
    slug: CatalogueSlugSchema.optional(),
    description: CategoryDescriptionSchema.nullable().optional(),
    parentId: z.string().trim().min(1).max(30).nullable().optional(),
    sortOrder: z.number().int().min(0).max(100_000).optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update the category',
  });
export type UpdateCategoryRequest = z.infer<typeof UpdateCategoryRequestSchema>;

export const CategorySortSchema = z
  .enum(['sortOrder_asc', 'name_asc', 'name_desc', 'newest'])
  .default('sortOrder_asc');
export type CategorySort = z.infer<typeof CategorySortSchema>;

export const AdminListCategoriesQuerySchema = PaginationInputSchema.extend({
  parentId: z.string().trim().min(1).max(30).optional(),
  rootOnly: z.coerce.boolean().optional(),
  status: CategoryStatusSchema.optional(),
  search: z.string().trim().min(1).max(100).optional(),
  sort: CategorySortSchema,
}).strict();
export type AdminListCategoriesQuery = z.infer<typeof AdminListCategoriesQuerySchema>;

export const CreateCategoryAttributeDefinitionRequestSchema = z
  .object({
    key: AttributeKeySchema,
    label: z.string().trim().min(2).max(120),
    dataType: AttributeDataTypeSchema,
    unit: z.string().trim().min(1).max(40).nullable().optional(),
    isRequired: z.boolean().optional(),
    allowedValues: z.array(z.string().trim().min(1).max(120)).min(1).max(100).nullable().optional(),
    sortOrder: z.number().int().min(0).max(100_000).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.dataType === 'ENUM' && (!data.allowedValues || data.allowedValues.length === 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'ENUM attribute definitions must specify at least one allowed value',
        path: ['allowedValues'],
      });
    }
    if (data.dataType !== 'ENUM' && data.allowedValues && data.allowedValues.length > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'allowedValues is only supported for ENUM attribute definitions',
        path: ['allowedValues'],
      });
    }
  });
export type CreateCategoryAttributeDefinitionRequest = z.infer<
  typeof CreateCategoryAttributeDefinitionRequestSchema
>;

export const CategoryAttributeDefinitionResponseSchema = z.object({
  id: z.string().min(1),
  categoryId: z.string().min(1),
  key: z.string().min(1),
  label: z.string().min(1),
  dataType: AttributeDataTypeSchema,
  unit: z.string().nullable(),
  isRequired: z.boolean(),
  allowedValues: z.array(z.string()).nullable(),
  sortOrder: z.number().int(),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
});
export type CategoryAttributeDefinitionResponse = z.infer<
  typeof CategoryAttributeDefinitionResponseSchema
>;

export const CategorySummarySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  slug: z.string().min(1),
  description: z.string().nullable(),
  parentId: z.string().nullable(),
  status: CategoryStatusSchema,
  sortOrder: z.number().int(),
  archivedAt: z.string().datetime({ offset: true }).nullable(),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
});
export type CategorySummary = z.infer<typeof CategorySummarySchema>;

export const CategoryDetailSchema = CategorySummarySchema.extend({
  childrenCount: z.number().int().min(0),
  productsCount: z.number().int().min(0),
  attributeDefinitions: z.array(CategoryAttributeDefinitionResponseSchema),
});
export type CategoryDetail = z.infer<typeof CategoryDetailSchema>;

export interface CategoryTreeNode {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  parentId: string | null;
  status: CategoryStatus;
  sortOrder: number;
  productCount?: number;
  children: CategoryTreeNode[];
}

export const CategoryTreeNodeSchema: z.ZodType<CategoryTreeNode> = z.lazy(() =>
  z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    slug: z.string().min(1),
    description: z.string().nullable(),
    parentId: z.string().nullable(),
    status: CategoryStatusSchema,
    sortOrder: z.number().int(),
    productCount: z.number().int().min(0).optional(),
    children: z.array(CategoryTreeNodeSchema),
  }),
);

export const AdminCategoryListResponseSchema = paginatedResponse(CategorySummarySchema);
export type AdminCategoryListResponse = z.infer<typeof AdminCategoryListResponseSchema>;

export const CategoryTreeResponseSchema = z.object({
  categories: z.array(CategoryTreeNodeSchema),
});
export type CategoryTreeResponse = z.infer<typeof CategoryTreeResponseSchema>;

// ---------------------------------------------------------------- brands
export const CreateBrandRequestSchema = z
  .object({
    name: z.string().trim().min(2, 'Brand name must be at least 2 characters').max(100),
    slug: CatalogueSlugSchema.max(120).optional(),
    description: z.string().trim().min(3).max(1000).nullable().optional(),
    logoMediaId: MediaReferenceIdSchema.nullable().optional(),
  })
  .strict();
export type CreateBrandRequest = z.infer<typeof CreateBrandRequestSchema>;

export const UpdateBrandRequestSchema = z
  .object({
    name: z.string().trim().min(2).max(100).optional(),
    slug: CatalogueSlugSchema.max(120).optional(),
    description: z.string().trim().min(3).max(1000).nullable().optional(),
    logoMediaId: MediaReferenceIdSchema.nullable().optional(),
    status: BrandStatusSchema.optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update the brand',
  });
export type UpdateBrandRequest = z.infer<typeof UpdateBrandRequestSchema>;

export const AdminListBrandsQuerySchema = PaginationInputSchema.extend({
  status: BrandStatusSchema.optional(),
  search: z.string().trim().min(1).max(100).optional(),
}).strict();
export type AdminListBrandsQuery = z.infer<typeof AdminListBrandsQuerySchema>;

export const BrandResponseSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  slug: z.string().min(1),
  description: z.string().nullable(),
  logoMediaId: z.string().nullable(),
  status: BrandStatusSchema,
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
});
export type BrandResponse = z.infer<typeof BrandResponseSchema>;

export const AdminBrandListResponseSchema = paginatedResponse(BrandResponseSchema);
export type AdminBrandListResponse = z.infer<typeof AdminBrandListResponseSchema>;

// ---------------------------------------------------------------- canonical products
export const ProductSpecificationInputSchema = z
  .object({
    key: AttributeKeySchema,
    value: z.union([z.string().trim().min(1).max(500), z.number().finite(), z.boolean()]),
  })
  .strict();
export type ProductSpecificationInput = z.infer<typeof ProductSpecificationInputSchema>;

export const ProductSpecificationResponseSchema = z.object({
  attributeDefinitionId: z.string().min(1),
  key: z.string().min(1),
  label: z.string().min(1),
  dataType: AttributeDataTypeSchema,
  unit: z.string().nullable(),
  value: z.union([z.string(), z.number(), z.boolean()]),
});
export type ProductSpecificationResponse = z.infer<typeof ProductSpecificationResponseSchema>;

export const CreateProductRequestSchema = z
  .object({
    name: z.string().trim().min(2, 'Product name must be at least 2 characters').max(200),
    slug: ProductSlugSchema.optional(),
    description: z
      .string()
      .trim()
      .min(10, 'Product description must be at least 10 characters')
      .max(10_000),
    brandId: z.string().trim().min(1).max(30),
    model: z.string().trim().min(1, 'Product model is required').max(140),
    manufacturerPartNumber: MpnSchema.nullable().optional(),
    gtin: GtinSchema.nullable().optional(),
    categoryId: z.string().trim().min(1).max(30),
    specifications: z.array(ProductSpecificationInputSchema).max(100).optional(),
  })
  .strict();
export type CreateProductRequest = z.infer<typeof CreateProductRequestSchema>;

export const UpdateProductRequestSchema = z
  .object({
    name: z.string().trim().min(2).max(200).optional(),
    slug: ProductSlugSchema.optional(),
    description: z.string().trim().min(10).max(10_000).optional(),
    brandId: z.string().trim().min(1).max(30).optional(),
    model: z.string().trim().min(1).max(140).optional(),
    manufacturerPartNumber: MpnSchema.nullable().optional(),
    gtin: GtinSchema.nullable().optional(),
    categoryId: z.string().trim().min(1).max(30).optional(),
    specifications: z.array(ProductSpecificationInputSchema).max(100).optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update the product',
  });
export type UpdateProductRequest = z.infer<typeof UpdateProductRequestSchema>;

export const ProductSortSchema = z
  .enum(['newest', 'name_asc', 'name_desc'])
  .default('newest');
export type ProductSort = z.infer<typeof ProductSortSchema>;

export const AdminListProductsQuerySchema = PaginationInputSchema.extend({
  categoryId: z.string().trim().min(1).max(30).optional(),
  brandId: z.string().trim().min(1).max(30).optional(),
  status: ProductStatusSchema.optional(),
  search: z.string().trim().min(1).max(100).optional(),
  sort: ProductSortSchema,
}).strict();
export type AdminListProductsQuery = z.infer<typeof AdminListProductsQuerySchema>;

export const ProductCategorySummarySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  slug: z.string().min(1),
  status: CategoryStatusSchema,
});

export const ProductBrandSummarySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  slug: z.string().min(1),
  status: BrandStatusSchema,
});

export const ProductResponseSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  slug: z.string().min(1),
  description: z.string().min(1),
  brandId: z.string().min(1),
  brand: ProductBrandSummarySchema,
  model: z.string().min(1),
  manufacturerPartNumber: z.string().nullable(),
  gtin: z.string().nullable(),
  categoryId: z.string().min(1),
  category: ProductCategorySummarySchema,
  status: ProductStatusSchema,
  publishedAt: z.string().datetime({ offset: true }).nullable(),
  archivedAt: z.string().datetime({ offset: true }).nullable(),
  specifications: z.array(ProductSpecificationResponseSchema),
  media: z.array(EntityMediaItemSchema).optional(),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
});
export type ProductResponse = z.infer<typeof ProductResponseSchema>;

export const AdminProductListResponseSchema = paginatedResponse(ProductResponseSchema);
export type AdminProductListResponse = z.infer<typeof AdminProductListResponseSchema>;

// ---------------------------------------------------------------- public discovery (Phase 3.6)
export function normalizePublicSearchQuery(input: string): string | undefined {
  const collapsed = input.trim().replace(/\s+/g, ' ');
  return collapsed.length > 0 ? collapsed : undefined;
}

const PublicSearchQueryFieldSchema = z.preprocess(
  (val) => {
    if (typeof val !== 'string') return val;
    const normalized = normalizePublicSearchQuery(val);
    return normalized === undefined ? undefined : normalized;
  },
  z
    .string()
    .min(1)
    .max(100, 'Search query must be at most 100 characters')
    .optional(),
);

const PublicBoolQuerySchema = z.preprocess((val) => {
  if (val === undefined || val === null || val === '') return undefined;
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') {
    const lower = val.trim().toLowerCase();
    if (lower === 'true' || lower === '1') return true;
    if (lower === 'false' || lower === '0') return false;
  }
  return val;
}, z.boolean().optional());

export const PublicProductSortSchema = z.enum([
  'relevance',
  'newest',
  'price_asc',
  'price_desc',
  'name_asc',
]);
export type PublicProductSort = z.infer<typeof PublicProductSortSchema>;

export const PublicOfferConditionFilterSchema = z.enum([
  'NEW',
  'USED',
  'REFURBISHED',
  'OPEN_BOX',
]);

export const PublicListProductsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(20),
    search: PublicSearchQueryFieldSchema,
    categoryId: z.string().trim().min(1).max(30).optional(),
    categorySlug: CatalogueSlugSchema.optional(),
    brandId: z.string().trim().min(1).max(30).optional(),
    brandSlug: CatalogueSlugSchema.max(120).optional(),
    minPriceMinor: MinorUnitsSchema.optional(),
    maxPriceMinor: MinorUnitsSchema.optional(),
    condition: PublicOfferConditionFilterSchema.optional(),
    inStock: PublicBoolQuerySchema,
    shopId: z.string().trim().min(1).max(30).optional(),
    shopSlug: z
      .string()
      .trim()
      .toLowerCase()
      .min(3)
      .max(80)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Invalid shop slug format')
      .optional(),
    sort: PublicProductSortSchema.optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (
      data.minPriceMinor !== undefined &&
      data.maxPriceMinor !== undefined &&
      BigInt(data.minPriceMinor) > BigInt(data.maxPriceMinor)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['minPriceMinor'],
        message: 'Minimum price cannot exceed maximum price',
      });
    }
  });
export type PublicListProductsQuery = z.infer<typeof PublicListProductsQuerySchema>;

export const PublicCategoryBreadcrumbSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  slug: z.string().min(1),
});
export type PublicCategoryBreadcrumb = z.infer<typeof PublicCategoryBreadcrumbSchema>;

export const PublicProductBrandSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  slug: z.string().min(1),
});
export type PublicProductBrand = z.infer<typeof PublicProductBrandSchema>;

export const PublicProductOfferSummarySchema = z.object({
  offerCount: z.number().int().min(1),
  lowestPriceMinor: MinorUnitsSchema,
  highestPriceMinor: MinorUnitsSchema,
  currency: CurrencySchema,
  inStock: z.literal(true),
});
export type PublicProductOfferSummary = z.infer<typeof PublicProductOfferSummarySchema>;

export const PublicProductListItemSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  slug: z.string().min(1),
  model: z.string().min(1),
  manufacturerPartNumber: z.string().nullable(),
  brand: PublicProductBrandSchema,
  category: PublicCategoryBreadcrumbSchema,
  primaryMedia: PublicMediaItemSchema.nullable(),
  offerSummary: PublicProductOfferSummarySchema,
  publishedAt: z.string().datetime({ offset: true }).nullable(),
});
export type PublicProductListItem = z.infer<typeof PublicProductListItemSchema>;

export const PublicProductListResponseSchema = paginatedResponse(PublicProductListItemSchema).extend({
  totalPages: z.number().int().min(0),
  hasNextPage: z.boolean(),
  hasPreviousPage: z.boolean(),
});
export type PublicProductListResponse = z.infer<typeof PublicProductListResponseSchema>;

export const PublicProductSpecificationSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  dataType: AttributeDataTypeSchema,
  unit: z.string().nullable(),
  value: z.union([z.string(), z.number(), z.boolean()]),
});
export type PublicProductSpecification = z.infer<typeof PublicProductSpecificationSchema>;

export const PublicProductDetailSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  slug: z.string().min(1),
  description: z.string().min(1),
  model: z.string().min(1),
  manufacturerPartNumber: z.string().nullable(),
  gtin: z.string().nullable(),
  brand: PublicProductBrandSchema,
  category: PublicCategoryBreadcrumbSchema,
  categoryPath: z.array(PublicCategoryBreadcrumbSchema),
  specifications: z.array(PublicProductSpecificationSchema),
  media: z.array(PublicMediaItemSchema),
  offerSummary: PublicProductOfferSummarySchema,
  publishedAt: z.string().datetime({ offset: true }).nullable(),
});
export type PublicProductDetail = z.infer<typeof PublicProductDetailSchema>;

export const PublicListBrandsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(50),
    search: PublicSearchQueryFieldSchema,
    categoryId: z.string().trim().min(1).max(30).optional(),
    categorySlug: CatalogueSlugSchema.optional(),
  })
  .strict();
export type PublicListBrandsQuery = z.infer<typeof PublicListBrandsQuerySchema>;

export const PublicBrandItemSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  slug: z.string().min(1),
  description: z.string().nullable(),
  productCount: z.number().int().min(0),
});
export type PublicBrandItem = z.infer<typeof PublicBrandItemSchema>;

export const PublicBrandListResponseSchema = paginatedResponse(PublicBrandItemSchema);
export type PublicBrandListResponse = z.infer<typeof PublicBrandListResponseSchema>;

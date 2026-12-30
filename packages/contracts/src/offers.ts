import { z } from 'zod';
import {
  CurrencySchema,
  MinorUnitsSchema,
  PaginationInputSchema,
  PositiveMinorUnitsSchema,
  paginatedResponse,
} from './primitives';
import { EntityMediaItemSchema, PublicMediaItemSchema } from './media';

// ---------------------------------------------------------------- offer enums
export const ProductOfferConditionSchema = z.enum(['NEW', 'USED', 'REFURBISHED', 'OPEN_BOX']);
export type ProductOfferCondition = z.infer<typeof ProductOfferConditionSchema>;

export const ProductOfferStatusSchema = z.enum([
  'DRAFT',
  'PENDING_REVIEW',
  'ACTIVE',
  'REJECTED',
  'SUSPENDED',
  'ARCHIVED',
]);
export type ProductOfferStatus = z.infer<typeof ProductOfferStatusSchema>;

export const WarrantyTypeSchema = z.enum(['MANUFACTURER', 'SELLER', 'NONE', 'OTHER']);
export type WarrantyType = z.infer<typeof WarrantyTypeSchema>;

export const ReturnPolicyTypeSchema = z.enum(['ACCEPTED', 'NOT_ACCEPTED', 'CONDITIONAL']);
export type ReturnPolicyType = z.infer<typeof ReturnPolicyTypeSchema>;

// ---------------------------------------------------------------- normalization & field schemas
export function normalizeVendorSku(input: string): string {
  return input.trim().toUpperCase().replace(/\s+/g, '-');
}

export const VendorSkuSchema = z
  .string()
  .transform(normalizeVendorSku)
  .pipe(
    z
      .string()
      .min(2, 'Vendor SKU must be at least 2 characters')
      .max(80, 'Vendor SKU must be at most 80 characters')
      .regex(
        /^[A-Z0-9][A-Z0-9._-]{0,78}[A-Z0-9]$/,
        'Vendor SKU must start and end with an alphanumeric character and contain only A-Z, 0-9, ., _, or -',
      ),
  );

export const OfferPriceMinorSchema = PositiveMinorUnitsSchema;

export const OfferStockQuantitySchema = z
  .number()
  .int('Stock quantity must be a whole integer')
  .min(0, 'Stock quantity cannot be negative')
  .max(1_000_000, 'Stock quantity exceeds maximum supported limit');

export const OfferTitleSchema = z
  .string()
  .trim()
  .min(3, 'Offer title must be at least 3 characters')
  .max(200, 'Offer title must be at most 200 characters');

export const OfferDescriptionSchema = z
  .string()
  .trim()
  .min(10, 'Offer description must be at least 10 characters')
  .max(2000, 'Offer description must be at most 2000 characters');

export const WarrantyDurationMonthsSchema = z
  .number()
  .int('Warranty duration must be a whole number of months')
  .min(1, 'Warranty duration must be at least 1 month')
  .max(120, 'Warranty duration must be at most 120 months');

export const WarrantyDescriptionSchema = z
  .string()
  .trim()
  .min(3, 'Warranty description must be at least 3 characters')
  .max(500, 'Warranty description must be at most 500 characters');

export const ReturnWindowDaysSchema = z
  .number()
  .int('Return window must be a whole number of days')
  .min(1, 'Return window must be at least 1 day')
  .max(365, 'Return window must be at most 365 days');

export const ReturnPolicyDescriptionSchema = z
  .string()
  .trim()
  .min(3, 'Return policy description must be at least 3 characters')
  .max(500, 'Return policy description must be at most 500 characters');

// ---------------------------------------------------------------- cross-field validators
export function validateWarrantyCombination(
  data: {
    warrantyType: WarrantyType;
    warrantyDurationMonths?: number | null;
    warrantyDescription?: string | null;
  },
  ctx: z.RefinementCtx,
): void {
  if (data.warrantyType === 'NONE') {
    if (data.warrantyDurationMonths !== undefined && data.warrantyDurationMonths !== null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['warrantyDurationMonths'],
        message: 'Warranty duration must not be set when warrantyType is NONE',
      });
    }
    return;
  }

  if (data.warrantyType === 'MANUFACTURER' || data.warrantyType === 'SELLER') {
    if (data.warrantyDurationMonths === undefined || data.warrantyDurationMonths === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['warrantyDurationMonths'],
        message: `Warranty duration in months is required when warrantyType is ${data.warrantyType}`,
      });
    }
    return;
  }

  if (data.warrantyType === 'OTHER') {
    if (!data.warrantyDescription || data.warrantyDescription.trim().length < 3) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['warrantyDescription'],
        message: 'Warranty description is required when warrantyType is OTHER',
      });
    }
  }
}

export function validateReturnPolicyCombination(
  data: {
    returnPolicyType: ReturnPolicyType;
    returnWindowDays?: number | null;
    returnPolicyDescription?: string | null;
  },
  ctx: z.RefinementCtx,
): void {
  if (data.returnPolicyType === 'NOT_ACCEPTED') {
    if (data.returnWindowDays !== undefined && data.returnWindowDays !== null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['returnWindowDays'],
        message: 'Return window days must not be set when returnPolicyType is NOT_ACCEPTED',
      });
    }
    return;
  }

  if (data.returnPolicyType === 'ACCEPTED' || data.returnPolicyType === 'CONDITIONAL') {
    if (data.returnWindowDays === undefined || data.returnWindowDays === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['returnWindowDays'],
        message: `Return window days is required when returnPolicyType is ${data.returnPolicyType}`,
      });
    }
  }

  if (data.returnPolicyType === 'CONDITIONAL') {
    if (!data.returnPolicyDescription || data.returnPolicyDescription.trim().length < 3) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['returnPolicyDescription'],
        message: 'Return policy description is required when returnPolicyType is CONDITIONAL',
      });
    }
  }
}

// ---------------------------------------------------------------- request contracts
export const CreateOfferRequestSchema = z
  .object({
    productId: z.string().trim().min(1, 'productId is required').max(30),
    vendorSku: VendorSkuSchema,
    priceMinor: OfferPriceMinorSchema,
    currency: CurrencySchema.default('KES'),
    stockQuantity: OfferStockQuantitySchema,
    condition: ProductOfferConditionSchema,
    offerTitle: OfferTitleSchema.nullable().optional(),
    offerDescription: OfferDescriptionSchema.nullable().optional(),
    warrantyType: WarrantyTypeSchema,
    warrantyDurationMonths: WarrantyDurationMonthsSchema.nullable().optional(),
    warrantyDescription: WarrantyDescriptionSchema.nullable().optional(),
    returnPolicyType: ReturnPolicyTypeSchema,
    returnWindowDays: ReturnWindowDaysSchema.nullable().optional(),
    returnPolicyDescription: ReturnPolicyDescriptionSchema.nullable().optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    validateWarrantyCombination(data, ctx);
    validateReturnPolicyCombination(data, ctx);
  });
export type CreateOfferRequest = z.infer<typeof CreateOfferRequestSchema>;

export const UpdateOfferRequestSchema = z
  .object({
    vendorSku: VendorSkuSchema.optional(),
    priceMinor: OfferPriceMinorSchema.optional(),
    currency: CurrencySchema.optional(),
    stockQuantity: OfferStockQuantitySchema.optional(),
    condition: ProductOfferConditionSchema.optional(),
    offerTitle: OfferTitleSchema.nullable().optional(),
    offerDescription: OfferDescriptionSchema.nullable().optional(),
    warrantyType: WarrantyTypeSchema.optional(),
    warrantyDurationMonths: WarrantyDurationMonthsSchema.nullable().optional(),
    warrantyDescription: WarrantyDescriptionSchema.nullable().optional(),
    returnPolicyType: ReturnPolicyTypeSchema.optional(),
    returnWindowDays: ReturnWindowDaysSchema.nullable().optional(),
    returnPolicyDescription: ReturnPolicyDescriptionSchema.nullable().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, {
    message: 'At least one field must be provided for update',
  });
export type UpdateOfferRequest = z.infer<typeof UpdateOfferRequestSchema>;

export const ArchiveOfferRequestSchema = z
  .object({
    reason: z.string().trim().min(3).max(500).optional(),
  })
  .strict();
export type ArchiveOfferRequest = z.infer<typeof ArchiveOfferRequestSchema>;

export const AdminOfferModerationReasonSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(5, 'Reason must be at least 5 characters')
      .max(500, 'Reason must be at most 500 characters'),
  })
  .strict();
export type AdminOfferModerationReason = z.infer<typeof AdminOfferModerationReasonSchema>;

export const AdminOfferOptionalReasonSchema = z
  .object({
    reason: z.string().trim().min(3).max(500).optional(),
  })
  .strict();
export type AdminOfferOptionalReason = z.infer<typeof AdminOfferOptionalReasonSchema>;

// ---------------------------------------------------------------- query contracts
export const VendorListOffersQuerySchema = PaginationInputSchema.extend({
  status: ProductOfferStatusSchema.optional(),
  productId: z.string().trim().min(1).max(30).optional(),
  condition: ProductOfferConditionSchema.optional(),
  sort: z
    .enum(['newest', 'oldest', 'price_asc', 'price_desc', 'stock_asc', 'stock_desc'])
    .default('newest'),
}).strict();
export type VendorListOffersQuery = z.infer<typeof VendorListOffersQuerySchema>;

export const AdminListOffersQuerySchema = PaginationInputSchema.extend({
  status: ProductOfferStatusSchema.optional(),
  productId: z.string().trim().min(1).max(30).optional(),
  shopId: z.string().trim().min(1).max(30).optional(),
  sellerProfileId: z.string().trim().min(1).max(30).optional(),
  condition: ProductOfferConditionSchema.optional(),
  search: z.string().trim().min(1).max(120).optional(),
  sort: z.enum(['newest', 'oldest', 'price_asc', 'price_desc']).default('newest'),
}).strict();
export type AdminListOffersQuery = z.infer<typeof AdminListOffersQuerySchema>;

export const PublicListProductOffersQuerySchema = PaginationInputSchema.extend({
  condition: ProductOfferConditionSchema.optional(),
  sort: z.enum(['price_asc', 'price_desc', 'newest']).default('price_asc'),
}).strict();
export type PublicListProductOffersQuery = z.infer<typeof PublicListProductOffersQuerySchema>;

export const PublicShopProductsSortSchema = z
  .enum(['newest', 'price_asc', 'price_desc', 'name_asc'])
  .default('newest');
export type PublicShopProductsSort = z.infer<typeof PublicShopProductsSortSchema>;

export const PublicShopProductsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(20),
    search: z.preprocess(
      (val) => {
        if (typeof val !== 'string') return val;
        const trimmed = val.trim().replace(/\s+/g, ' ');
        return trimmed.length > 0 ? trimmed : undefined;
      },
      z.string().min(1).max(100, 'Search query must be at most 100 characters').optional(),
    ),
    categoryId: z.string().trim().min(1).max(30).optional(),
    categorySlug: z
      .string()
      .trim()
      .toLowerCase()
      .min(2)
      .max(140)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Invalid category slug format')
      .optional(),
    minPriceMinor: MinorUnitsSchema.optional(),
    maxPriceMinor: MinorUnitsSchema.optional(),
    condition: ProductOfferConditionSchema.optional(),
    sort: PublicShopProductsSortSchema,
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
export type PublicShopProductsQuery = z.infer<typeof PublicShopProductsQuerySchema>;

// ---------------------------------------------------------------- response contracts
export const OfferProductSummarySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  slug: z.string().min(1),
  model: z.string().min(1),
  brand: z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    slug: z.string().min(1),
  }),
  category: z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    slug: z.string().min(1),
  }),
});
export type OfferProductSummary = z.infer<typeof OfferProductSummarySchema>;

export const OfferShopSummarySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  slug: z.string().min(1),
  county: z.string().nullable(),
  town: z.string().nullable(),
  logoMedia: PublicMediaItemSchema.nullable().optional(),
});
export type OfferShopSummary = z.infer<typeof OfferShopSummarySchema>;

export const VendorOfferResponseSchema = z.object({
  id: z.string().min(1),
  sellerProfileId: z.string().min(1),
  shopId: z.string().min(1),
  productId: z.string().min(1),
  vendorSku: z.string().min(1),
  priceMinor: OfferPriceMinorSchema,
  currency: CurrencySchema,
  stockQuantity: z.number().int().min(0),
  reservedQuantity: z.number().int().min(0),
  availableQuantity: z.number().int().min(0),
  inStock: z.boolean(),
  condition: ProductOfferConditionSchema,
  status: ProductOfferStatusSchema,
  offerTitle: z.string().nullable(),
  offerDescription: z.string().nullable(),
  warrantyType: WarrantyTypeSchema,
  warrantyDurationMonths: z.number().int().nullable(),
  warrantyDescription: z.string().nullable(),
  returnPolicyType: ReturnPolicyTypeSchema,
  returnWindowDays: z.number().int().nullable(),
  returnPolicyDescription: z.string().nullable(),
  submittedAt: z.string().datetime({ offset: true }).nullable(),
  reviewedAt: z.string().datetime({ offset: true }).nullable(),
  rejectionReason: z.string().nullable(),
  publishedAt: z.string().datetime({ offset: true }).nullable(),
  suspendedAt: z.string().datetime({ offset: true }).nullable(),
  suspensionReason: z.string().nullable(),
  archivedAt: z.string().datetime({ offset: true }).nullable(),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
  product: OfferProductSummarySchema,
  shop: OfferShopSummarySchema,
  media: z.array(EntityMediaItemSchema).optional(),
});
export type VendorOfferResponse = z.infer<typeof VendorOfferResponseSchema>;

export const VendorOfferListResponseSchema = paginatedResponse(VendorOfferResponseSchema);
export type VendorOfferListResponse = z.infer<typeof VendorOfferListResponseSchema>;

export const AdminOfferResponseSchema = VendorOfferResponseSchema.extend({
  reviewedByUserId: z.string().nullable(),
  suspendedByUserId: z.string().nullable(),
  sellerProfile: z.object({
    id: z.string().min(1),
    shopName: z.string().min(1),
    status: z.enum(['PENDING', 'APPROVED', 'SUSPENDED']),
  }),
});
export type AdminOfferResponse = z.infer<typeof AdminOfferResponseSchema>;

export const AdminOfferListResponseSchema = paginatedResponse(AdminOfferResponseSchema);
export type AdminOfferListResponse = z.infer<typeof AdminOfferListResponseSchema>;

export const PublicOfferItemSchema = z.object({
  id: z.string().min(1),
  vendorSku: z.string().min(1),
  priceMinor: OfferPriceMinorSchema,
  currency: CurrencySchema,
  stockQuantity: z.number().int().min(1),
  inStock: z.literal(true),
  condition: ProductOfferConditionSchema,
  offerTitle: z.string().nullable(),
  offerDescription: z.string().nullable(),
  warrantyType: WarrantyTypeSchema,
  warrantyDurationMonths: z.number().int().nullable(),
  warrantyDescription: z.string().nullable(),
  returnPolicyType: ReturnPolicyTypeSchema,
  returnWindowDays: z.number().int().nullable(),
  returnPolicyDescription: z.string().nullable(),
  publishedAt: z.string().datetime({ offset: true }).nullable(),
  shop: OfferShopSummarySchema,
  media: z.array(PublicMediaItemSchema).optional(),
});
export type PublicOfferItem = z.infer<typeof PublicOfferItemSchema>;

export const PublicProductOffersResponseSchema = paginatedResponse(PublicOfferItemSchema);
export type PublicProductOffersResponse = z.infer<typeof PublicProductOffersResponseSchema>;

export const PublicShopOfferItemSchema = z.object({
  id: z.string().min(1),
  vendorSku: z.string().min(1),
  priceMinor: OfferPriceMinorSchema,
  currency: CurrencySchema,
  stockQuantity: z.number().int().min(1),
  inStock: z.literal(true),
  condition: ProductOfferConditionSchema,
  offerTitle: z.string().nullable(),
  offerDescription: z.string().nullable(),
  warrantyType: WarrantyTypeSchema,
  warrantyDurationMonths: z.number().int().nullable(),
  warrantyDescription: z.string().nullable(),
  returnPolicyType: ReturnPolicyTypeSchema,
  returnWindowDays: z.number().int().nullable(),
  returnPolicyDescription: z.string().nullable(),
  publishedAt: z.string().datetime({ offset: true }).nullable(),
  product: OfferProductSummarySchema,
  media: z.array(PublicMediaItemSchema).optional(),
});
export type PublicShopOfferItem = z.infer<typeof PublicShopOfferItemSchema>;

export const PublicShopProductsResponseSchema = paginatedResponse(PublicShopOfferItemSchema);
export type PublicShopProductsResponse = z.infer<typeof PublicShopProductsResponseSchema>;

import { z } from 'zod';
import { PublicMediaItemSchema } from './media';
import {
  ProductOfferConditionSchema,
  ReturnPolicyTypeSchema,
  WarrantyTypeSchema,
} from './offers';
import { CurrencySchema, MinorUnitsSchema } from './primitives';

export const MAX_CART_ITEM_QUANTITY = 50;

export const CART_PRICING_DISCLAIMER =
  'Estimated merchandise subtotal based on current eligible offer prices. Final quote, delivery fees, and order totals are confirmed at checkout.';

export const CartStatusSchema = z.enum(['ACTIVE', 'ABANDONED', 'EXPIRED', 'CONVERTED']);
export type CartStatus = z.infer<typeof CartStatusSchema>;

export const CartItemAvailabilityStatusSchema = z.enum([
  'AVAILABLE',
  'INSUFFICIENT_STOCK',
  'OUT_OF_STOCK',
  'OFFER_UNAVAILABLE',
]);
export type CartItemAvailabilityStatus = z.infer<typeof CartItemAvailabilityStatusSchema>;

export const CartItemValidationStatusSchema = z.enum([
  'VALID',
  'PRICE_CHANGED',
  'INSUFFICIENT_STOCK',
  'OUT_OF_STOCK',
  'OFFER_UNAVAILABLE',
  'PRODUCT_UNAVAILABLE',
  'VENDOR_UNAVAILABLE',
  'SHOP_UNAVAILABLE',
  'CART_EXPIRED',
]);
export type CartItemValidationStatus = z.infer<typeof CartItemValidationStatusSchema>;

export const CartValidationIssueCodeSchema = z.enum([
  'PRICE_INCREASED',
  'PRICE_DECREASED',
  'INSUFFICIENT_STOCK',
  'OUT_OF_STOCK',
  'OFFER_INACTIVE',
  'PRODUCT_INACTIVE',
  'BRAND_INACTIVE',
  'CATEGORY_INACTIVE',
  'SHOP_UNAVAILABLE',
  'VENDOR_UNAVAILABLE',
  'VENDOR_ACCOUNT_INACTIVE',
  'CART_EXPIRED',
]);
export type CartValidationIssueCode = z.infer<typeof CartValidationIssueCodeSchema>;

export const PriceChangeDirectionSchema = z.enum(['INCREASED', 'DECREASED']);
export type PriceChangeDirection = z.infer<typeof PriceChangeDirectionSchema>;

export const CartItemActionRequiredSchema = z.enum([
  'NONE',
  'ACKNOWLEDGE_PRICE',
  'REDUCE_QUANTITY',
  'REMOVE_ITEM',
]);
export type CartItemActionRequired = z.infer<typeof CartItemActionRequiredSchema>;

export const CartValidationIssueSchema = z
  .object({
    code: CartValidationIssueCodeSchema,
    message: z.string().min(1),
  })
  .strict();
export type CartValidationIssue = z.infer<typeof CartValidationIssueSchema>;

export const CartItemQuantitySchema = z
  .number()
  .int('Quantity must be a whole integer')
  .min(1, 'Quantity must be at least 1')
  .max(
    MAX_CART_ITEM_QUANTITY,
    `Quantity cannot exceed ${MAX_CART_ITEM_QUANTITY} units per offer`,
  );

export const AddCartItemRequestSchema = z
  .object({
    productOfferId: z
      .string()
      .trim()
      .min(1, 'Product offer ID is required')
      .max(30, 'Invalid product offer ID'),
    quantity: CartItemQuantitySchema.default(1),
  })
  .strict();
export type AddCartItemRequest = z.infer<typeof AddCartItemRequestSchema>;

export const UpdateCartItemRequestSchema = z
  .object({
    quantity: CartItemQuantitySchema,
  })
  .strict();
export type UpdateCartItemRequest = z.infer<typeof UpdateCartItemRequestSchema>;

export const AcknowledgeCartItemPriceRequestSchema = z
  .object({
    expectedUnitPriceMinor: MinorUnitsSchema.optional(),
  })
  .strict();
export type AcknowledgeCartItemPriceRequest = z.infer<
  typeof AcknowledgeCartItemPriceRequestSchema
>;

export const CartItemBrandSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    slug: z.string(),
  })
  .strict();

export const CartItemProductSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    slug: z.string(),
    model: z.string(),
    brand: CartItemBrandSchema,
  })
  .strict();

export const CartItemShopSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    slug: z.string(),
    county: z.string().nullable(),
    town: z.string().nullable(),
  })
  .strict();

export const CartItemResponseSchema = z
  .object({
    id: z.string(),
    productOfferId: z.string(),
    quantity: CartItemQuantitySchema,
    unitPriceMinor: MinorUnitsSchema,
    observedUnitPriceMinor: MinorUnitsSchema,
    currentUnitPriceMinor: MinorUnitsSchema,
    priceChanged: z.boolean(),
    previousUnitPriceMinor: MinorUnitsSchema.nullable(),
    priceChangeDirection: PriceChangeDirectionSchema.nullable(),
    requiresPriceAcknowledgement: z.boolean(),
    priceObservedAt: z.string().datetime({ offset: true }).nullable(),
    priceAcknowledgedAt: z.string().datetime({ offset: true }).nullable(),
    lineSubtotalMinor: MinorUnitsSchema,
    currency: CurrencySchema,
    availabilityStatus: CartItemAvailabilityStatusSchema,
    validationStatus: CartItemValidationStatusSchema,
    issueCodes: z.array(CartValidationIssueCodeSchema),
    issues: z.array(CartValidationIssueSchema),
    isAvailable: z.boolean(),
    isEligibleForCheckout: z.boolean(),
    actionRequired: CartItemActionRequiredSchema,
    unavailableReason: z.string().nullable(),
    availableStock: z.number().int().min(0),
    condition: ProductOfferConditionSchema,
    vendorSku: z.string(),
    warrantyType: WarrantyTypeSchema,
    warrantyDurationMonths: z.number().int().nullable(),
    warrantyDescription: z.string().nullable(),
    returnPolicyType: ReturnPolicyTypeSchema,
    returnWindowDays: z.number().int().nullable(),
    returnPolicyDescription: z.string().nullable(),
    product: CartItemProductSchema,
    shop: CartItemShopSchema,
    image: PublicMediaItemSchema.nullable(),
    createdAt: z.string().datetime({ offset: true }),
    updatedAt: z.string().datetime({ offset: true }),
  })
  .strict();
export type CartItemResponse = z.infer<typeof CartItemResponseSchema>;

export const CartResponseSchema = z
  .object({
    id: z.string(),
    status: CartStatusSchema,
    currency: CurrencySchema,
    itemCount: z.number().int().min(0),
    totalQuantity: z.number().int().min(0),
    eligibleItemCount: z.number().int().min(0),
    excludedItemCount: z.number().int().min(0),
    actionRequiredItemCount: z.number().int().min(0),
    merchandiseSubtotalMinor: MinorUnitsSchema,
    eligibleMerchandiseSubtotalMinor: MinorUnitsSchema,
    requiresAttention: z.boolean(),
    requiresBuyerAction: z.boolean(),
    isCartValid: z.boolean(),
    validatedAt: z.string().datetime({ offset: true }),
    pricingDisclaimer: z.string().min(1),
    expiresAt: z.string().datetime({ offset: true }),
    createdAt: z.string().datetime({ offset: true }),
    updatedAt: z.string().datetime({ offset: true }),
    items: z.array(CartItemResponseSchema),
  })
  .strict();
export type CartResponse = z.infer<typeof CartResponseSchema>;

export const CartValidationResponseSchema = CartResponseSchema;
export type CartValidationResponse = CartResponse;

export const AcknowledgeCartItemPriceResponseSchema = CartResponseSchema;
export type AcknowledgeCartItemPriceResponse = CartResponse;

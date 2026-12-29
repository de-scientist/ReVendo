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
    lineSubtotalMinor: MinorUnitsSchema,
    currency: CurrencySchema,
    availabilityStatus: CartItemAvailabilityStatusSchema,
    isAvailable: z.boolean(),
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
    merchandiseSubtotalMinor: MinorUnitsSchema,
    requiresAttention: z.boolean(),
    pricingDisclaimer: z.string().min(1),
    expiresAt: z.string().datetime({ offset: true }),
    createdAt: z.string().datetime({ offset: true }),
    updatedAt: z.string().datetime({ offset: true }),
    items: z.array(CartItemResponseSchema),
  })
  .strict();
export type CartResponse = z.infer<typeof CartResponseSchema>;

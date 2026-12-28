import {
  Prisma,
  ProductOfferStatus,
  ProductStatus,
  SellerStatus,
  ShopStatus,
  UserStatus,
} from '@prisma/client';
import type { PublicOfferItem, PublicShopOfferItem } from '@revendo/contracts';

/**
 * Canonical public visibility predicate for ProductOffer queries.
 * Enforces defense-in-depth across offer, product, shop, seller, and user states.
 */
export const ACTIVE_PUBLIC_OFFER_WHERE: Prisma.ProductOfferWhereInput = {
  status: ProductOfferStatus.ACTIVE,
  stockQuantity: { gt: 0 },
  product: { status: ProductStatus.ACTIVE },
  shop: { status: ShopStatus.ACTIVE },
  sellerProfile: {
    status: SellerStatus.APPROVED,
    user: { status: UserStatus.ACTIVE },
  },
};

export const PUBLIC_OFFER_FOR_PRODUCT_SELECT = {
  id: true,
  vendorSku: true,
  priceMinor: true,
  currency: true,
  stockQuantity: true,
  condition: true,
  offerTitle: true,
  offerDescription: true,
  warrantyType: true,
  warrantyDurationMonths: true,
  warrantyDescription: true,
  returnPolicyType: true,
  returnWindowDays: true,
  returnPolicyDescription: true,
  publishedAt: true,
  shop: {
    select: {
      id: true,
      name: true,
      slug: true,
      county: true,
      town: true,
    },
  },
} satisfies Prisma.ProductOfferSelect;

export type PublicOfferForProductRecord = Prisma.ProductOfferGetPayload<{
  select: typeof PUBLIC_OFFER_FOR_PRODUCT_SELECT;
}>;

export function toPublicOfferItem(record: PublicOfferForProductRecord): PublicOfferItem {
  return {
    id: record.id,
    vendorSku: record.vendorSku,
    priceMinor: record.priceMinor.toString(),
    currency: 'KES',
    stockQuantity: record.stockQuantity,
    inStock: true,
    condition: record.condition,
    offerTitle: record.offerTitle,
    offerDescription: record.offerDescription,
    warrantyType: record.warrantyType,
    warrantyDurationMonths: record.warrantyDurationMonths,
    warrantyDescription: record.warrantyDescription,
    returnPolicyType: record.returnPolicyType,
    returnWindowDays: record.returnWindowDays,
    returnPolicyDescription: record.returnPolicyDescription,
    publishedAt: record.publishedAt ? record.publishedAt.toISOString() : null,
    shop: {
      id: record.shop.id,
      name: record.shop.name,
      slug: record.shop.slug,
      county: record.shop.county,
      town: record.shop.town,
    },
  };
}

export const PUBLIC_OFFER_FOR_SHOP_SELECT = {
  id: true,
  vendorSku: true,
  priceMinor: true,
  currency: true,
  stockQuantity: true,
  condition: true,
  offerTitle: true,
  offerDescription: true,
  warrantyType: true,
  warrantyDurationMonths: true,
  warrantyDescription: true,
  returnPolicyType: true,
  returnWindowDays: true,
  returnPolicyDescription: true,
  publishedAt: true,
  product: {
    select: {
      id: true,
      name: true,
      slug: true,
      model: true,
      brand: {
        select: {
          id: true,
          name: true,
          slug: true,
        },
      },
      category: {
        select: {
          id: true,
          name: true,
          slug: true,
        },
      },
    },
  },
} satisfies Prisma.ProductOfferSelect;

export type PublicOfferForShopRecord = Prisma.ProductOfferGetPayload<{
  select: typeof PUBLIC_OFFER_FOR_SHOP_SELECT;
}>;

export function toPublicShopOfferItem(record: PublicOfferForShopRecord): PublicShopOfferItem {
  return {
    id: record.id,
    vendorSku: record.vendorSku,
    priceMinor: record.priceMinor.toString(),
    currency: 'KES',
    stockQuantity: record.stockQuantity,
    inStock: true,
    condition: record.condition,
    offerTitle: record.offerTitle,
    offerDescription: record.offerDescription,
    warrantyType: record.warrantyType,
    warrantyDurationMonths: record.warrantyDurationMonths,
    warrantyDescription: record.warrantyDescription,
    returnPolicyType: record.returnPolicyType,
    returnWindowDays: record.returnWindowDays,
    returnPolicyDescription: record.returnPolicyDescription,
    publishedAt: record.publishedAt ? record.publishedAt.toISOString() : null,
    product: {
      id: record.product.id,
      name: record.product.name,
      slug: record.product.slug,
      model: record.product.model,
      brand: {
        id: record.product.brand.id,
        name: record.product.brand.name,
        slug: record.product.brand.slug,
      },
      category: {
        id: record.product.category.id,
        name: record.product.category.name,
        slug: record.product.category.slug,
      },
    },
  };
}

import {
  BrandStatus,
  CategoryStatus,
  MediaLifecycleStatus,
  MediaModerationStatus,
  Prisma,
  ProductOfferStatus,
  ProductStatus,
  SellerStatus,
  ShopStatus,
  UserStatus,
} from '@prisma/client';
import type { PublicMediaItem, PublicOfferItem, PublicShopOfferItem } from '@revendo/contracts';
import { ENTITY_MEDIA_ASSET_SELECT, EntityMediaService } from '../media/entity-media.service';

/**
 * Canonical public visibility predicate for ProductOffer queries.
 * Enforces defense-in-depth across offer, product, shop, seller, and user states.
 */
export const ACTIVE_PUBLIC_OFFER_WHERE: Prisma.ProductOfferWhereInput = {
  status: ProductOfferStatus.ACTIVE,
  stockQuantity: { gt: 0 },
  product: {
    status: ProductStatus.ACTIVE,
    brand: { status: BrandStatus.ACTIVE },
    category: { status: CategoryStatus.ACTIVE },
  },
  shop: { status: ShopStatus.ACTIVE },
  sellerProfile: {
    status: SellerStatus.APPROVED,
    user: { status: UserStatus.ACTIVE },
  },
};

export interface OfferEligibilitySubject {
  status: ProductOfferStatus;
  stockQuantity: number;
  product: {
    status: ProductStatus;
    brand: { status: BrandStatus };
    category: { status: CategoryStatus };
  };
  shop: { status: ShopStatus };
  sellerProfile: {
    status: SellerStatus;
    user: { status: UserStatus };
  };
}

export type OfferIneligibilityReason =
  | 'OFFER_INACTIVE'
  | 'PRODUCT_INACTIVE'
  | 'BRAND_INACTIVE'
  | 'CATEGORY_INACTIVE'
  | 'SHOP_UNAVAILABLE'
  | 'VENDOR_UNAVAILABLE'
  | 'VENDOR_ACCOUNT_INACTIVE';

/**
 * Evaluates the full 7-link public visibility chain for a loaded ProductOffer graph,
 * matching ACTIVE_PUBLIC_OFFER_WHERE without duplicating its business rules.
 */
export function evaluateOfferEligibility(offer: OfferEligibilitySubject): {
  isEligible: boolean;
  reasons: OfferIneligibilityReason[];
} {
  const reasons: OfferIneligibilityReason[] = [];

  if (offer.status !== ProductOfferStatus.ACTIVE) {
    reasons.push('OFFER_INACTIVE');
  }
  if (offer.product.status !== ProductStatus.ACTIVE) {
    reasons.push('PRODUCT_INACTIVE');
  }
  if (offer.product.brand.status !== BrandStatus.ACTIVE) {
    reasons.push('BRAND_INACTIVE');
  }
  if (offer.product.category.status !== CategoryStatus.ACTIVE) {
    reasons.push('CATEGORY_INACTIVE');
  }
  if (offer.shop.status !== ShopStatus.ACTIVE) {
    reasons.push('SHOP_UNAVAILABLE');
  }
  if (offer.sellerProfile.status !== SellerStatus.APPROVED) {
    reasons.push('VENDOR_UNAVAILABLE');
  }
  if (offer.sellerProfile.user.status !== UserStatus.ACTIVE) {
    reasons.push('VENDOR_ACCOUNT_INACTIVE');
  }

  return {
    isEligible: reasons.length === 0,
    reasons,
  };
}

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
      logoAsset: { select: ENTITY_MEDIA_ASSET_SELECT },
    },
  },
  media: {
    where: {
      mediaAsset: {
        lifecycleStatus: MediaLifecycleStatus.READY,
        moderationStatus: MediaModerationStatus.APPROVED,
      },
    },
    orderBy: { sortOrder: 'asc' },
    select: {
      id: true,
      sortOrder: true,
      isPrimary: true,
      altText: true,
      mediaAsset: { select: ENTITY_MEDIA_ASSET_SELECT },
    },
  },
} satisfies Prisma.ProductOfferSelect;

export type PublicOfferForProductRecord = Prisma.ProductOfferGetPayload<{
  select: typeof PUBLIC_OFFER_FOR_PRODUCT_SELECT;
}>;

export function toPublicOfferItem(
  record: PublicOfferForProductRecord,
  entityMediaService?: EntityMediaService,
): PublicOfferItem {
  const media: PublicMediaItem[] = entityMediaService
    ? record.media
        .map((m) => entityMediaService.toPublicMediaItem(m))
        .filter((m): m is PublicMediaItem => m !== null)
    : [];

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
      logoMedia:
        record.shop.logoAsset && entityMediaService
          ? entityMediaService.toPublicMediaItem({
              id: record.shop.logoAsset.id,
              sortOrder: 0,
              isPrimary: true,
              altText: null,
              mediaAsset: record.shop.logoAsset,
            })
          : null,
    },
    media,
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
  media: {
    where: {
      mediaAsset: {
        lifecycleStatus: MediaLifecycleStatus.READY,
        moderationStatus: MediaModerationStatus.APPROVED,
      },
    },
    orderBy: { sortOrder: 'asc' },
    select: {
      id: true,
      sortOrder: true,
      isPrimary: true,
      altText: true,
      mediaAsset: { select: ENTITY_MEDIA_ASSET_SELECT },
    },
  },
} satisfies Prisma.ProductOfferSelect;

export type PublicOfferForShopRecord = Prisma.ProductOfferGetPayload<{
  select: typeof PUBLIC_OFFER_FOR_SHOP_SELECT;
}>;

export function toPublicShopOfferItem(
  record: PublicOfferForShopRecord,
  entityMediaService?: EntityMediaService,
): PublicShopOfferItem {
  const media: PublicMediaItem[] = entityMediaService
    ? record.media
        .map((m) => entityMediaService.toPublicMediaItem(m))
        .filter((m): m is PublicMediaItem => m !== null)
    : [];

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
    media,
  };
}

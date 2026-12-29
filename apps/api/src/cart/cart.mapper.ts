import {
  BrandStatus,
  CategoryStatus,
  ProductOfferStatus,
  ProductStatus,
  SellerStatus,
  ShopStatus,
  UserStatus,
} from '@prisma/client';
import {
  CART_PRICING_DISCLAIMER,
  type CartItemAvailabilityStatus,
  type CartItemResponse,
  type CartResponse,
  type PublicMediaItem,
  bigIntToMinorUnits,
} from '@revendo/contracts';
import type { EntityMediaService } from '../media/entity-media.service';
import type { CartItemWithOfferRecord, CartWithItemsRecord } from './cart.repository';

function evaluateItemAvailability(
  item: CartItemWithOfferRecord,
): {
  availabilityStatus: CartItemAvailabilityStatus;
  isAvailable: boolean;
  unavailableReason: string | null;
} {
  const offer = item.productOffer;
  const isOfferEligible =
    offer.status === ProductOfferStatus.ACTIVE &&
    offer.product.status === ProductStatus.ACTIVE &&
    offer.product.brand.status === BrandStatus.ACTIVE &&
    offer.product.category.status === CategoryStatus.ACTIVE &&
    offer.shop.status === ShopStatus.ACTIVE &&
    offer.sellerProfile.status === SellerStatus.APPROVED &&
    offer.sellerProfile.user.status === UserStatus.ACTIVE;

  if (!isOfferEligible) {
    return {
      availabilityStatus: 'OFFER_UNAVAILABLE',
      isAvailable: false,
      unavailableReason: 'This offer is no longer available.',
    };
  }

  if (offer.stockQuantity <= 0) {
    return {
      availabilityStatus: 'OUT_OF_STOCK',
      isAvailable: false,
      unavailableReason: 'This item is currently out of stock.',
    };
  }

  if (item.quantity > offer.stockQuantity) {
    return {
      availabilityStatus: 'INSUFFICIENT_STOCK',
      isAvailable: false,
      unavailableReason: `Only ${offer.stockQuantity} unit(s) currently available.`,
    };
  }

  return {
    availabilityStatus: 'AVAILABLE',
    isAvailable: true,
    unavailableReason: null,
  };
}

export function toCartItemResponse(
  item: CartItemWithOfferRecord,
  entityMediaService?: EntityMediaService,
): CartItemResponse {
  const offer = item.productOffer;
  const { availabilityStatus, isAvailable, unavailableReason } = evaluateItemAvailability(item);
  const lineSubtotalMinor = offer.priceMinor * BigInt(item.quantity);

  const primaryMedia = offer.media[0] ?? offer.product.media[0] ?? null;
  const image: PublicMediaItem | null =
    primaryMedia && entityMediaService
      ? entityMediaService.toPublicMediaItem(primaryMedia)
      : null;

  return {
    id: item.id,
    productOfferId: offer.id,
    quantity: item.quantity,
    unitPriceMinor: bigIntToMinorUnits(offer.priceMinor),
    lineSubtotalMinor: bigIntToMinorUnits(lineSubtotalMinor),
    currency: 'KES',
    availabilityStatus,
    isAvailable,
    unavailableReason,
    availableStock: Math.max(0, offer.stockQuantity),
    condition: offer.condition,
    vendorSku: offer.vendorSku,
    warrantyType: offer.warrantyType,
    warrantyDurationMonths: offer.warrantyDurationMonths,
    warrantyDescription: offer.warrantyDescription,
    returnPolicyType: offer.returnPolicyType,
    returnWindowDays: offer.returnWindowDays,
    returnPolicyDescription: offer.returnPolicyDescription,
    product: {
      id: offer.product.id,
      name: offer.product.name,
      slug: offer.product.slug,
      model: offer.product.model,
      brand: {
        id: offer.product.brand.id,
        name: offer.product.brand.name,
        slug: offer.product.brand.slug,
      },
    },
    shop: {
      id: offer.shop.id,
      name: offer.shop.name,
      slug: offer.shop.slug,
      county: offer.shop.county,
      town: offer.shop.town,
    },
    image,
    createdAt: item.createdAt.toISOString(),
    updatedAt: item.updatedAt.toISOString(),
  };
}

export function toCartResponse(
  cart: CartWithItemsRecord,
  entityMediaService?: EntityMediaService,
): CartResponse {
  const items = cart.items.map((item) => toCartItemResponse(item, entityMediaService));
  let totalQuantity = 0;
  let merchandiseSubtotal = 0n;
  let requiresAttention = false;

  for (let idx = 0; idx < cart.items.length; idx += 1) {
    const rawItem = cart.items[idx];
    const mappedItem = items[idx];
    totalQuantity += rawItem.quantity;
    if (mappedItem.isAvailable) {
      merchandiseSubtotal += rawItem.productOffer.priceMinor * BigInt(rawItem.quantity);
    } else {
      requiresAttention = true;
    }
  }

  return {
    id: cart.id,
    status: cart.status,
    currency: 'KES',
    itemCount: items.length,
    totalQuantity,
    merchandiseSubtotalMinor: bigIntToMinorUnits(merchandiseSubtotal),
    requiresAttention,
    pricingDisclaimer: CART_PRICING_DISCLAIMER,
    expiresAt: cart.expiresAt.toISOString(),
    createdAt: cart.createdAt.toISOString(),
    updatedAt: cart.updatedAt.toISOString(),
    items,
  };
}

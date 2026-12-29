import { CartStatus, UserStatus } from '@prisma/client';
import {
  CART_PRICING_DISCLAIMER,
  type CartItemActionRequired,
  type CartItemAvailabilityStatus,
  type CartItemResponse,
  type CartItemValidationStatus,
  type CartResponse,
  type CartValidationIssue,
  type CartValidationIssueCode,
  type PriceChangeDirection,
  type PublicMediaItem,
  bigIntToMinorUnits,
} from '@revendo/contracts';
import type { EntityMediaService } from '../media/entity-media.service';
import {
  evaluateOfferEligibility,
  type OfferIneligibilityReason,
} from '../offers/offers.visibility';
import type { CartItemWithOfferRecord, CartWithItemsRecord } from './cart.repository';

const INELIGIBILITY_MESSAGES: Record<OfferIneligibilityReason, string> = {
  OFFER_INACTIVE: 'This offer is no longer active.',
  PRODUCT_INACTIVE: 'This product is no longer available.',
  BRAND_INACTIVE: 'This product brand is currently unavailable.',
  CATEGORY_INACTIVE: 'This product category is currently unavailable.',
  SHOP_UNAVAILABLE: 'This shop is currently closed or suspended.',
  VENDOR_UNAVAILABLE: 'This vendor is temporarily unavailable.',
  VENDOR_ACCOUNT_INACTIVE: 'This vendor account is currently inactive.',
};

function determinePrimaryValidationStatus(
  isCartExpired: boolean,
  isBuyerInactive: boolean,
  ineligibilityReasons: OfferIneligibilityReason[],
  stockQuantity: number,
  requestedQuantity: number,
  priceChanged: boolean,
): CartItemValidationStatus {
  if (isCartExpired) {
    return 'CART_EXPIRED';
  }
  if (isBuyerInactive) {
    return 'VENDOR_UNAVAILABLE';
  }
  if (
    ineligibilityReasons.includes('PRODUCT_INACTIVE') ||
    ineligibilityReasons.includes('BRAND_INACTIVE') ||
    ineligibilityReasons.includes('CATEGORY_INACTIVE')
  ) {
    return 'PRODUCT_UNAVAILABLE';
  }
  if (
    ineligibilityReasons.includes('VENDOR_UNAVAILABLE') ||
    ineligibilityReasons.includes('VENDOR_ACCOUNT_INACTIVE')
  ) {
    return 'VENDOR_UNAVAILABLE';
  }
  if (ineligibilityReasons.includes('SHOP_UNAVAILABLE')) {
    return 'SHOP_UNAVAILABLE';
  }
  if (ineligibilityReasons.includes('OFFER_INACTIVE')) {
    return 'OFFER_UNAVAILABLE';
  }
  if (stockQuantity <= 0) {
    return 'OUT_OF_STOCK';
  }
  if (requestedQuantity > stockQuantity) {
    return 'INSUFFICIENT_STOCK';
  }
  if (priceChanged) {
    return 'PRICE_CHANGED';
  }
  return 'VALID';
}

function determineAvailabilityStatus(
  isCartExpired: boolean,
  isOfferEligible: boolean,
  stockQuantity: number,
  requestedQuantity: number,
): CartItemAvailabilityStatus {
  if (isCartExpired || !isOfferEligible) {
    return 'OFFER_UNAVAILABLE';
  }
  if (stockQuantity <= 0) {
    return 'OUT_OF_STOCK';
  }
  if (requestedQuantity > stockQuantity) {
    return 'INSUFFICIENT_STOCK';
  }
  return 'AVAILABLE';
}

function determineActionRequired(
  validationStatus: CartItemValidationStatus,
): CartItemActionRequired {
  switch (validationStatus) {
    case 'VALID':
      return 'NONE';
    case 'PRICE_CHANGED':
      return 'ACKNOWLEDGE_PRICE';
    case 'INSUFFICIENT_STOCK':
      return 'REDUCE_QUANTITY';
    case 'CART_EXPIRED':
    case 'OFFER_UNAVAILABLE':
    case 'PRODUCT_UNAVAILABLE':
    case 'VENDOR_UNAVAILABLE':
    case 'SHOP_UNAVAILABLE':
    case 'OUT_OF_STOCK':
      return 'REMOVE_ITEM';
  }
}

export function toCartItemResponse(
  item: CartItemWithOfferRecord,
  options: {
    entityMediaService?: EntityMediaService;
    isCartExpired?: boolean;
    isBuyerInactive?: boolean;
  } = {},
): CartItemResponse {
  const { entityMediaService, isCartExpired = false, isBuyerInactive = false } = options;
  const offer = item.productOffer;
  const eligibility = evaluateOfferEligibility(offer);
  const issues: CartValidationIssue[] = [];

  if (isCartExpired) {
    issues.push({
      code: 'CART_EXPIRED',
      message: 'This cart has expired. Please refresh or start a new cart.',
    });
  }

  for (const reason of eligibility.reasons) {
    issues.push({
      code: reason,
      message: INELIGIBILITY_MESSAGES[reason],
    });
  }

  const availableStock = Math.max(0, offer.stockQuantity - (offer.reservedQuantity ?? 0));

  if (availableStock <= 0) {
    issues.push({
      code: 'OUT_OF_STOCK',
      message: 'This item is currently out of stock.',
    });
  } else if (item.quantity > availableStock) {
    issues.push({
      code: 'INSUFFICIENT_STOCK',
      message: `Only ${availableStock} unit(s) currently available.`,
    });
  }

  const observedPriceMinor = item.observedUnitPriceMinor ?? offer.priceMinor;
  const currentPriceMinor = offer.priceMinor;
  const priceChanged = currentPriceMinor !== observedPriceMinor;
  const priceChangeDirection: PriceChangeDirection | null = priceChanged
    ? currentPriceMinor > observedPriceMinor
      ? 'INCREASED'
      : 'DECREASED'
    : null;

  if (priceChanged) {
    issues.push({
      code: priceChangeDirection === 'INCREASED' ? 'PRICE_INCREASED' : 'PRICE_DECREASED',
      message:
        priceChangeDirection === 'INCREASED'
          ? 'The price of this offer has increased since it was added. Acknowledge the new price to include it in your subtotal.'
          : 'The price of this offer has decreased since it was added. Acknowledge the updated price to include it in your subtotal.',
    });
  }

  const issueCodes: CartValidationIssueCode[] = issues.map((issue) => issue.code);
  const validationStatus = determinePrimaryValidationStatus(
    isCartExpired,
    isBuyerInactive,
    eligibility.reasons,
    availableStock,
    item.quantity,
    priceChanged,
  );
  const availabilityStatus = determineAvailabilityStatus(
    isCartExpired,
    eligibility.isEligible && !isBuyerInactive,
    availableStock,
    item.quantity,
  );
  const isAvailable = availabilityStatus === 'AVAILABLE';
  const isEligibleForCheckout = validationStatus === 'VALID';
  const actionRequired = determineActionRequired(validationStatus);
  const unavailableReason = issues[0]?.message ?? null;

  const lineSubtotalMinor = currentPriceMinor * BigInt(item.quantity);
  const primaryMedia = offer.media[0] ?? offer.product.media[0] ?? null;
  const image: PublicMediaItem | null =
    primaryMedia && entityMediaService
      ? entityMediaService.toPublicMediaItem(primaryMedia)
      : null;

  return {
    id: item.id,
    productOfferId: offer.id,
    quantity: item.quantity,
    unitPriceMinor: bigIntToMinorUnits(currentPriceMinor),
    observedUnitPriceMinor: bigIntToMinorUnits(observedPriceMinor),
    currentUnitPriceMinor: bigIntToMinorUnits(currentPriceMinor),
    priceChanged,
    previousUnitPriceMinor: priceChanged ? bigIntToMinorUnits(observedPriceMinor) : null,
    priceChangeDirection,
    requiresPriceAcknowledgement: priceChanged,
    priceObservedAt: item.priceObservedAt ? item.priceObservedAt.toISOString() : null,
    priceAcknowledgedAt: item.priceAcknowledgedAt ? item.priceAcknowledgedAt.toISOString() : null,
    lineSubtotalMinor: bigIntToMinorUnits(lineSubtotalMinor),
    currency: 'KES',
    availabilityStatus,
    validationStatus,
    issueCodes,
    issues,
    isAvailable,
    isEligibleForCheckout,
    actionRequired,
    unavailableReason,
    availableStock,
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
  now: Date = new Date(),
): CartResponse {
  const isCartExpired = cart.status === CartStatus.EXPIRED || cart.expiresAt <= now;
  const isBuyerInactive = Boolean(cart.user && cart.user.status !== UserStatus.ACTIVE);

  const items = cart.items.map((item) =>
    toCartItemResponse(item, {
      entityMediaService,
      isCartExpired,
      isBuyerInactive,
    }),
  );

  let totalQuantity = 0;
  let eligibleItemCount = 0;
  let excludedItemCount = 0;
  let actionRequiredItemCount = 0;
  let eligibleMerchandiseSubtotal = 0n;

  for (let idx = 0; idx < cart.items.length; idx += 1) {
    const rawItem = cart.items[idx];
    const mappedItem = items[idx];
    totalQuantity += rawItem.quantity;

    if (mappedItem.isEligibleForCheckout) {
      eligibleItemCount += 1;
      eligibleMerchandiseSubtotal += rawItem.productOffer.priceMinor * BigInt(rawItem.quantity);
    } else {
      excludedItemCount += 1;
    }

    if (mappedItem.actionRequired !== 'NONE') {
      actionRequiredItemCount += 1;
    }
  }

  const requiresBuyerAction =
    isCartExpired || isBuyerInactive || actionRequiredItemCount > 0 || excludedItemCount > 0;
  const eligibleSubtotalStr = bigIntToMinorUnits(eligibleMerchandiseSubtotal);

  return {
    id: cart.id,
    status: isCartExpired && cart.status === CartStatus.ACTIVE ? CartStatus.EXPIRED : cart.status,
    currency: 'KES',
    itemCount: items.length,
    totalQuantity,
    eligibleItemCount,
    excludedItemCount,
    actionRequiredItemCount,
    merchandiseSubtotalMinor: eligibleSubtotalStr,
    eligibleMerchandiseSubtotalMinor: eligibleSubtotalStr,
    requiresAttention: requiresBuyerAction,
    requiresBuyerAction,
    isCartValid: !requiresBuyerAction,
    validatedAt: now.toISOString(),
    pricingDisclaimer: CART_PRICING_DISCLAIMER,
    expiresAt: cart.expiresAt.toISOString(),
    createdAt: cart.createdAt.toISOString(),
    updatedAt: cart.updatedAt.toISOString(),
    items,
  };
}

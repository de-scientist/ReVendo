import { CheckoutQuoteStatus } from '@prisma/client';
import {
  CHECKOUT_QUOTE_DISCLAIMER,
  type CheckoutPolicyStatus,
  type CheckoutQuoteCommissionSnapshot,
  type CheckoutQuoteIssue,
  type CheckoutQuoteItemSnapshot,
  type CheckoutQuotePolicySnapshot,
  type CheckoutQuoteResponse,
  type CheckoutQuoteSummary,
  type CheckoutVendorCommercialPolicyStatus,
  type CheckoutVendorGroupSnapshot,
  bigIntToMinorUnits,
} from '@revendo/contracts';
import type { CheckoutQuoteFullRecord } from './checkout.repository';

function toIssuesArray(raw: unknown): CheckoutQuoteIssue[] {
  if (!Array.isArray(raw)) return [];
  return raw as CheckoutQuoteIssue[];
}

function toPolicySnapshot(raw: unknown): CheckoutQuotePolicySnapshot {
  const fallback: CheckoutQuotePolicySnapshot = {
    deliveryPolicyStatus: 'UNRESOLVED',
    taxPolicyStatus: 'UNRESOLVED',
    paymentFeePolicyStatus: 'PLATFORM_ABSORBED_EXPECTED',
    commissionApplyToDelivery: false,
    quoteTtlSeconds: 900,
    quoteTtlOwnerApproved: false,
  };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return fallback;
  }
  return { ...fallback, ...(raw as Partial<CheckoutQuotePolicySnapshot>) };
}

export function toCheckoutQuoteResponse(
  record: CheckoutQuoteFullRecord,
  now: Date = new Date(),
): CheckoutQuoteResponse {
  const isTimeExpired =
    record.status === CheckoutQuoteStatus.READY && record.expiresAt.getTime() <= now.getTime();
  const effectiveStatus = isTimeExpired ? CheckoutQuoteStatus.EXPIRED : record.status;

  const issues = [...toIssuesArray(record.issues)];
  if (effectiveStatus === CheckoutQuoteStatus.EXPIRED) {
    if (!issues.some((i) => i.code === 'QUOTE_EXPIRED')) {
      issues.unshift({
        code: 'QUOTE_EXPIRED',
        severity: 'BLOCKING',
        domain: 'LIFECYCLE',
        message: 'This pricing quote has expired. Refresh to generate a new authoritative quote.',
      });
    }
  } else if (effectiveStatus === CheckoutQuoteStatus.INVALIDATED) {
    if (!issues.some((i) => i.code === 'QUOTE_INVALIDATED')) {
      issues.unshift({
        code: 'QUOTE_INVALIDATED',
        severity: 'BLOCKING',
        domain: 'LIFECYCLE',
        message: record.invalidationReason ?? 'This quote is no longer valid. Refresh to generate a new quote.',
      });
    }
  } else if (effectiveStatus === CheckoutQuoteStatus.CANCELLED) {
    if (!issues.some((i) => i.code === 'QUOTE_CANCELLED')) {
      issues.unshift({
        code: 'QUOTE_CANCELLED',
        severity: 'BLOCKING',
        domain: 'LIFECYCLE',
        message: 'This quote was cancelled by the buyer.',
      });
    }
  } else if (effectiveStatus === CheckoutQuoteStatus.SUPERSEDED) {
    if (!issues.some((i) => i.code === 'QUOTE_SUPERSEDED')) {
      issues.unshift({
        code: 'QUOTE_SUPERSEDED',
        severity: 'INFO',
        domain: 'LIFECYCLE',
        message: 'This quote has been superseded by a newer quote.',
      });
    }
  }

  const vendorGroups: CheckoutVendorGroupSnapshot[] = record.vendorGroups.map((group) => {
    const items: CheckoutQuoteItemSnapshot[] = group.items.map((item) => {
      const commissionSnapshot: CheckoutQuoteCommissionSnapshot | null = item.commissionSnapshot
        ? {
            commissionRuleId: item.commissionSnapshot.commissionRuleId,
            ruleScope: item.commissionSnapshot.ruleScope,
            ruleVersion: item.commissionSnapshot.ruleVersion,
            rateBps: item.commissionSnapshot.rateBps,
            fixedFeeMinor: bigIntToMinorUnits(item.commissionSnapshot.fixedFeeMinor),
            applyToDelivery: item.commissionSnapshot.applyToDelivery,
            baseAmountMinor: bigIntToMinorUnits(item.commissionSnapshot.baseAmountMinor),
            commissionMinor: bigIntToMinorUnits(item.commissionSnapshot.commissionMinor),
            vendorProceedsMinor: bigIntToMinorUnits(item.commissionSnapshot.vendorProceedsMinor),
            currency: 'KES',
            roundingMode: 'HALF_UP',
            calculatedAt: item.commissionSnapshot.calculatedAt.toISOString(),
          }
        : null;

      return {
        id: item.id,
        cartItemId: item.cartItemId,
        productId: item.productId,
        productOfferId: item.productOfferId,
        shopId: item.shopId,
        sellerProfileId: item.sellerProfileId,
        categoryId: item.categoryId,
        productName: item.productName,
        productSlug: item.productSlug,
        productModel: item.productModel,
        brandName: item.brandName,
        shopName: item.shopName,
        vendorSku: item.vendorSku,
        condition: item.condition,
        warrantyType: item.warrantyType,
        warrantyDurationMonths: item.warrantyDurationMonths,
        returnPolicyType: item.returnPolicyType,
        returnWindowDays: item.returnWindowDays,
        quantity: item.quantity,
        unitPriceMinor: bigIntToMinorUnits(item.unitPriceMinor),
        lineSubtotalMinor: bigIntToMinorUnits(item.lineSubtotalMinor),
        currency: 'KES',
        priceObservedAt: item.priceObservedAt.toISOString(),
        priceAcknowledgedAt: item.priceAcknowledgedAt
          ? item.priceAcknowledgedAt.toISOString()
          : null,
        availableStockAtQuote: item.availableStockAtQuote,
        commissionSnapshot,
      };
    });

    return {
      id: group.id,
      shopId: group.shopId,
      sellerProfileId: group.sellerProfileId,
      shopName: group.shopName,
      shopSlug: group.shopSlug,
      shopCounty: group.shopCounty,
      shopTown: group.shopTown,
      currency: 'KES',
      itemCount: group.itemCount,
      totalQuantity: group.totalQuantity,
      merchandiseSubtotalMinor: bigIntToMinorUnits(group.merchandiseSubtotalMinor),
      deliveryFeeMinor:
        group.deliveryFeeMinor !== null ? bigIntToMinorUnits(group.deliveryFeeMinor) : null,
      deliveryPolicyStatus: group.deliveryPolicyStatus as CheckoutPolicyStatus,
      commercialPolicyStatus:
        group.commercialPolicyStatus as CheckoutVendorCommercialPolicyStatus,
      estimatedCommissionMinor:
        group.estimatedCommissionMinor !== null
          ? bigIntToMinorUnits(group.estimatedCommissionMinor)
          : null,
      estimatedVendorProceedsMinor:
        group.estimatedVendorProceedsMinor !== null
          ? bigIntToMinorUnits(group.estimatedVendorProceedsMinor)
          : null,
      items,
    };
  });

  const canRefresh =
    effectiveStatus === CheckoutQuoteStatus.READY ||
    effectiveStatus === CheckoutQuoteStatus.EXPIRED ||
    effectiveStatus === CheckoutQuoteStatus.INVALIDATED;
  const canCancel = effectiveStatus === CheckoutQuoteStatus.READY;

  return {
    id: record.id,
    quoteNumber: record.quoteNumber,
    cartId: record.cartId,
    status: effectiveStatus,
    supersedesQuoteId: record.supersedesQuoteId,
    supersededByQuoteId: record.supersededByQuote?.id ?? null,
    currency: 'KES',
    itemCount: record.itemCount,
    totalQuantity: record.totalQuantity,
    vendorGroupCount: record.vendorGroupCount,
    merchandiseSubtotalMinor: bigIntToMinorUnits(record.merchandiseSubtotalMinor),
    deliveryTotalMinor:
      record.deliveryTotalMinor !== null ? bigIntToMinorUnits(record.deliveryTotalMinor) : null,
    taxTotalMinor:
      record.taxTotalMinor !== null ? bigIntToMinorUnits(record.taxTotalMinor) : null,
    paymentFeeMinor:
      record.paymentFeeMinor !== null ? bigIntToMinorUnits(record.paymentFeeMinor) : null,
    grandTotalMinor:
      record.grandTotalMinor !== null ? bigIntToMinorUnits(record.grandTotalMinor) : null,
    estimatedCommissionTotalMinor:
      record.estimatedCommissionTotalMinor !== null
        ? bigIntToMinorUnits(record.estimatedCommissionTotalMinor)
        : null,
    estimatedVendorProceedsTotalMinor:
      record.estimatedVendorProceedsTotalMinor !== null
        ? bigIntToMinorUnits(record.estimatedVendorProceedsTotalMinor)
        : null,
    readiness: {
      pricingReady: record.pricingReady && effectiveStatus === CheckoutQuoteStatus.READY,
      deliveryPricingReady: record.deliveryPricingReady,
      taxPricingReady: record.taxPricingReady,
      paymentMethodReady: record.paymentMethodReady,
      commissionReady: record.commissionReady,
      readyForOrderCreation:
        record.readyForOrderCreation && effectiveStatus === CheckoutQuoteStatus.READY,
    },
    policySnapshot: toPolicySnapshot(record.policySnapshot),
    vendorGroups,
    issues,
    canRefresh,
    canCancel,
    reservesStock: false,
    createsOrder: false,
    pricingDisclaimer: CHECKOUT_QUOTE_DISCLAIMER,
    createdAt: record.createdAt.toISOString(),
    expiresAt: record.expiresAt.toISOString(),
    invalidatedAt: record.invalidatedAt ? record.invalidatedAt.toISOString() : null,
    invalidationReason: record.invalidationReason,
    cancelledAt: record.cancelledAt ? record.cancelledAt.toISOString() : null,
  };
}

export function toCheckoutQuoteSummary(
  row: {
    id: string;
    quoteNumber: string;
    cartId: string;
    status: CheckoutQuoteStatus;
    currency: string;
    itemCount: number;
    totalQuantity: number;
    vendorGroupCount: number;
    merchandiseSubtotalMinor: bigint;
    readyForOrderCreation: boolean;
    createdAt: Date;
    expiresAt: Date;
  },
  now: Date = new Date(),
): CheckoutQuoteSummary {
  const effectiveStatus =
    row.status === CheckoutQuoteStatus.READY && row.expiresAt.getTime() <= now.getTime()
      ? CheckoutQuoteStatus.EXPIRED
      : row.status;

  return {
    id: row.id,
    quoteNumber: row.quoteNumber,
    cartId: row.cartId,
    status: effectiveStatus,
    currency: 'KES',
    itemCount: row.itemCount,
    totalQuantity: row.totalQuantity,
    vendorGroupCount: row.vendorGroupCount,
    merchandiseSubtotalMinor: bigIntToMinorUnits(row.merchandiseSubtotalMinor),
    readyForOrderCreation:
      row.readyForOrderCreation && effectiveStatus === CheckoutQuoteStatus.READY,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
  };
}

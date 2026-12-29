import { Inject, Injectable } from '@nestjs/common';
import {
  FulfillmentStatus,
  ReturnPolicyScope,
  ReturnPolicyType,
  VendorOrderStatus,
} from '@prisma/client';
import {
  type ReturnEligibilityItem,
  bigIntToMinorUnits,
} from '@revendo/contracts';
import { APP_ENV } from '../config/app-config.module';
import type { AppEnv } from '../config/env';
import { PrismaService } from '../database/prisma.service';
import { ACTIVE_RETURN_QUANTITY_STATUSES } from './returns.state-machine';

const ELIGIBLE_FULFILLMENT_STATUSES = new Set<FulfillmentStatus>([
  FulfillmentStatus.DELIVERED,
  FulfillmentStatus.COLLECTED,
  FulfillmentStatus.COMPLETED,
]);

const ELIGIBLE_ORDER_STATUSES = new Set<VendorOrderStatus>([
  VendorOrderStatus.PAID,
  VendorOrderStatus.PROCESSING,
  VendorOrderStatus.COMPLETED,
  VendorOrderStatus.DISPUTED,
]);

/**
 * Policy precedence (highest to lowest):
 * 1. PRODUCT_OFFER ReturnPolicy
 * 2. CATEGORY ReturnPolicy
 * 3. VENDOR ReturnPolicy
 * 4. GLOBAL_DEFAULT ReturnPolicy
 * 5. OrderItem immutable snapshot + provisional unapproved default (REVIEW_REQUIRED if ambiguous)
 */
@Injectable()
export class ReturnPolicyService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  async evaluateOrderItemEligibility(params: {
    vendorOrder: {
      id: string;
      status: VendorOrderStatus;
      sellerProfileId: string;
      fulfillment: {
        status: FulfillmentStatus;
        deliveredAt: Date | null;
        collectedAt: Date | null;
        buyerConfirmedAt: Date | null;
      } | null;
    };
    orderItems: Array<{
      id: string;
      productOfferId: string;
      productId: string;
      categoryId: string;
      productName: string;
      vendorSku: string;
      quantity: number;
      unitPriceMinor: bigint;
      currency: string;
      returnPolicyType: ReturnPolicyType;
      returnWindowDays: number | null;
    }>;
    now?: Date;
  }): Promise<ReturnEligibilityItem[]> {
    const now = params.now ?? new Date();
    const { vendorOrder, orderItems } = params;

    // Fetch active configured ReturnPolicy records applicable to these items
    const offerIds = [...new Set(orderItems.map((i) => i.productOfferId))];
    const categoryIds = [...new Set(orderItems.map((i) => i.categoryId))];

    const policies = await this.prisma.returnPolicy.findMany({
      where: {
        isActive: true,
        effectiveFrom: { lte: now },
        OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
        AND: [
          {
            OR: [
              { scope: ReturnPolicyScope.PRODUCT_OFFER, productOfferId: { in: offerIds } },
              { scope: ReturnPolicyScope.CATEGORY, categoryId: { in: categoryIds } },
              { scope: ReturnPolicyScope.VENDOR, sellerProfileId: vendorOrder.sellerProfileId },
              { scope: ReturnPolicyScope.GLOBAL_DEFAULT },
            ],
          },
        ],
      },
      orderBy: [{ priority: 'desc' }, { version: 'desc' }, { createdAt: 'desc' }],
    });

    // Existing return quantities per orderItemId
    const existingReturnItems = await this.prisma.returnItem.findMany({
      where: {
        orderItemId: { in: orderItems.map((i) => i.id) },
        returnRequest: {
          status: { in: ACTIVE_RETURN_QUANTITY_STATUSES },
        },
      },
      select: {
        orderItemId: true,
        requestedQuantity: true,
        authorizedQuantity: true,
        returnRequest: { select: { status: true } },
      },
    });

    const requestedByOrderItem = new Map<string, number>();
    for (const ri of existingReturnItems) {
      const usedQty =
        ri.returnRequest.status === 'SUBMITTED' ||
        ri.returnRequest.status === 'UNDER_REVIEW' ||
        ri.returnRequest.status === 'INFO_REQUESTED'
          ? ri.requestedQuantity
          : ri.authorizedQuantity > 0
            ? ri.authorizedQuantity
            : ri.requestedQuantity;
      requestedByOrderItem.set(
        ri.orderItemId,
        (requestedByOrderItem.get(ri.orderItemId) ?? 0) + usedQty,
      );
    }

    // Authoritative handover timestamp is deliveredAt or collectedAt (NOT buyerConfirmedAt).
    const authoritativeHandoverAt =
      vendorOrder.fulfillment?.deliveredAt ??
      vendorOrder.fulfillment?.collectedAt ??
      null;

    return orderItems.map((item) => {
      const reasons: string[] = [];
      let requiresAdminReview = false;

      const alreadyRequestedQuantity = requestedByOrderItem.get(item.id) ?? 0;
      const remainingEligibleQuantity = Math.max(0, item.quantity - alreadyRequestedQuantity);

      if (!ELIGIBLE_ORDER_STATUSES.has(vendorOrder.status)) {
        reasons.push(`Order status ${vendorOrder.status} is not eligible for returns.`);
      }

      if (
        !vendorOrder.fulfillment ||
        !ELIGIBLE_FULFILLMENT_STATUSES.has(vendorOrder.fulfillment.status) ||
        !authoritativeHandoverAt
      ) {
        reasons.push(
          'Goods must be delivered or collected before a return request can be submitted.',
        );
      }

      if (remainingEligibleQuantity <= 0) {
        reasons.push('All purchased units for this item already have active or completed returns.');
      }

      // Policy precedence resolution
      const matchedPolicy =
        policies.find(
          (p) =>
            p.scope === ReturnPolicyScope.PRODUCT_OFFER &&
            p.productOfferId === item.productOfferId,
        ) ??
        policies.find(
          (p) =>
            p.scope === ReturnPolicyScope.CATEGORY && p.categoryId === item.categoryId,
        ) ??
        policies.find(
          (p) =>
            p.scope === ReturnPolicyScope.VENDOR &&
            p.sellerProfileId === vendorOrder.sellerProfileId,
        ) ??
        policies.find((p) => p.scope === ReturnPolicyScope.GLOBAL_DEFAULT) ??
        null;

      const policySource = matchedPolicy
        ? `${matchedPolicy.scope}:${matchedPolicy.id}`
        : `ORDER_ITEM_SNAPSHOT:${item.returnPolicyType}`;
      const isApprovedPolicy = matchedPolicy?.isApprovedPolicy ?? false;

      if (item.returnPolicyType === ReturnPolicyType.NOT_ACCEPTED) {
        reasons.push('Offer snapshot marks this item as non-returnable.');
      } else if (matchedPolicy && !matchedPolicy.isReturnable) {
        reasons.push('Applicable return policy marks this item as non-returnable.');
      }

      if (item.returnPolicyType === ReturnPolicyType.CONDITIONAL) {
        requiresAdminReview = true;
        reasons.push('Item has a conditional return policy requiring explicit review.');
      }

      const effectiveWindowDays =
        matchedPolicy?.returnWindowDays ??
        item.returnWindowDays ??
        this.env.RETURN_DEFAULT_WINDOW_DAYS;

      if (!matchedPolicy && item.returnWindowDays === null) {
        requiresAdminReview = true;
        reasons.push(
          `Return window uses provisional unapproved default (${effectiveWindowDays} days); requires review.`,
        );
      }

      let windowExpiresAt: Date | null = null;
      if (authoritativeHandoverAt && effectiveWindowDays !== null) {
        windowExpiresAt = new Date(
          authoritativeHandoverAt.getTime() + effectiveWindowDays * 24 * 60 * 60 * 1000,
        );
        if (now > windowExpiresAt) {
          reasons.push('Return window has expired based on authoritative handover timestamp.');
        }
      }

      const hardBlock =
        !ELIGIBLE_ORDER_STATUSES.has(vendorOrder.status) ||
        !vendorOrder.fulfillment ||
        !ELIGIBLE_FULFILLMENT_STATUSES.has(vendorOrder.fulfillment.status) ||
        !authoritativeHandoverAt ||
        remainingEligibleQuantity <= 0 ||
        item.returnPolicyType === ReturnPolicyType.NOT_ACCEPTED ||
        (matchedPolicy !== null && !matchedPolicy.isReturnable) ||
        (windowExpiresAt !== null && now > windowExpiresAt);

      const eligibilityStatus = hardBlock
        ? 'INELIGIBLE'
        : requiresAdminReview
          ? 'REVIEW_REQUIRED'
          : 'ELIGIBLE';

      return {
        orderItemId: item.id,
        productOfferId: item.productOfferId,
        productId: item.productId,
        productName: item.productName,
        vendorSku: item.vendorSku,
        purchasedQuantity: item.quantity,
        alreadyRequestedQuantity,
        remainingEligibleQuantity,
        eligible: !hardBlock,
        requiresAdminReview,
        eligibilityStatus,
        reasons,
        policySource,
        isApprovedPolicy,
        returnWindowDays: effectiveWindowDays,
        windowExpiresAt: windowExpiresAt ? windowExpiresAt.toISOString() : null,
        authoritativeHandoverAt: authoritativeHandoverAt
          ? authoritativeHandoverAt.toISOString()
          : null,
        unitPriceMinor: bigIntToMinorUnits(item.unitPriceMinor),
        currency: item.currency as 'KES',
      };
    });
  }
}

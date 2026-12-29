import { CheckoutGroupStatus, VendorOrderStatus } from '@prisma/client';
import {
  type BuyerVendorOrderResponse,
  type CheckoutGroupDetail,
  type CheckoutGroupPolicySnapshot,
  type CheckoutGroupSummary,
  type InventoryReservationSummary,
  type OrderCommissionSnapshot,
  type OrderItemSnapshot,
  ORDER_PAYMENT_UNPROCESSED_NOTICE,
  type VendorOrderDetail,
  bigIntToMinorUnits,
} from '@revendo/contracts';
import type {
  CheckoutGroupFullRecord,
  CheckoutGroupSummaryRecord,
  VendorOrderFullRecord,
} from './orders.repository';

function toReservationSummary(
  res: VendorOrderFullRecord['items'][number]['reservation'],
): InventoryReservationSummary | null {
  if (!res) return null;
  return {
    id: res.id,
    reservationRef: res.reservationRef,
    productOfferId: res.productOfferId,
    quantity: res.quantity,
    status: res.status,
    expiresAt: res.expiresAt.toISOString(),
    committedAt: res.committedAt ? res.committedAt.toISOString() : null,
    releasedAt: res.releasedAt ? res.releasedAt.toISOString() : null,
    expiredAt: res.expiredAt ? res.expiredAt.toISOString() : null,
    consumedAt: res.consumedAt ? res.consumedAt.toISOString() : null,
    releaseReason: res.releaseReason ?? null,
  };
}

function toOrderCommissionSnapshot(
  snap: VendorOrderFullRecord['items'][number]['commissionSnapshot'],
): OrderCommissionSnapshot | null {
  if (!snap) return null;
  return {
    commissionRuleId: snap.commissionRuleId,
    ruleScope: snap.ruleScope,
    ruleVersion: snap.ruleVersion,
    rateBps: snap.rateBps,
    fixedFeeMinor: bigIntToMinorUnits(snap.fixedFeeMinor),
    applyToDelivery: snap.applyToDelivery,
    baseAmountMinor: bigIntToMinorUnits(snap.baseAmountMinor),
    commissionMinor: bigIntToMinorUnits(snap.commissionMinor),
    vendorProceedsMinor: bigIntToMinorUnits(snap.vendorProceedsMinor),
    currency: 'KES',
    roundingMode: 'HALF_UP',
    calculatedAt: snap.calculatedAt.toISOString(),
  };
}

function toOrderItemSnapshot(item: VendorOrderFullRecord['items'][number]): OrderItemSnapshot {
  return {
    id: item.id,
    sourceQuoteItemId: item.sourceQuoteItemId ?? null,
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
    warrantyDurationMonths: item.warrantyDurationMonths ?? null,
    returnPolicyType: item.returnPolicyType,
    returnWindowDays: item.returnWindowDays ?? null,
    quantity: item.quantity,
    unitPriceMinor: bigIntToMinorUnits(item.unitPriceMinor),
    lineSubtotalMinor: bigIntToMinorUnits(item.lineSubtotalMinor),
    currency: 'KES',
    commissionSnapshot: toOrderCommissionSnapshot(item.commissionSnapshot),
    reservation: toReservationSummary(item.reservation),
  };
}

export function toVendorOrderDetail(vo: VendorOrderFullRecord): VendorOrderDetail {
  return {
    id: vo.id,
    vendorOrderNumber: vo.vendorOrderNumber,
    checkoutGroupId: vo.checkoutGroupId,
    sellerProfileId: vo.sellerProfileId,
    shopId: vo.shopId,
    shopName: vo.shopName,
    shopSlug: vo.shopSlug,
    shopCounty: vo.shopCounty ?? null,
    shopTown: vo.shopTown ?? null,
    status: vo.status,
    currency: 'KES',
    itemCount: vo.itemCount,
    totalQuantity: vo.totalQuantity,
    merchandiseSubtotalMinor: bigIntToMinorUnits(vo.merchandiseSubtotalMinor),
    deliveryFeeMinor: vo.deliveryFeeMinor !== null ? bigIntToMinorUnits(vo.deliveryFeeMinor) : null,
    commissionTotalMinor: bigIntToMinorUnits(vo.commissionTotalMinor),
    vendorProceedsTotalMinor: bigIntToMinorUnits(vo.vendorProceedsTotalMinor),
    canCancel: vo.status === VendorOrderStatus.AWAITING_PAYMENT,
    reservationExpiresAt: vo.reservationExpiresAt.toISOString(),
    cancelledAt: vo.cancelledAt ? vo.cancelledAt.toISOString() : null,
    cancellationReason: vo.cancellationReason ?? null,
    expiredAt: vo.expiredAt ? vo.expiredAt.toISOString() : null,
    createdAt: vo.createdAt.toISOString(),
    updatedAt: vo.updatedAt.toISOString(),
    fulfillmentSummary: vo.fulfillment
      ? {
          id: vo.fulfillment.id,
          fulfillmentNumber: vo.fulfillment.fulfillmentNumber,
          method: vo.fulfillment.method,
          status: vo.fulfillment.status,
          trackingReference: vo.fulfillment.trackingReference ?? null,
          inventoryConsumed: vo.fulfillment.inventoryConsumedAt !== null,
          updatedAt: vo.fulfillment.updatedAt.toISOString(),
        }
      : null,
    items: vo.items.map(toOrderItemSnapshot),
  };
}

export function toCheckoutGroupDetail(group: CheckoutGroupFullRecord): CheckoutGroupDetail {
  const policySnapshot = group.policySnapshot as unknown as CheckoutGroupPolicySnapshot;
  return {
    id: group.id,
    orderNumber: group.orderNumber,
    sourceQuoteId: group.sourceQuoteId,
    status: group.status,
    currency: 'KES',
    itemCount: group.itemCount,
    totalQuantity: group.totalQuantity,
    vendorOrderCount: group.vendorOrderCount,
    merchandiseSubtotalMinor: bigIntToMinorUnits(group.merchandiseSubtotalMinor),
    deliveryTotalMinor:
      group.deliveryTotalMinor !== null ? bigIntToMinorUnits(group.deliveryTotalMinor) : null,
    taxTotalMinor: group.taxTotalMinor !== null ? bigIntToMinorUnits(group.taxTotalMinor) : null,
    paymentFeeMinor:
      group.paymentFeeMinor !== null ? bigIntToMinorUnits(group.paymentFeeMinor) : null,
    grandTotalMinor:
      group.grandTotalMinor !== null ? bigIntToMinorUnits(group.grandTotalMinor) : null,
    paymentStatus: 'UNPAID',
    paymentProcessed: false,
    paymentNotice: ORDER_PAYMENT_UNPROCESSED_NOTICE,
    canCancel: group.status === CheckoutGroupStatus.AWAITING_PAYMENT,
    policySnapshot,
    reservationExpiresAt: group.reservationExpiresAt.toISOString(),
    cancelledAt: group.cancelledAt ? group.cancelledAt.toISOString() : null,
    cancellationReason: group.cancellationReason ?? null,
    expiredAt: group.expiredAt ? group.expiredAt.toISOString() : null,
    createdAt: group.createdAt.toISOString(),
    updatedAt: group.updatedAt.toISOString(),
    vendorOrders: group.vendorOrders.map(toVendorOrderDetail),
  };
}

export function toCheckoutGroupSummary(group: CheckoutGroupSummaryRecord): CheckoutGroupSummary {
  return {
    id: group.id,
    orderNumber: group.orderNumber,
    sourceQuoteId: group.sourceQuoteId,
    status: group.status,
    currency: 'KES',
    itemCount: group.itemCount,
    totalQuantity: group.totalQuantity,
    vendorOrderCount: group.vendorOrderCount,
    merchandiseSubtotalMinor: bigIntToMinorUnits(group.merchandiseSubtotalMinor),
    paymentStatus: 'UNPAID',
    reservationExpiresAt: group.reservationExpiresAt.toISOString(),
    createdAt: group.createdAt.toISOString(),
  };
}

export function toBuyerVendorOrderResponse(
  vo: VendorOrderFullRecord & {
    checkoutGroup: { id: string; orderNumber: string; status: CheckoutGroupStatus };
  },
): BuyerVendorOrderResponse {
  return {
    checkoutGroupId: vo.checkoutGroup.id,
    checkoutGroupOrderNumber: vo.checkoutGroup.orderNumber,
    checkoutGroupStatus: vo.checkoutGroup.status,
    paymentStatus: 'UNPAID',
    paymentProcessed: false,
    paymentNotice: ORDER_PAYMENT_UNPROCESSED_NOTICE,
    vendorOrder: toVendorOrderDetail(vo),
  };
}

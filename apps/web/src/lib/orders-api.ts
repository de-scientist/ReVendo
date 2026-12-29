'use client';

import type {
  BuyerVendorOrderResponse,
  CheckoutGroupDetail,
  CheckoutGroupListResponse,
  CheckoutGroupStatus,
  VendorOrderStatus,
  VendorPortalOrderListResponse,
} from '@revendo/contracts';
import { browserApi, buildQs } from './browser-api';

export async function convertQuoteToOrderClient(
  quoteId: string,
  idempotencyKey?: string,
): Promise<CheckoutGroupDetail> {
  return browserApi<CheckoutGroupDetail>(
    `/checkout/quotes/${encodeURIComponent(quoteId)}/convert`,
    {
      method: 'POST',
      body: {},
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
    },
  );
}

export async function listBuyerOrdersClient(
  page = 1,
  pageSize = 20,
  status?: CheckoutGroupStatus,
): Promise<CheckoutGroupListResponse> {
  return browserApi<CheckoutGroupListResponse>(
    `/orders${buildQs({ page, pageSize, status })}`,
    { method: 'GET' },
  );
}

export async function fetchCheckoutGroupClient(
  checkoutGroupId: string,
): Promise<CheckoutGroupDetail> {
  return browserApi<CheckoutGroupDetail>(
    `/orders/groups/${encodeURIComponent(checkoutGroupId)}`,
    { method: 'GET' },
  );
}

export async function cancelCheckoutGroupClient(
  checkoutGroupId: string,
  reason?: string,
): Promise<CheckoutGroupDetail> {
  return browserApi<CheckoutGroupDetail>(
    `/orders/groups/${encodeURIComponent(checkoutGroupId)}/cancel`,
    {
      method: 'POST',
      body: reason ? { reason } : {},
    },
  );
}

export async function cancelVendorOrderClient(
  orderId: string,
  reason?: string,
): Promise<BuyerVendorOrderResponse> {
  return browserApi<BuyerVendorOrderResponse>(
    `/orders/${encodeURIComponent(orderId)}/cancel`,
    {
      method: 'POST',
      body: reason ? { reason } : {},
    },
  );
}

export async function listVendorOrdersClient(
  page = 1,
  pageSize = 20,
  status?: VendorOrderStatus,
): Promise<VendorPortalOrderListResponse> {
  return browserApi<VendorPortalOrderListResponse>(
    `/vendors/me/orders${buildQs({ page, pageSize, status })}`,
    { method: 'GET' },
  );
}

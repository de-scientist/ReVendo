'use client';

import type {
  CheckoutQuoteListResponse,
  CheckoutQuoteResponse,
} from '@revendo/contracts';
import { browserApi } from './browser-api';

export async function createCheckoutQuoteClient(
  cartId?: string,
  idempotencyKey?: string,
): Promise<CheckoutQuoteResponse> {
  return browserApi<CheckoutQuoteResponse>('/checkout/quotes', {
    method: 'POST',
    body: cartId ? { cartId } : {},
    headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
  });
}

export async function fetchCheckoutQuoteClient(
  quoteId: string,
): Promise<CheckoutQuoteResponse> {
  return browserApi<CheckoutQuoteResponse>(
    `/checkout/quotes/${encodeURIComponent(quoteId)}`,
    { method: 'GET' },
  );
}

export async function listCheckoutQuotesClient(
  page = 1,
  pageSize = 10,
): Promise<CheckoutQuoteListResponse> {
  return browserApi<CheckoutQuoteListResponse>(
    `/checkout/quotes?page=${page}&pageSize=${pageSize}`,
    { method: 'GET' },
  );
}

export async function refreshCheckoutQuoteClient(
  quoteId: string,
  idempotencyKey?: string,
): Promise<CheckoutQuoteResponse> {
  return browserApi<CheckoutQuoteResponse>(
    `/checkout/quotes/${encodeURIComponent(quoteId)}/refresh`,
    {
      method: 'POST',
      body: {},
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
    },
  );
}

export async function cancelCheckoutQuoteClient(
  quoteId: string,
  reason?: string,
): Promise<CheckoutQuoteResponse> {
  return browserApi<CheckoutQuoteResponse>(
    `/checkout/quotes/${encodeURIComponent(quoteId)}/cancel`,
    {
      method: 'POST',
      body: reason ? { reason } : {},
    },
  );
}

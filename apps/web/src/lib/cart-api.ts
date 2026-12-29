'use client';

import type {
  AcknowledgeCartItemPriceResponse,
  CartResponse,
  CartValidationResponse,
} from '@revendo/contracts';
import { browserApi } from './browser-api';

export const CART_UPDATED_EVENT = 'revendo:cart-updated';

export interface CartUpdatedDetail {
  itemCount: number;
  totalQuantity: number;
}

export function notifyCartUpdated(cart: Pick<CartResponse, 'itemCount' | 'totalQuantity'>): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<CartUpdatedDetail>(CART_UPDATED_EVENT, {
      detail: {
        itemCount: cart.itemCount,
        totalQuantity: cart.totalQuantity,
      },
    }),
  );
}

export async function fetchCartClient(): Promise<CartResponse> {
  const cart = await browserApi<CartResponse>('/cart', { method: 'GET' });
  notifyCartUpdated(cart);
  return cart;
}

export async function validateCartClient(): Promise<CartValidationResponse> {
  const cart = await browserApi<CartValidationResponse>('/cart/validate', {
    method: 'POST',
    body: {},
  });
  notifyCartUpdated(cart);
  return cart;
}

export async function addToCartClient(
  productOfferId: string,
  quantity = 1,
): Promise<CartResponse> {
  const cart = await browserApi<CartResponse>('/cart/items', {
    method: 'POST',
    body: { productOfferId, quantity },
  });
  notifyCartUpdated(cart);
  return cart;
}

export async function updateCartItemClient(
  itemId: string,
  quantity: number,
): Promise<CartResponse> {
  const cart = await browserApi<CartResponse>(`/cart/items/${encodeURIComponent(itemId)}`, {
    method: 'PATCH',
    body: { quantity },
  });
  notifyCartUpdated(cart);
  return cart;
}

export async function acknowledgeCartItemPriceClient(
  itemId: string,
  expectedUnitPriceMinor?: string,
): Promise<AcknowledgeCartItemPriceResponse> {
  const cart = await browserApi<AcknowledgeCartItemPriceResponse>(
    `/cart/items/${encodeURIComponent(itemId)}/acknowledge-price`,
    {
      method: 'POST',
      body: expectedUnitPriceMinor ? { expectedUnitPriceMinor } : {},
    },
  );
  notifyCartUpdated(cart);
  return cart;
}

export async function removeCartItemClient(itemId: string): Promise<CartResponse> {
  const cart = await browserApi<CartResponse>(`/cart/items/${encodeURIComponent(itemId)}`, {
    method: 'DELETE',
  });
  notifyCartUpdated(cart);
  return cart;
}

export async function clearCartClient(): Promise<CartResponse> {
  const cart = await browserApi<CartResponse>('/cart/items', {
    method: 'DELETE',
  });
  notifyCartUpdated(cart);
  return cart;
}

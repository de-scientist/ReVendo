'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useState } from 'react';
import { MAX_CART_ITEM_QUANTITY, type CartItemResponse, type CartResponse } from '@revendo/contracts';
import { BrowserApiError } from '../lib/browser-api';
import {
  clearCartClient,
  fetchCartClient,
  notifyCartUpdated,
  removeCartItemClient,
  updateCartItemClient,
} from '../lib/cart-api';
import {
  formatConditionLabel,
  formatKes,
  formatReturnPolicy,
  formatWarranty,
} from '../lib/format';
import { ConfirmDialog } from './ui/ConfirmDialog';

function availabilityLabel(item: CartItemResponse): string {
  switch (item.availabilityStatus) {
    case 'AVAILABLE':
      return `In stock (${item.availableStock} available)`;
    case 'OUT_OF_STOCK':
      return 'Out of stock';
    case 'INSUFFICIENT_STOCK':
      return `Only ${item.availableStock} available`;
    case 'OFFER_UNAVAILABLE':
      return 'Offer unavailable';
  }
}

export function CartView({
  initialCart,
  initialError = null,
}: {
  initialCart: CartResponse | null;
  initialError?: string | null;
}) {
  const [cart, setCart] = useState<CartResponse | null>(initialCart);
  const [loading, setLoading] = useState(false);
  const [mutatingItemId, setMutatingItemId] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [error, setError] = useState<string | null>(initialError);
  const [feedback, setFeedback] = useState<string | null>(null);

  const isBusy = loading || clearing || mutatingItemId !== null;

  async function handleRetry() {
    if (isBusy) return;
    setLoading(true);
    setError(null);
    try {
      const refreshed = await fetchCartClient();
      setCart(refreshed);
    } catch (err) {
      setError(
        err instanceof BrowserApiError ? err.message : 'Unable to load your cart right now.',
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleQuantityChange(item: CartItemResponse, nextQuantity: number) {
    if (isBusy) return;
    const maxAllowed = Math.min(item.availableStock, MAX_CART_ITEM_QUANTITY);
    if (nextQuantity < 1 || nextQuantity > maxAllowed) return;

    setMutatingItemId(item.id);
    setError(null);
    setFeedback(null);
    try {
      const updated = await updateCartItemClient(item.id, nextQuantity);
      setCart(updated);
      notifyCartUpdated(updated);
      setFeedback(`Updated quantity for ${item.product.name}.`);
    } catch (err) {
      setError(
        err instanceof BrowserApiError ? err.message : 'Could not update item quantity.',
      );
    } finally {
      setMutatingItemId(null);
    }
  }

  async function handleRemoveItem(item: CartItemResponse) {
    if (isBusy) return;
    setMutatingItemId(item.id);
    setError(null);
    setFeedback(null);
    try {
      const updated = await removeCartItemClient(item.id);
      setCart(updated);
      notifyCartUpdated(updated);
      setFeedback(`Removed ${item.product.name} from your cart.`);
    } catch (err) {
      setError(
        err instanceof BrowserApiError ? err.message : 'Could not remove item from cart.',
      );
    } finally {
      setMutatingItemId(null);
    }
  }

  async function handleClearCart() {
    if (isBusy) return;
    setClearing(true);
    setError(null);
    setFeedback(null);
    try {
      const updated = await clearCartClient();
      setCart(updated);
      notifyCartUpdated(updated);
      setConfirmClearOpen(false);
      setFeedback('Your cart has been cleared.');
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Could not clear your cart.');
      setConfirmClearOpen(false);
    } finally {
      setClearing(false);
    }
  }

  if (loading && !cart) {
    return (
      <section className="state-card" aria-busy="true" aria-live="polite">
        <p>Loading your shopping cart...</p>
      </section>
    );
  }

  if (error && !cart) {
    return (
      <section className="state-card error" role="alert">
        <h2 style={{ marginTop: 0 }}>Could not load your cart</h2>
        <p>{error}</p>
        <button type="button" className="btn btn-primary" onClick={handleRetry} disabled={loading}>
          {loading ? 'Retrying...' : 'Retry'}
        </button>
      </section>
    );
  }

  if (!cart || cart.items.length === 0) {
    return (
      <>
        {feedback && (
          <div className="cart-feedback" role="status">
            {feedback}
          </div>
        )}
        <section className="state-card" aria-label="Empty shopping cart">
          <h2 style={{ marginTop: 0 }}>Your cart is empty</h2>
          <p style={{ color: 'var(--muted)' }}>
            Browse verified IT equipment and compare offers from multiple vendors across Kenya.
          </p>
          <Link href="/products" className="btn btn-primary">
            Browse Catalogue
          </Link>
        </section>
      </>
    );
  }

  return (
    <>
      {error && (
        <div className="cart-alert error" role="alert">
          <span>{error}</span>
          <button type="button" className="btn-secondary btn-sm" onClick={handleRetry} disabled={isBusy}>
            Refresh Cart
          </button>
        </div>
      )}

      {feedback && (
        <div className="cart-feedback" role="status">
          {feedback}
        </div>
      )}

      {cart.requiresAttention && (
        <div className="cart-alert warning" role="status">
          One or more items in your cart require attention due to stock or offer availability
          changes. Unavailable items are excluded from your merchandise subtotal.
        </div>
      )}

      <div className="cart-layout">
        <section className="cart-items-col" aria-label="Cart items">
          <div className="cart-toolbar">
            <h2 style={{ margin: 0, fontSize: '1.1rem' }}>
              Items ({cart.itemCount})
            </h2>
            <button
              type="button"
              className="btn-secondary btn-sm"
              disabled={isBusy}
              onClick={() => setConfirmClearOpen(true)}
            >
              Clear Cart
            </button>
          </div>

          <div className="cart-items-list">
            {cart.items.map((item) => {
              const itemBusy = mutatingItemId === item.id || clearing;
              const maxAllowed = Math.min(item.availableStock, MAX_CART_ITEM_QUANTITY);
              const canAdjustQty =
                item.availabilityStatus !== 'OFFER_UNAVAILABLE' &&
                item.availabilityStatus !== 'OUT_OF_STOCK' &&
                maxAllowed >= 1;

              return (
                <article
                  key={item.id}
                  className={`cart-item-card${item.isAvailable ? '' : ' unavailable'}`}
                >
                  <div className="cart-item-media">
                    {item.image ? (
                      <Image
                        src={item.image.url}
                        alt={item.image.altText ?? item.product.name}
                        width={item.image.width ?? 120}
                        height={item.image.height ?? 90}
                        className="cart-item-img"
                        unoptimized
                      />
                    ) : (
                      <div className="cart-item-img-placeholder" aria-hidden="true">
                        No image
                      </div>
                    )}
                  </div>

                  <div className="cart-item-body">
                    <div className="cart-item-header">
                      <div>
                        <p className="brand-label" style={{ margin: 0 }}>
                          {item.product.brand.name}
                        </p>
                        <h3 style={{ margin: '2px 0 4px', fontSize: '1.05rem' }}>
                          <Link href={`/products/${item.product.slug}`}>
                            {item.product.name}
                          </Link>
                        </h3>
                      </div>
                      <div className="cart-item-price-col">
                        <p className="cart-item-subtotal">{formatKes(item.lineSubtotalMinor)}</p>
                        <p className="cart-item-unit-price">
                          {formatKes(item.unitPriceMinor)} each
                        </p>
                      </div>
                    </div>

                    <p className="cart-item-vendor">
                      Sold by{' '}
                      <Link href={`/shops/${item.shop.slug}`} className="offer-shop-link">
                        {item.shop.name}
                      </Link>
                      {(item.shop.town || item.shop.county) && (
                        <span>
                          {' '}
                          · {[item.shop.town, item.shop.county].filter(Boolean).join(', ')}
                        </span>
                      )}
                    </p>

                    <div className="cart-item-meta">
                      <span className="condition-badge">
                        {formatConditionLabel(item.condition)}
                      </span>
                      <span
                        className={`cart-availability-badge ${
                          item.isAvailable ? 'available' : 'attention'
                        }`}
                      >
                        {availabilityLabel(item)}
                      </span>
                      <span>SKU: {item.vendorSku}</span>
                    </div>

                    <div className="cart-item-policies">
                      <span>
                        <strong>Warranty:</strong>{' '}
                        {formatWarranty(
                          item.warrantyType,
                          item.warrantyDurationMonths,
                          item.warrantyDescription,
                        )}
                      </span>
                      <span>
                        <strong>Returns:</strong>{' '}
                        {formatReturnPolicy(
                          item.returnPolicyType,
                          item.returnWindowDays,
                          item.returnPolicyDescription,
                        )}
                      </span>
                    </div>

                    {item.unavailableReason && (
                      <p className="cart-item-warning" role="status">
                        {item.unavailableReason}
                      </p>
                    )}

                    <div className="cart-item-actions">
                      <div className="cart-qty-controls" aria-label={`Quantity for ${item.product.name}`}>
                        <button
                          type="button"
                          className="btn-secondary btn-sm"
                          aria-label={`Decrease quantity for ${item.product.name}`}
                          disabled={itemBusy || !canAdjustQty || item.quantity <= 1}
                          onClick={() => handleQuantityChange(item, item.quantity - 1)}
                        >
                          -
                        </button>
                        <span className="cart-qty-value" aria-live="polite">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          className="btn-secondary btn-sm"
                          aria-label={`Increase quantity for ${item.product.name}`}
                          disabled={itemBusy || !canAdjustQty || item.quantity >= maxAllowed}
                          onClick={() => handleQuantityChange(item, item.quantity + 1)}
                        >
                          +
                        </button>
                      </div>

                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        disabled={itemBusy}
                        onClick={() => handleRemoveItem(item)}
                      >
                        {itemBusy ? 'Updating...' : 'Remove'}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        <aside className="cart-summary-card" aria-label="Cart summary">
          <h2 style={{ marginTop: 0, fontSize: '1.15rem' }}>Cart Summary</h2>
          <dl className="cart-summary-rows">
            <div className="cart-summary-row">
              <dt>Distinct offers</dt>
              <dd>{cart.itemCount}</dd>
            </div>
            <div className="cart-summary-row">
              <dt>Total units</dt>
              <dd>{cart.totalQuantity}</dd>
            </div>
            <div className="cart-summary-row total">
              <dt>Merchandise subtotal</dt>
              <dd>{formatKes(cart.merchandiseSubtotalMinor)}</dd>
            </div>
          </dl>

          <p className="cart-summary-disclaimer">{cart.pricingDisclaimer}</p>
          <p className="cart-summary-note">
            Items in your cart are not reserved and prices are not locked until checkout.
          </p>

          <div style={{ marginTop: '16px' }}>
            <Link href="/products" className="btn-secondary" style={{ width: '100%', textAlign: 'center', display: 'block' }}>
              Continue Shopping
            </Link>
          </div>
        </aside>
      </div>

      <ConfirmDialog
        open={confirmClearOpen}
        title="Clear shopping cart?"
        description="This will remove all items from your active cart. This action cannot be undone."
        confirmLabel="Clear Cart"
        tone="danger"
        busy={clearing}
        onCancel={() => setConfirmClearOpen(false)}
        onConfirm={handleClearCart}
      />
    </>
  );
}

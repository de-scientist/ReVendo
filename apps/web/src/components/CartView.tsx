'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useState } from 'react';
import { MAX_CART_ITEM_QUANTITY, type CartItemResponse, type CartResponse } from '@revendo/contracts';
import { BrowserApiError } from '../lib/browser-api';
import {
  acknowledgeCartItemPriceClient,
  clearCartClient,
  fetchCartClient,
  notifyCartUpdated,
  removeCartItemClient,
  updateCartItemClient,
  validateCartClient,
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
      return `Only ${item.availableStock} available (requested ${item.quantity})`;
    case 'OFFER_UNAVAILABLE':
      return 'Offer unavailable';
  }
}

function validationStatusLabel(item: CartItemResponse): string {
  switch (item.validationStatus) {
    case 'VALID':
      return 'Ready';
    case 'PRICE_CHANGED':
      return item.priceChangeDirection === 'DECREASED' ? 'Price decreased' : 'Price increased';
    case 'INSUFFICIENT_STOCK':
      return 'Insufficient stock';
    case 'OUT_OF_STOCK':
      return 'Out of stock';
    case 'OFFER_UNAVAILABLE':
      return 'Offer unavailable';
    case 'PRODUCT_UNAVAILABLE':
      return 'Product unavailable';
    case 'VENDOR_UNAVAILABLE':
      return 'Vendor unavailable';
    case 'SHOP_UNAVAILABLE':
      return 'Shop unavailable';
    case 'CART_EXPIRED':
      return 'Cart expired';
  }
}

function validationBadgeTone(item: CartItemResponse): 'available' | 'warning' | 'attention' {
  if (item.validationStatus === 'VALID') return 'available';
  if (item.validationStatus === 'PRICE_CHANGED' || item.validationStatus === 'INSUFFICIENT_STOCK') {
    return 'warning';
  }
  return 'attention';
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
  const [validating, setValidating] = useState(false);
  const [mutatingItemId, setMutatingItemId] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [error, setError] = useState<string | null>(initialError);
  const [feedback, setFeedback] = useState<string | null>(null);

  const isBusy = loading || validating || clearing || mutatingItemId !== null;

  function handleApiError(err: unknown, fallbackMessage: string) {
    if (err instanceof BrowserApiError && err.status === 401) {
      setError('Your session has expired. Please sign in again to continue.');
      return;
    }
    setError(err instanceof BrowserApiError ? err.message : fallbackMessage);
  }

  async function handleRetry() {
    if (isBusy) return;
    setLoading(true);
    setError(null);
    try {
      const refreshed = await fetchCartClient();
      setCart(refreshed);
    } catch (err) {
      handleApiError(err, 'Unable to load your cart right now.');
    } finally {
      setLoading(false);
    }
  }

  async function handleValidateCart() {
    if (isBusy) return;
    setValidating(true);
    setError(null);
    setFeedback(null);
    try {
      const validated = await validateCartClient();
      setCart(validated);
      setFeedback(
        validated.requiresBuyerAction
          ? 'Cart validated. Some items require your attention.'
          : 'All cart items are valid and up to date.',
      );
    } catch (err) {
      handleApiError(err, 'Could not validate your cart right now.');
    } finally {
      setValidating(false);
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
      handleApiError(err, 'Could not update item quantity.');
    } finally {
      setMutatingItemId(null);
    }
  }

  async function handleAcknowledgePrice(item: CartItemResponse) {
    if (isBusy) return;
    setMutatingItemId(item.id);
    setError(null);
    setFeedback(null);
    try {
      const updated = await acknowledgeCartItemPriceClient(item.id, item.currentUnitPriceMinor);
      setCart(updated);
      notifyCartUpdated(updated);
      setFeedback(
        `Acknowledged updated price (${formatKes(item.currentUnitPriceMinor)}) for ${item.product.name}.`,
      );
    } catch (err) {
      handleApiError(err, 'Could not acknowledge the updated price.');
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
      handleApiError(err, 'Could not remove item from cart.');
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
      handleApiError(err, 'Could not clear your cart.');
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
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-primary" onClick={handleRetry} disabled={loading}>
            {loading ? 'Retrying...' : 'Retry'}
          </button>
          <Link href="/login?next=%2Fcart" className="btn-secondary">
            Sign in
          </Link>
        </div>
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
          <div style={{ display: 'flex', gap: '8px' }}>
            <button type="button" className="btn-secondary btn-sm" onClick={handleRetry} disabled={isBusy}>
              Refresh Cart
            </button>
            <Link href="/login?next=%2Fcart" className="btn-secondary btn-sm">
              Sign in
            </Link>
          </div>
        </div>
      )}

      {feedback && (
        <div className="cart-feedback" role="status" aria-live="polite">
          {feedback}
        </div>
      )}

      {cart.requiresBuyerAction && (
        <div className="cart-alert warning" role="status" aria-live="polite">
          {cart.actionRequiredItemCount} item(s) in your cart require attention due to price, stock,
          or offer availability changes. Unresolved items are excluded from your eligible merchandise
          subtotal.
        </div>
      )}

      <div className="cart-layout">
        <section className="cart-items-col" aria-label="Cart items">
          <div className="cart-toolbar">
            <h2 style={{ margin: 0, fontSize: '1.1rem' }}>
              Items ({cart.itemCount})
            </h2>
            <div className="cart-toolbar-actions">
              <button
                type="button"
                className="btn-secondary btn-sm"
                disabled={isBusy}
                onClick={handleValidateCart}
              >
                {validating ? 'Validating...' : 'Revalidate Cart'}
              </button>
              <button
                type="button"
                className="btn-secondary btn-sm"
                disabled={isBusy}
                onClick={() => setConfirmClearOpen(true)}
              >
                Clear Cart
              </button>
            </div>
          </div>

          <div className="cart-items-list">
            {cart.items.map((item) => {
              const itemBusy = mutatingItemId === item.id || clearing || validating;
              const maxAllowed = Math.min(item.availableStock, MAX_CART_ITEM_QUANTITY);
              const canAdjustQty =
                item.availabilityStatus !== 'OFFER_UNAVAILABLE' &&
                item.availabilityStatus !== 'OUT_OF_STOCK' &&
                maxAllowed >= 1;
              const tone = validationBadgeTone(item);

              return (
                <article
                  key={item.id}
                  className={`cart-item-card${item.isEligibleForCheckout ? '' : ' unavailable'}`}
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
                          {formatKes(item.currentUnitPriceMinor)} each
                        </p>
                        {item.priceChanged && item.previousUnitPriceMinor && (
                          <p className="cart-item-prev-price">
                            Previously {formatKes(item.previousUnitPriceMinor)}
                          </p>
                        )}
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
                      <span className={`cart-availability-badge ${tone}`}>
                        {validationStatusLabel(item)}
                      </span>
                      <span>{availabilityLabel(item)}</span>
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

                    {item.issues.length > 0 && (
                      <ul className="cart-item-issues-list" role="status">
                        {item.issues.map((issue) => (
                          <li key={issue.code} className="cart-item-warning">
                            {issue.message}
                          </li>
                        ))}
                      </ul>
                    )}

                    {!item.isEligibleForCheckout && (
                      <p className="cart-item-excluded-note">
                        Excluded from eligible subtotal until resolved.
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

                      <div className="cart-item-action-buttons">
                        {item.validationStatus === 'INSUFFICIENT_STOCK' && maxAllowed >= 1 && (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={itemBusy}
                            onClick={() => handleQuantityChange(item, maxAllowed)}
                          >
                            Set to {maxAllowed}
                          </button>
                        )}

                        {item.requiresPriceAcknowledgement &&
                          item.availabilityStatus !== 'OFFER_UNAVAILABLE' &&
                          item.availabilityStatus !== 'OUT_OF_STOCK' && (
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              disabled={itemBusy}
                              onClick={() => handleAcknowledgePrice(item)}
                            >
                              {itemBusy ? 'Updating...' : 'Accept New Price'}
                            </button>
                          )}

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
              <dt>Eligible items</dt>
              <dd>{cart.eligibleItemCount}</dd>
            </div>
            {cart.excludedItemCount > 0 && (
              <div className="cart-summary-row">
                <dt>Needs attention</dt>
                <dd>{cart.excludedItemCount}</dd>
              </div>
            )}
            <div className="cart-summary-row">
              <dt>Total units</dt>
              <dd>{cart.totalQuantity}</dd>
            </div>
            <div className="cart-summary-row total">
              <dt>Eligible merchandise subtotal</dt>
              <dd>{formatKes(cart.eligibleMerchandiseSubtotalMinor)}</dd>
            </div>
          </dl>

          {cart.requiresBuyerAction && (
            <p className="cart-item-warning" style={{ marginTop: '12px' }} role="status">
              Resolve the highlighted items above before proceeding to checkout.
            </p>
          )}

          <p className="cart-summary-disclaimer">{cart.pricingDisclaimer}</p>
          <p className="cart-summary-note">
            Items in your cart are not reserved and prices are not locked until checkout.
          </p>

          <div style={{ marginTop: '16px', display: 'grid', gap: '10px' }}>
            {cart.isCartValid && cart.eligibleItemCount > 0 && (
              <Link
                href="/checkout"
                className="btn btn-primary"
                style={{ width: '100%', textAlign: 'center', display: 'block' }}
              >
                Prepare Checkout Quote
              </Link>
            )}
            <Link
              href="/products"
              className="btn-secondary"
              style={{ width: '100%', textAlign: 'center', display: 'block' }}
            >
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

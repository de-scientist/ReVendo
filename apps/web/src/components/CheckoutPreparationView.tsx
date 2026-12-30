'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type {
  CartResponse,
  CheckoutQuoteListResponse,
  CheckoutQuoteResponse,
  CheckoutQuoteStatus,
} from '@revendo/contracts';
import { BrowserApiError } from '../lib/browser-api';
import {
  cancelCheckoutQuoteClient,
  createCheckoutQuoteClient,
  fetchCheckoutQuoteClient,
  listCheckoutQuotesClient,
  refreshCheckoutQuoteClient,
} from '../lib/checkout-api';
import { convertQuoteToOrderClient } from '../lib/orders-api';
import { formatKes } from '../lib/format';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { ErrorState, LoadingState } from './ui/States';
import { Badge, type BadgeTone } from './ui/StatusBadge';

interface CheckoutPreparationViewProps {
  initialCart: CartResponse | null;
  initialQuotes: CheckoutQuoteListResponse | null;
  initialQuote: CheckoutQuoteResponse | null;
  initialError?: string | null;
}

const QUOTE_STATUS_BADGES: Record<CheckoutQuoteStatus, { label: string; tone: BadgeTone }> = {
  READY: { label: 'Quote Ready', tone: 'success' },
  CONVERTED: { label: 'Converted to Order', tone: 'info' },
  EXPIRED: { label: 'Expired', tone: 'warning' },
  INVALIDATED: { label: 'Invalidated', tone: 'danger' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
  SUPERSEDED: { label: 'Superseded', tone: 'info' },
};

function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `web-${crypto.randomUUID()}`;
  }
  return `web-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function formatUtcTimestamp(iso: string): string {
  try {
    return new Date(iso).toLocaleString('en-KE', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  } catch {
    return iso;
  }
}

export function CheckoutPreparationView({
  initialCart,
  initialQuotes,
  initialQuote,
  initialError = null,
}: CheckoutPreparationViewProps) {
  const router = useRouter();
  const [cart] = useState<CartResponse | null>(initialCart);
  const [quoteList, setQuoteList] = useState<CheckoutQuoteListResponse | null>(initialQuotes);
  const [activeQuote, setActiveQuote] = useState<CheckoutQuoteResponse | null>(initialQuote);
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState<'prepare' | 'refresh' | 'cancel' | 'convert' | null>(null);
  const [error, setError] = useState<string | null>(initialError);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!activeQuote || activeQuote.status !== 'READY') return;
    const interval = setInterval(() => {
      setNowMs(Date.now());
    }, 10000);
    return () => clearInterval(interval);
  }, [activeQuote]);

  const handleApiError = (err: unknown, fallback: string) => {
    if (err instanceof BrowserApiError) {
      if (err.status === 401) {
        router.push('/login?next=%2Fcheckout');
        return;
      }
      setError(err.message);
      return;
    }
    setError(fallback);
  };

  const refreshHistory = async () => {
    try {
      const list = await listCheckoutQuotesClient(1, 10);
      setQuoteList(list);
    } catch {
      // Non-blocking history refresh
    }
  };

  const handlePrepareQuote = async () => {
    setBusyAction('prepare');
    setError(null);
    setStatusMessage(null);
    try {
      const created = await createCheckoutQuoteClient(cart?.id, generateIdempotencyKey());
      setActiveQuote(created);
      setNowMs(Date.now());
      setStatusMessage(`Authoritative pricing quote ${created.quoteNumber} prepared.`);
      await refreshHistory();
    } catch (err) {
      handleApiError(err, 'Could not prepare checkout quote. Please review your cart.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSelectQuote = async (quoteId: string) => {
    setLoading(true);
    setError(null);
    setStatusMessage(null);
    try {
      const fetched = await fetchCheckoutQuoteClient(quoteId);
      setActiveQuote(fetched);
      setNowMs(Date.now());
    } catch (err) {
      handleApiError(err, 'Could not retrieve the selected quote.');
    } finally {
      setLoading(false);
    }
  };

  const handleRefreshQuote = async () => {
    if (!activeQuote) return;
    setBusyAction('refresh');
    setError(null);
    setStatusMessage(null);
    try {
      const refreshed = await refreshCheckoutQuoteClient(
        activeQuote.id,
        generateIdempotencyKey(),
      );
      setActiveQuote(refreshed);
      setNowMs(Date.now());
      setStatusMessage(`Generated refreshed quote ${refreshed.quoteNumber}.`);
      await refreshHistory();
    } catch (err) {
      handleApiError(err, 'Could not refresh quote. Please review your cart.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleConvertToOrder = async () => {
    if (!activeQuote) return;
    setBusyAction('convert');
    setError(null);
    setStatusMessage(null);
    try {
      const createdGroup = await convertQuoteToOrderClient(
        activeQuote.id,
        generateIdempotencyKey(),
      );
      router.push(`/orders/${encodeURIComponent(createdGroup.id)}`);
    } catch (err) {
      handleApiError(
        err,
        'Could not create unpaid order from this quote. Please review quote status, prices, and stock.',
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleCancelQuote = async () => {
    if (!activeQuote) return;
    setBusyAction('cancel');
    setError(null);
    setStatusMessage(null);
    try {
      const cancelled = await cancelCheckoutQuoteClient(activeQuote.id);
      setActiveQuote(cancelled);
      setConfirmCancelOpen(false);
      setStatusMessage(`Quote ${cancelled.quoteNumber} was cancelled.`);
      await refreshHistory();
    } catch (err) {
      setConfirmCancelOpen(false);
      handleApiError(err, 'Could not cancel quote.');
    } finally {
      setBusyAction(null);
    }
  };

  if (loading) {
    return <LoadingState label="Loading checkout quote..." />;
  }

  const isClientExpired =
    activeQuote !== null &&
    activeQuote.status === 'READY' &&
    new Date(activeQuote.expiresAt).getTime() <= nowMs;

  const effectiveStatus: CheckoutQuoteStatus | null = activeQuote
    ? isClientExpired
      ? 'EXPIRED'
      : activeQuote.status
    : null;

  const statusMeta = effectiveStatus ? QUOTE_STATUS_BADGES[effectiveStatus] : null;
  const canPrepareFromCart =
    cart !== null && cart.isCartValid && cart.eligibleItemCount > 0;

  return (
    <div className="checkout-shell">
      {error && (
        <ErrorState
          title="Checkout preparation notice"
          message={error}
          onRetry={() => router.push('/cart')}
        />
      )}

      {statusMessage && (
        <div className="checkout-banner-success" role="status" aria-live="polite">
          {statusMessage}
        </div>
      )}

      {!activeQuote && (
        <section className="checkout-pre-card" aria-label="Cart review before quote">
          <div className="checkout-section-header">
            <div>
              <h2 style={{ margin: '0 0 6px' }}>Prepare Authoritative Pricing Quote</h2>
              <p style={{ margin: 0, color: 'var(--muted)' }}>
                Review your validated cart and generate a server-calculated multi-vendor quote.
              </p>
            </div>
            <Link href="/cart" className="btn-secondary btn-sm">
              Return to Cart
            </Link>
          </div>

          {cart && cart.items.length > 0 ? (
            <div className="checkout-pre-summary">
              <dl className="cart-summary-rows">
                <div className="cart-summary-row">
                  <dt>Eligible offers</dt>
                  <dd>{cart.eligibleItemCount}</dd>
                </div>
                <div className="cart-summary-row">
                  <dt>Total units</dt>
                  <dd>{cart.totalQuantity}</dd>
                </div>
                <div className="cart-summary-row total">
                  <dt>Estimated merchandise subtotal</dt>
                  <dd>{formatKes(cart.eligibleMerchandiseSubtotalMinor)}</dd>
                </div>
              </dl>

              {!cart.isCartValid && (
                <p className="cart-item-warning" role="status">
                  Your cart has unresolved validation or price-acknowledgement items. Please resolve
                  them in your cart before preparing a quote.
                </p>
              )}

              <div className="checkout-actions-row">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!canPrepareFromCart || busyAction !== null}
                  onClick={handlePrepareQuote}
                >
                  {busyAction === 'prepare' ? 'Preparing Quote...' : 'Prepare Pricing Quote'}
                </button>
                <Link href="/cart" className="btn-secondary">
                  Review Cart
                </Link>
              </div>
            </div>
          ) : (
            <div className="checkout-empty-note">
              <p style={{ margin: '0 0 12px' }}>
                Your active cart is empty. Add eligible vendor offers before preparing a checkout
                quote.
              </p>
              <Link href="/products" className="btn btn-primary btn-sm">
                Browse Catalogue
              </Link>
            </div>
          )}
        </section>
      )}

      {activeQuote && statusMeta && (
        <div className="checkout-layout">
          <section className="checkout-main" aria-label="Checkout quote details">
            <div className="checkout-quote-header">
              <div>
                <div className="checkout-quote-title-row">
                  <h2 style={{ margin: 0 }}>Quote {activeQuote.quoteNumber}</h2>
                  <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>
                </div>
                <p className="checkout-quote-meta">
                  Created {formatUtcTimestamp(activeQuote.createdAt)} · Expires{' '}
                  {formatUtcTimestamp(activeQuote.expiresAt)}
                </p>
              </div>

              <div className="checkout-header-actions">
                {activeQuote.canRefresh && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={busyAction !== null}
                    onClick={handleRefreshQuote}
                  >
                    {busyAction === 'refresh' ? 'Refreshing...' : 'Refresh Quote'}
                  </button>
                )}
                <Link href="/cart" className="btn-secondary btn-sm">
                  Return to Cart
                </Link>
              </div>
            </div>

            {effectiveStatus === 'EXPIRED' && (
              <div className="checkout-alert-warning" role="alert">
                <strong>Quote expired.</strong> This quote is preserved for your records but can no
                longer be treated as current. Refresh to calculate a new authoritative quote from
                current prices and stock.
              </div>
            )}

            {activeQuote.issues.length > 0 && (
              <section className="checkout-issues-card" aria-label="Quote notices and unresolved policies">
                <h3 style={{ margin: '0 0 10px', fontSize: '1rem' }}>
                  Commercial &amp; Policy Notices
                </h3>
                <ul className="checkout-issues-list">
                  {activeQuote.issues.map((issue, idx) => (
                    <li key={`${issue.code}-${idx}`} className={`checkout-issue-${issue.severity.toLowerCase()}`}>
                      <span className="checkout-issue-domain">{issue.domain}</span>
                      <span>{issue.message}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <div className="checkout-vendor-groups">
              {activeQuote.vendorGroups.map((group) => (
                <article key={group.id} className="checkout-vendor-card">
                  <div className="checkout-vendor-header">
                    <div>
                      <h3 style={{ margin: '0 0 4px', fontSize: '1.05rem' }}>{group.shopName}</h3>
                      <p className="checkout-vendor-location">
                        {[group.shopTown, group.shopCounty].filter(Boolean).join(', ') ||
                          'Kenya'}
                        {' · '}
                        {group.itemCount} offer{group.itemCount === 1 ? '' : 's'} ({group.totalQuantity}{' '}
                        unit{group.totalQuantity === 1 ? '' : 's'})
                      </p>
                    </div>
                    <div className="checkout-vendor-subtotal">
                      <span className="checkout-vendor-subtotal-label">Vendor merchandise subtotal</span>
                      <strong>{formatKes(group.merchandiseSubtotalMinor)}</strong>
                    </div>
                  </div>

                  <div className="checkout-vendor-policies">
                    <span>
                      Delivery pricing:{' '}
                      <strong>
                        {group.deliveryFeeMinor !== null
                          ? formatKes(group.deliveryFeeMinor)
                          : 'Unresolved (not included)'}
                      </strong>
                    </span>
                  </div>

                  <div className="checkout-items-table">
                    {group.items.map((item) => (
                      <div key={item.id} className="checkout-item-row">
                        <div className="checkout-item-info">
                          <Link
                            href={`/products/${encodeURIComponent(item.productSlug)}`}
                            className="checkout-item-name"
                          >
                            {item.productName}
                          </Link>
                          <p className="checkout-item-meta">
                            {item.brandName} · Model {item.productModel} · SKU {item.vendorSku} ·{' '}
                            {item.condition}
                          </p>
                          <p className="checkout-item-meta">
                            Warranty: {item.warrantyType}
                            {item.warrantyDurationMonths
                              ? ` (${item.warrantyDurationMonths} mo)`
                              : ''}{' '}
                            · Returns: {item.returnPolicyType}
                            {item.returnWindowDays ? ` (${item.returnWindowDays} days)` : ''}
                          </p>
                        </div>

                        <div className="checkout-item-pricing">
                          <span>
                            {item.quantity} × {formatKes(item.unitPriceMinor)}
                          </span>
                          <strong>{formatKes(item.lineSubtotalMinor)}</strong>
                        </div>
                      </div>
                    ))}
                  </div>
                </article>
              ))}
            </div>
          </section>

          <aside className="cart-summary-card" aria-label="Quote summary">
            <h2 style={{ marginTop: 0, fontSize: '1.15rem' }}>Quote Summary</h2>
            <dl className="cart-summary-rows">
              <div className="cart-summary-row">
                <dt>Vendor groups</dt>
                <dd>{activeQuote.vendorGroupCount}</dd>
              </div>
              <div className="cart-summary-row">
                <dt>Distinct offers</dt>
                <dd>{activeQuote.itemCount}</dd>
              </div>
              <div className="cart-summary-row">
                <dt>Total units</dt>
                <dd>{activeQuote.totalQuantity}</dd>
              </div>
              <div className="cart-summary-row total">
                <dt>Merchandise subtotal</dt>
                <dd>{formatKes(activeQuote.merchandiseSubtotalMinor)}</dd>
              </div>
              <div className="cart-summary-row">
                <dt>Delivery pricing</dt>
                <dd>
                  {activeQuote.deliveryTotalMinor !== null
                    ? formatKes(activeQuote.deliveryTotalMinor)
                    : 'Unresolved'}
                </dd>
              </div>
              <div className="cart-summary-row">
                <dt>Tax / VAT</dt>
                <dd>
                  {activeQuote.taxTotalMinor !== null
                    ? formatKes(activeQuote.taxTotalMinor)
                    : 'Unresolved'}
                </dd>
              </div>
              <div className="cart-summary-row">
                <dt>Payment processing</dt>
                <dd>Platform-absorbed (expected)</dd>
              </div>
              <div className="cart-summary-row">
                <dt>Order creation readiness</dt>
                <dd>{activeQuote.readiness.readyForOrderCreation ? 'Ready' : 'Not yet ready'}</dd>
              </div>
            </dl>

            <p className="cart-summary-disclaimer">{activeQuote.pricingDisclaimer}</p>
            <p className="cart-summary-note">
              This quote does not reserve stock or create an order. Final payable totals require
              configured delivery, tax, and payment policies. Delivery or shop pickup is configured
              individually per vendor order after order creation and payment confirmation.
            </p>

            <div className="checkout-aside-actions">
              {effectiveStatus === 'READY' && (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busyAction !== null || !activeQuote.readiness.commissionReady}
                  onClick={handleConvertToOrder}
                >
                  {busyAction === 'convert'
                    ? 'Reserving Inventory...'
                    : 'Place Unpaid Order & Reserve Inventory'}
                </button>
              )}

              {canPrepareFromCart && (
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={busyAction !== null}
                  onClick={handlePrepareQuote}
                >
                  {busyAction === 'prepare' ? 'Preparing...' : 'Prepare New Quote from Cart'}
                </button>
              )}

              {activeQuote.canCancel && effectiveStatus === 'READY' && (
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={busyAction !== null}
                  onClick={() => setConfirmCancelOpen(true)}
                >
                  Cancel Quote
                </button>
              )}
            </div>
          </aside>
        </div>
      )}

      {quoteList && quoteList.data.length > 0 && (
        <section className="checkout-history-card" aria-label="Recent checkout quotes">
          <h2 style={{ margin: '0 0 12px', fontSize: '1.1rem' }}>Recent Quotes</h2>
          <div className="checkout-history-list">
            {quoteList.data.map((q) => {
              const badge = QUOTE_STATUS_BADGES[q.status];
              const isSelected = activeQuote?.id === q.id;
              return (
                <div
                  key={q.id}
                  className={`checkout-history-item${isSelected ? ' selected' : ''}`}
                >
                  <div>
                    <strong>{q.quoteNumber}</strong> · {q.vendorGroupCount} vendor
                    {q.vendorGroupCount === 1 ? '' : 's'} · {formatKes(q.merchandiseSubtotalMinor)}
                    <div className="checkout-quote-meta">
                      Created {formatUtcTimestamp(q.createdAt)} · Expires{' '}
                      {formatUtcTimestamp(q.expiresAt)}
                    </div>
                  </div>
                  <div className="checkout-history-actions">
                    <Badge tone={badge.tone}>{badge.label}</Badge>
                    <button
                      type="button"
                      className="btn-secondary btn-sm"
                      disabled={isSelected || busyAction !== null}
                      onClick={() => handleSelectQuote(q.id)}
                    >
                      {isSelected ? 'Viewing' : 'View'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <ConfirmDialog
        open={confirmCancelOpen}
        title="Cancel checkout quote?"
        description="Cancelling marks this quote as cancelled in your history. Your cart items will remain intact."
        confirmLabel="Cancel Quote"
        tone="danger"
        busy={busyAction === 'cancel'}
        onCancel={() => setConfirmCancelOpen(false)}
        onConfirm={handleCancelQuote}
      />
    </div>
  );
}

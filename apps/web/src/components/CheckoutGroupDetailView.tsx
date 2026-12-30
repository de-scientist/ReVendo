'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type {
  CheckoutGroupDetail,
  CheckoutGroupStatus,
  VendorOrderStatus,
} from '@revendo/contracts';
import { BrowserApiError } from '../lib/browser-api';
import { formatKes } from '../lib/format';
import {
  cancelCheckoutGroupClient,
  cancelVendorOrderClient,
  fetchCheckoutGroupClient,
} from '../lib/orders-api';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { BuyerFulfillmentPanel } from './BuyerFulfillmentPanel';
import { BuyerReturnDisputePanel } from './BuyerReturnDisputePanel';
import { CheckoutGroupPaymentPanel } from './CheckoutGroupPaymentPanel';
import { ErrorState } from './ui/States';
import { Badge, type BadgeTone } from './ui/StatusBadge';

const GROUP_STATUS_BADGES: Record<CheckoutGroupStatus, { label: string; tone: BadgeTone }> = {
  AWAITING_PAYMENT: { label: 'Awaiting Payment', tone: 'warning' },
  PAYMENT_PENDING: { label: 'Payment Pending', tone: 'info' },
  PARTIALLY_PAID: { label: 'Partially Paid', tone: 'info' },
  PAID: { label: 'Payment Confirmed · Awaiting Fulfillment', tone: 'success' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
  EXPIRED: { label: 'Expired', tone: 'danger' },
  COMPLETED: { label: 'Completed', tone: 'success' },
};

const VENDOR_ORDER_BADGES: Record<VendorOrderStatus, { label: string; tone: BadgeTone }> = {
  AWAITING_PAYMENT: { label: 'Awaiting Payment', tone: 'warning' },
  PAYMENT_PENDING: { label: 'Payment Pending', tone: 'info' },
  PAID: { label: 'Payment Confirmed · Awaiting Fulfillment', tone: 'success' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
  EXPIRED: { label: 'Expired', tone: 'danger' },
  PROCESSING: { label: 'Processing', tone: 'info' },
  COMPLETED: { label: 'Completed', tone: 'success' },
  DISPUTED: { label: 'Disputed', tone: 'danger' },
};

function formatTimestamp(iso: string): string {
  try {
    return new Date(iso).toLocaleString('en-KE', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  } catch {
    return iso;
  }
}

export function CheckoutGroupDetailView({
  initialGroup,
  initialError = null,
}: {
  initialGroup: CheckoutGroupDetail | null;
  initialError?: string | null;
}) {
  const router = useRouter();
  const [group, setGroup] = useState<CheckoutGroupDetail | null>(initialGroup);
  const [error, setError] = useState<string | null>(initialError);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmTarget, setConfirmTarget] = useState<
    { type: 'group' } | { type: 'vendorOrder'; orderId: string; orderNumber: string } | null
  >(null);

  const handleApiError = (err: unknown, fallback: string) => {
    if (err instanceof BrowserApiError) {
      if (err.status === 401) {
        router.push('/login?next=%2Forders');
        return;
      }
      setError(err.message);
      return;
    }
    setError(fallback);
  };

  const handleConfirmCancel = async () => {
    if (!group || !confirmTarget) return;
    setBusy(true);
    setError(null);
    setStatusMessage(null);
    try {
      if (confirmTarget.type === 'group') {
        const updated = await cancelCheckoutGroupClient(group.id);
        setGroup(updated);
        setStatusMessage(
          `Order group ${updated.orderNumber} cancelled and reserved inventory released.`,
        );
      } else {
        await cancelVendorOrderClient(confirmTarget.orderId);
        const refreshed = await fetchCheckoutGroupClient(group.id);
        setGroup(refreshed);
        setStatusMessage(
          `Vendor order ${confirmTarget.orderNumber} cancelled and reserved inventory released.`,
        );
      }
    } catch (err) {
      handleApiError(err, 'Unable to cancel order right now.');
    } finally {
      setConfirmTarget(null);
      setBusy(false);
    }
  };

  if (error && !group) {
    return (
      <ErrorState
        title="Order unavailable"
        message={error}
        onRetry={() => router.push('/orders')}
      />
    );
  }

  if (!group) {
    return (
      <ErrorState
        title="Order not found"
        message="We could not find this checkout order."
        onRetry={() => router.push('/orders')}
      />
    );
  }

  const groupBadge = GROUP_STATUS_BADGES[group.status];

  return (
    <div className="checkout-shell">
      {error && (
        <ErrorState
          title="Order action notice"
          message={error}
          onRetry={() => setError(null)}
        />
      )}

      {statusMessage && (
        <div className="checkout-banner-success" role="status" aria-live="polite">
          {statusMessage}
        </div>
      )}

      {(group.status === 'AWAITING_PAYMENT' || group.status === 'PAYMENT_PENDING') && (
        <div className="checkout-alert-warning" role="status">
          <strong>Payment has not been processed.</strong> {group.paymentNotice}
        </div>
      )}

      {group.status === 'PAID' && (
        <div className="checkout-banner-success" role="status">
          <strong>Payment confirmed.</strong> Inventory is committed and awaiting vendor fulfillment.
        </div>
      )}

      <div className="checkout-layout">
        <section className="checkout-main" aria-label="Checkout group details">
          <div className="checkout-quote-header">
            <div>
              <div className="checkout-quote-title-row">
                <h2 style={{ margin: 0 }}>{group.orderNumber}</h2>
                <Badge tone={groupBadge.tone}>{groupBadge.label}</Badge>
              </div>
              <p className="checkout-quote-meta">
                Created {formatTimestamp(group.createdAt)}
                {group.status === 'PAID'
                  ? ' · Inventory committed (awaiting fulfillment)'
                  : ` · Inventory reservation expires ${formatTimestamp(group.reservationExpiresAt)}`}
              </p>
            </div>

            <div className="checkout-header-actions">
              <Link href="/orders" className="btn-secondary btn-sm">
                All Orders
              </Link>
            </div>
          </div>

          <CheckoutGroupPaymentPanel
            checkoutGroupId={group.id}
            onOrderStatusMayHaveChanged={async () => {
              const refreshed = await fetchCheckoutGroupClient(group.id);
              setGroup(refreshed);
            }}
          />

          <div className="checkout-vendor-groups">
            {group.vendorOrders.map((vo) => {
              const voBadge = VENDOR_ORDER_BADGES[vo.status];
              return (
                <article key={vo.id} className="checkout-vendor-card">
                  <div className="checkout-vendor-header">
                    <div>
                      <div className="checkout-quote-title-row">
                        <h3 style={{ margin: 0, fontSize: '1.05rem' }}>
                          {vo.shopName} ({vo.vendorOrderNumber})
                        </h3>
                        <Badge tone={voBadge.tone}>{voBadge.label}</Badge>
                      </div>
                      <p className="checkout-vendor-location">
                        {[vo.shopTown, vo.shopCounty].filter(Boolean).join(', ') || 'Kenya'} ·{' '}
                        {vo.itemCount} offer{vo.itemCount === 1 ? '' : 's'} ({vo.totalQuantity}{' '}
                        unit{vo.totalQuantity === 1 ? '' : 's'})
                      </p>
                    </div>

                    <div className="checkout-vendor-subtotal">
                      <span className="checkout-vendor-subtotal-label">
                        Vendor merchandise subtotal
                      </span>
                      <strong>{formatKes(vo.merchandiseSubtotalMinor)}</strong>
                      {vo.canCancel && (
                        <div style={{ marginTop: '8px' }}>
                          <button
                            type="button"
                            className="btn-secondary btn-sm"
                            disabled={busy}
                            onClick={() =>
                              setConfirmTarget({
                                type: 'vendorOrder',
                                orderId: vo.id,
                                orderNumber: vo.vendorOrderNumber,
                              })
                            }
                          >
                            Cancel Vendor Order
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="checkout-items-table">
                    {vo.items.map((item) => (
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
                          {item.reservation && (
                            <p className="checkout-item-meta">
                              Reservation {item.reservation.reservationRef}:{' '}
                              <strong>{item.reservation.status}</strong>{' '}
                              {item.reservation.status === 'COMMITTED'
                                ? '(committed — awaiting fulfillment)'
                                : item.reservation.status === 'CONSUMED'
                                  ? '(consumed on fulfillment)'
                                  : `(expires ${formatTimestamp(item.reservation.expiresAt)})`}
                            </p>
                          )}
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

                  {(vo.status === 'PAID' ||
                    vo.status === 'PROCESSING' ||
                    vo.status === 'COMPLETED' ||
                    vo.fulfillmentSummary != null) && (
                    <BuyerFulfillmentPanel
                      vendorOrderId={vo.id}
                      shopName={vo.shopName}
                      shopCounty={vo.shopCounty}
                      shopTown={vo.shopTown}
                      onOrderUpdated={async () => {
                        const refreshed = await fetchCheckoutGroupClient(group.id);
                        setGroup(refreshed);
                      }}
                    />
                  )}
                  {(vo.status === 'PAID' ||
                    vo.status === 'PROCESSING' ||
                    vo.status === 'COMPLETED' ||
                    vo.status === 'DISPUTED') && (
                    <BuyerReturnDisputePanel vendorOrderId={vo.id} />
                  )}
                </article>
              );
            })}
          </div>
        </section>

        <aside className="cart-summary-card" aria-label="Order summary">
          <h2 style={{ marginTop: 0, fontSize: '1.15rem' }}>Order Summary</h2>
          <dl className="cart-summary-rows">
            <div className="cart-summary-row">
              <dt>Payment status</dt>
              <dd>
                {group.status === 'PAID' || group.status === 'COMPLETED'
                  ? 'Payment confirmed'
                  : group.status === 'PARTIALLY_PAID'
                    ? 'Partially paid'
                    : group.status === 'PAYMENT_PENDING'
                      ? 'Payment pending'
                      : group.status === 'CANCELLED'
                        ? 'Cancelled'
                        : group.status === 'EXPIRED'
                          ? 'Expired'
                          : 'Unpaid (not processed)'}
              </dd>
            </div>
            <div className="cart-summary-row">
              <dt>Vendor orders</dt>
              <dd>{group.vendorOrderCount}</dd>
            </div>
            <div className="cart-summary-row">
              <dt>Total units</dt>
              <dd>{group.totalQuantity}</dd>
            </div>
            <div className="cart-summary-row total">
              <dt>Merchandise subtotal</dt>
              <dd>{formatKes(group.merchandiseSubtotalMinor)}</dd>
            </div>
            <div className="cart-summary-row">
              <dt>Delivery pricing</dt>
              <dd>
                {group.deliveryTotalMinor !== null
                  ? formatKes(group.deliveryTotalMinor)
                  : 'Unresolved'}
              </dd>
            </div>
            <div className="cart-summary-row">
              <dt>Tax / VAT</dt>
              <dd>
                {group.taxTotalMinor !== null ? formatKes(group.taxTotalMinor) : 'Unresolved'}
              </dd>
            </div>
            <div className="cart-summary-row">
              <dt>Reservation TTL policy</dt>
              <dd>
                {Math.round(group.policySnapshot.reservationTtlSeconds / 60)} min (
                {group.policySnapshot.reservationTtlOwnerApproved
                  ? 'Approved'
                  : 'Provisional default'}
                )
              </dd>
            </div>
          </dl>

          <div className="checkout-aside-actions">
            {group.canCancel && (
              <button
                type="button"
                className="btn-secondary"
                disabled={busy}
                onClick={() => setConfirmTarget({ type: 'group' })}
              >
                Cancel Entire Order Group
              </button>
            )}
          </div>
        </aside>
      </div>

      <ConfirmDialog
        open={confirmTarget !== null}
        title={
          confirmTarget?.type === 'group'
            ? 'Cancel entire order group?'
            : `Cancel vendor order ${confirmTarget?.orderNumber ?? ''}?`
        }
        description="Cancelling this unpaid order releases its reserved inventory back to available stock. No payment was processed."
        confirmLabel="Confirm Cancellation"
        tone="danger"
        busy={busy}
        onCancel={() => setConfirmTarget(null)}
        onConfirm={handleConfirmCancel}
      />
    </div>
  );
}

'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import type { CheckoutGroupListResponse, CheckoutGroupStatus } from '@revendo/contracts';
import { formatKes } from '../lib/format';
import { listBuyerOrdersClient } from '../lib/orders-api';
import { BrowserApiError } from '../lib/browser-api';
import { EmptyState, ErrorState } from './ui/States';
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

export function BuyerOrdersListView({
  initialOrders,
  initialError = null,
}: {
  initialOrders: CheckoutGroupListResponse | null;
  initialError?: string | null;
}) {
  const [orders, setOrders] = useState<CheckoutGroupListResponse | null>(initialOrders);
  const [error, setError] = useState<string | null>(initialError);
  const [loadingPage, setLoadingPage] = useState(false);

  const loadPage = async (page: number) => {
    setLoadingPage(true);
    setError(null);
    try {
      const next = await listBuyerOrdersClient(page, 20);
      setOrders(next);
    } catch (err) {
      setError(
        err instanceof BrowserApiError ? err.message : 'Unable to load your orders right now.',
      );
    } finally {
      setLoadingPage(false);
    }
  };

  if (error) {
    return <ErrorState title="Could not load orders" message={error} onRetry={() => loadPage(1)} />;
  }

  if (!orders || orders.data.length === 0) {
    return (
      <EmptyState
        title="No orders yet"
        description="Prepare a checkout quote from your cart and place an unpaid order to reserve inventory."
        action={
          <Link href="/cart" className="btn btn-primary btn-sm">
            Go to Cart
          </Link>
        }
      />
    );
  }

  const totalPages = Math.max(1, Math.ceil(orders.total / orders.pageSize));

  return (
    <div className="checkout-shell">
      <div className="checkout-history-list">
        {orders.data.map((group) => {
          const badge = GROUP_STATUS_BADGES[group.status];
          return (
            <article key={group.id} className="checkout-vendor-card">
              <div className="checkout-vendor-header">
                <div>
                  <div className="checkout-quote-title-row">
                    <h2 style={{ margin: 0, fontSize: '1.05rem' }}>{group.orderNumber}</h2>
                    <Badge tone={badge.tone}>{badge.label}</Badge>
                    {(group.status === 'AWAITING_PAYMENT' || group.status === 'PAYMENT_PENDING') && (
                      <Badge tone="neutral">{group.paymentStatus}</Badge>
                    )}
                  </div>
                  <p className="checkout-quote-meta">
                    Placed {formatTimestamp(group.createdAt)}
                    {group.status === 'PAID'
                      ? ' · Inventory committed (awaiting fulfillment)'
                      : ` · Reservation expires ${formatTimestamp(group.reservationExpiresAt)}`}
                  </p>
                  <p className="checkout-vendor-location">
                    {group.vendorOrderCount} vendor order{group.vendorOrderCount === 1 ? '' : 's'} ·{' '}
                    {group.itemCount} distinct offer{group.itemCount === 1 ? '' : 's'} (
                    {group.totalQuantity} unit{group.totalQuantity === 1 ? '' : 's'})
                  </p>
                </div>

                <div className="checkout-vendor-subtotal">
                  <span className="checkout-vendor-subtotal-label">Merchandise subtotal</span>
                  <strong>{formatKes(group.merchandiseSubtotalMinor)}</strong>
                  <div style={{ marginTop: '8px' }}>
                    <Link
                      href={`/orders/${encodeURIComponent(group.id)}`}
                      className="btn btn-primary btn-sm"
                    >
                      View Order Details
                    </Link>
                  </div>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {totalPages > 1 && (
        <div className="checkout-actions-row">
          <button
            type="button"
            className="btn-secondary btn-sm"
            disabled={orders.page <= 1 || loadingPage}
            onClick={() => loadPage(orders.page - 1)}
          >
            Previous
          </button>
          <span>
            Page {orders.page} of {totalPages}
          </span>
          <button
            type="button"
            className="btn-secondary btn-sm"
            disabled={orders.page >= totalPages || loadingPage}
            onClick={() => loadPage(orders.page + 1)}
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}

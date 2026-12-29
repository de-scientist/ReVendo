'use client';

import React, { useState } from 'react';
import type { VendorOrderStatus, VendorPortalOrderListResponse } from '@revendo/contracts';
import { BrowserApiError } from '../lib/browser-api';
import { formatKes } from '../lib/format';
import { listVendorOrdersClient } from '../lib/orders-api';
import { EmptyState, ErrorState } from './ui/States';
import { Badge, type BadgeTone } from './ui/StatusBadge';
import { VendorFulfillmentPanel } from './VendorFulfillmentPanel';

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

export function VendorOrdersView({
  initialOrders,
  initialError = null,
}: {
  initialOrders: VendorPortalOrderListResponse | null;
  initialError?: string | null;
}) {
  const [orders, setOrders] = useState<VendorPortalOrderListResponse | null>(initialOrders);
  const [error, setError] = useState<string | null>(initialError);
  const [loadingPage, setLoadingPage] = useState(false);

  const loadPage = async (page: number) => {
    setLoadingPage(true);
    setError(null);
    try {
      const next = await listVendorOrdersClient(page, 20);
      setOrders(next);
    } catch (err) {
      setError(
        err instanceof BrowserApiError ? err.message : 'Unable to load vendor orders right now.',
      );
    } finally {
      setLoadingPage(false);
    }
  };

  if (error) {
    return (
      <ErrorState title="Could not load vendor orders" message={error} onRetry={() => loadPage(1)} />
    );
  }

  if (!orders || orders.data.length === 0) {
    return (
      <EmptyState
        title="No vendor orders yet"
        description="Read-only vendor orders for your shop will appear here when buyers reserve inventory from your offers."
      />
    );
  }

  const totalPages = Math.max(1, Math.ceil(orders.total / orders.pageSize));

  return (
    <div className="checkout-shell">
      <div className="checkout-history-list">
        {orders.data.map((vo) => {
          const badge = VENDOR_ORDER_BADGES[vo.status];
          return (
            <article key={vo.id} className="checkout-vendor-card">
              <div className="checkout-vendor-header">
                <div>
                  <div className="checkout-quote-title-row">
                    <h2 style={{ margin: 0, fontSize: '1.05rem' }}>{vo.vendorOrderNumber}</h2>
                    <Badge tone={badge.tone}>{badge.label}</Badge>
                  </div>
                  <p className="checkout-quote-meta">
                    Created {formatTimestamp(vo.createdAt)} · Reservation expires{' '}
                    {formatTimestamp(vo.reservationExpiresAt)}
                  </p>
                </div>

                <div className="checkout-vendor-subtotal">
                  <span className="checkout-vendor-subtotal-label">Vendor merchandise subtotal</span>
                  <strong>{formatKes(vo.merchandiseSubtotalMinor)}</strong>
                </div>
              </div>

              <div className="checkout-items-table">
                {vo.items.map((item) => (
                  <div key={item.id} className="checkout-item-row">
                    <div className="checkout-item-info">
                      <span className="checkout-item-name">{item.productName}</span>
                      <p className="checkout-item-meta">
                        SKU {item.vendorSku} · {item.condition}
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

              {(vo.status === 'PAID' ||
                vo.status === 'PROCESSING' ||
                vo.status === 'COMPLETED' ||
                vo.fulfillmentSummary != null) && (
                <VendorFulfillmentPanel
                  vendorOrderId={vo.id}
                  onOrderUpdated={async () => {
                    await loadPage(orders.page);
                  }}
                />
              )}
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

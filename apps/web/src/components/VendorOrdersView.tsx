'use client';

import Link from 'next/link';
import React, { useState } from 'react';
import type { VendorOrderStatus, VendorPortalOrderListResponse } from '@revendo/contracts';
import { BrowserApiError } from '../lib/browser-api';
import { formatConditionLabel, formatKes } from '../lib/format';
import { listVendorOrdersClient } from '../lib/orders-api';
import { EmptyState, ErrorState } from './ui/States';
import { Badge, type BadgeTone } from './ui/StatusBadge';
import { VendorFulfillmentPanel } from './VendorFulfillmentPanel';

const VENDOR_ORDER_BADGES: Record<VendorOrderStatus, { label: string; tone: BadgeTone }> = {
  AWAITING_PAYMENT: { label: 'Awaiting Payment', tone: 'warning' },
  PAYMENT_PENDING: { label: 'Payment Pending', tone: 'info' },
  PAID: { label: 'Payment Confirmed · Ready to Prepare', tone: 'success' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
  EXPIRED: { label: 'Expired', tone: 'danger' },
  PROCESSING: { label: 'Processing / In Fulfillment', tone: 'info' },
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
  initialStatus,
}: {
  initialOrders: VendorPortalOrderListResponse | null;
  initialError?: string | null;
  initialStatus?: VendorOrderStatus;
}) {
  const [orders, setOrders] = useState<VendorPortalOrderListResponse | null>(initialOrders);
  const [error, setError] = useState<string | null>(initialError);
  const [loadingPage, setLoadingPage] = useState(false);
  const [statusFilter, setStatusFilter] = useState<VendorOrderStatus | ''>(initialStatus ?? '');
  const [searchTerm, setSearchTerm] = useState('');

  const loadPage = async (page: number, nextStatus: VendorOrderStatus | '' = statusFilter) => {
    setLoadingPage(true);
    setError(null);
    try {
      const next = await listVendorOrdersClient(page, 20, nextStatus || undefined);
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
      <ErrorState
        title="Could not load vendor orders"
        message={error}
        onRetry={() => void loadPage(1, statusFilter)}
      />
    );
  }

  const normalizedQuery = searchTerm.trim().toLowerCase();
  const visibleOrders = (orders?.data ?? []).filter((vo) => {
    if (!normalizedQuery) return true;
    return (
      vo.vendorOrderNumber.toLowerCase().includes(normalizedQuery) ||
      vo.items.some(
        (item) =>
          item.productName.toLowerCase().includes(normalizedQuery) ||
          item.vendorSku.toLowerCase().includes(normalizedQuery),
      )
    );
  });

  const totalPages = orders ? Math.max(1, Math.ceil(orders.total / orders.pageSize)) : 1;

  return (
    <div className="checkout-shell">
      <section className="panel" style={{ marginBottom: '16px' }}>
        <div className="filter-bar" style={{ marginBottom: 0 }}>
          <div className="form-field" style={{ flex: 1, minWidth: '220px' }}>
            <label htmlFor="vendor-order-search" className="form-label">
              Filter loaded orders by reference, product, or SKU
            </label>
            <input
              id="vendor-order-search"
              type="search"
              className="form-input"
              placeholder="e.g. VO-2026, ThinkPad, SKU-001"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>

          <div className="form-field" style={{ minWidth: '200px' }}>
            <label htmlFor="vendor-order-status" className="form-label">
              Order Status
            </label>
            <select
              id="vendor-order-status"
              className="form-select"
              value={statusFilter}
              disabled={loadingPage}
              onChange={(e) => {
                const next = e.target.value as VendorOrderStatus | '';
                setStatusFilter(next);
                void loadPage(1, next);
              }}
            >
              <option value="">All statuses</option>
              <option value="AWAITING_PAYMENT">Awaiting Payment</option>
              <option value="PAYMENT_PENDING">Payment Pending</option>
              <option value="PAID">Paid (Awaiting Preparation)</option>
              <option value="PROCESSING">Processing / In Fulfillment</option>
              <option value="COMPLETED">Completed</option>
              <option value="DISPUTED">Disputed</option>
              <option value="CANCELLED">Cancelled</option>
              <option value="EXPIRED">Expired</option>
            </select>
          </div>
        </div>
      </section>

      {!orders || visibleOrders.length === 0 ? (
        <EmptyState
          title="No matching vendor orders"
          description={
            statusFilter || normalizedQuery
              ? 'No orders match the current status or search filter.'
              : 'Vendor orders for your shop will appear here when buyers reserve inventory from your offers.'
          }
          action={
            statusFilter || normalizedQuery ? (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setStatusFilter('');
                  setSearchTerm('');
                  void loadPage(1, '');
                }}
              >
                Clear Filters
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="checkout-history-list">
          {visibleOrders.map((vo) => {
            const badge = VENDOR_ORDER_BADGES[vo.status];
            return (
              <article key={vo.id} className="checkout-vendor-card">
                <div className="checkout-vendor-header">
                  <div>
                    <div className="checkout-quote-title-row">
                      <h2 style={{ margin: 0, fontSize: '1.05rem' }}>{vo.vendorOrderNumber}</h2>
                      <Badge tone={badge.tone}>{badge.label}</Badge>
                      {vo.fulfillmentSummary && (
                        <Badge
                          tone={
                            vo.fulfillmentSummary.status === 'EXCEPTION'
                              ? 'danger'
                              : vo.fulfillmentSummary.status === 'COMPLETED'
                                ? 'success'
                                : 'info'
                          }
                        >
                          Fulfillment: {vo.fulfillmentSummary.status}
                        </Badge>
                      )}
                    </div>
                    <p className="checkout-quote-meta">
                      Created {formatTimestamp(vo.createdAt)} · Reservation expires{' '}
                      {formatTimestamp(vo.reservationExpiresAt)} · {vo.itemCount} line(s),{' '}
                      {vo.totalQuantity} unit(s)
                    </p>
                  </div>

                  <div className="checkout-vendor-subtotal">
                    <span className="checkout-vendor-subtotal-label">
                      Merchandise Subtotal (Historical Snapshot)
                    </span>
                    <strong>{formatKes(vo.merchandiseSubtotalMinor)}</strong>
                    <div style={{ fontSize: '0.78rem', color: 'var(--muted)', marginTop: '2px' }}>
                      Commission: {formatKes(vo.commissionTotalMinor)} · Est. Proceeds:{' '}
                      <strong>{formatKes(vo.vendorProceedsTotalMinor)}</strong>
                    </div>
                  </div>
                </div>

                <div className="checkout-items-table">
                  {vo.items.map((item) => (
                    <div key={item.id} className="checkout-item-row">
                      <div className="checkout-item-info">
                        <span className="checkout-item-name">{item.productName}</span>
                        <p className="checkout-item-meta">
                          SKU <code>{item.vendorSku}</code> ·{' '}
                          {formatConditionLabel(item.condition)}
                          {item.reservation
                            ? ` · Reservation ${item.reservation.reservationRef}: ${item.reservation.status}`
                            : ''}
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

                {vo.status === 'DISPUTED' && (
                  <div style={{ marginTop: '10px' }}>
                    <Link href="/vendor/returns" className="btn btn-secondary btn-sm">
                      Review Dispute &amp; Submit Evidence
                    </Link>
                  </div>
                )}

                {(vo.status === 'PAID' ||
                  vo.status === 'PROCESSING' ||
                  vo.status === 'COMPLETED' ||
                  vo.fulfillmentSummary != null) && (
                  <VendorFulfillmentPanel
                    vendorOrderId={vo.id}
                    onOrderUpdated={async () => {
                      await loadPage(orders.page, statusFilter);
                    }}
                  />
                )}
              </article>
            );
          })}
        </div>
      )}

      {orders && totalPages > 1 && (
        <div className="checkout-actions-row">
          <button
            type="button"
            className="btn-secondary btn-sm"
            disabled={orders.page <= 1 || loadingPage}
            onClick={() => void loadPage(orders.page - 1, statusFilter)}
          >
            Previous
          </button>
          <span>
            Page {orders.page} of {totalPages} ({orders.total} orders)
          </span>
          <button
            type="button"
            className="btn-secondary btn-sm"
            disabled={orders.page >= totalPages || loadingPage}
            onClick={() => void loadPage(orders.page + 1, statusFilter)}
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}

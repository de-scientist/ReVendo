'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import type {
  AdminCheckoutGroupDetail,
  AdminCheckoutGroupListResponse,
  AdminCheckoutGroupSummary,
} from '@revendo/contracts';
import { AlertBanner, EmptyState, LoadingState } from '../../../src/components/ui/States';
import { Badge, type BadgeTone } from '../../../src/components/ui/StatusBadge';
import { BrowserApiError, browserApi, buildQs } from '../../../src/lib/browser-api';
import { formatKes } from '../../../src/lib/format';

const STATUS_TONE: Record<string, BadgeTone> = {
  PAID: 'success',
  COMPLETED: 'success',
  AWAITING_PAYMENT: 'warning',
  PAYMENT_PENDING: 'warning',
  PARTIALLY_PAID: 'warning',
  PROCESSING: 'info',
  DISPUTED: 'danger',
  CANCELLED: 'neutral',
  EXPIRED: 'neutral',
};

export default function AdminOrdersPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [groups, setGroups] = useState<AdminCheckoutGroupSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<AdminCheckoutGroupDetail | null>(null);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = buildQs({
        page,
        pageSize: 20,
        status: status || undefined,
        q: q.trim() || undefined,
      });
      const res = await browserApi<AdminCheckoutGroupListResponse>(`/admin/orders${qs}`);
      setGroups(res.data);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Unable to load orders.');
    } finally {
      setLoading(false);
    }
  }, [page, status, q]);

  useEffect(() => {
    const timer = setTimeout(() => void loadOrders(), 200);
    return () => clearTimeout(timer);
  }, [loadOrders]);

  const inspectGroup = async (id: string) => {
    setError(null);
    try {
      const detail = await browserApi<AdminCheckoutGroupDetail>(`/admin/orders/${id}`);
      setSelected(detail);
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Unable to load order detail.');
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / 20));

  return (
    <div style={{ display: 'grid', gap: '20px' }}>
      <div className="page-title-row">
        <div>
          <h1>Order Oversight</h1>
          <p>
            Inspect multi-vendor CheckoutGroups and separate VendorOrders, historical price &amp;
            commission snapshots, reservations, and fulfillment links.
          </p>
        </div>
      </div>

      {error && <AlertBanner tone="danger" message={error} />}

      <section className="panel">
        <div className="filter-bar">
          <div className="form-field" style={{ minWidth: '240px' }}>
            <label htmlFor="ord-q" className="form-label">Search Order, Buyer, or Shop</label>
            <input
              id="ord-q"
              className="form-input"
              value={q}
              onChange={(e) => { setQ(e.target.value); setPage(1); }}
              placeholder="Order #, buyer email, shop..."
            />
          </div>
          <div className="form-field" style={{ minWidth: '180px' }}>
            <label htmlFor="ord-status" className="form-label">CheckoutGroup Status</label>
            <select
              id="ord-status"
              className="form-select"
              value={status}
              onChange={(e) => { setStatus(e.target.value); setPage(1); }}
            >
              <option value="">All statuses</option>
              <option value="AWAITING_PAYMENT">AWAITING_PAYMENT</option>
              <option value="PAYMENT_PENDING">PAYMENT_PENDING</option>
              <option value="PAID">PAID</option>
              <option value="COMPLETED">COMPLETED</option>
              <option value="CANCELLED">CANCELLED</option>
              <option value="EXPIRED">EXPIRED</option>
            </select>
          </div>
        </div>

        {loading ? (
          <LoadingState label="Loading checkout groups..." />
        ) : groups.length === 0 ? (
          <EmptyState title="No orders found" description="Try adjusting search or status filters." />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>CheckoutGroup</th>
                    <th>Buyer</th>
                    <th>Status</th>
                    <th>Payment</th>
                    <th>VendorOrders</th>
                    <th>Grand Total</th>
                    <th>Created</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {groups.map((g) => (
                    <tr key={g.id}>
                      <td><code>{g.groupNumber}</code></td>
                      <td>
                        {g.buyerName}
                        <div className="stat-meta">{g.buyerEmail}</div>
                      </td>
                      <td><Badge tone={STATUS_TONE[g.status] ?? 'neutral'}>{g.status}</Badge></td>
                      <td><Badge tone="info">{g.paymentIntentStatus ?? 'NONE'}</Badge></td>
                      <td>{g.vendorOrderCount} vendor order(s)</td>
                      <td><strong>{formatKes(g.grandTotalMinor)}</strong></td>
                      <td>{new Date(g.createdAt).toLocaleDateString()}</td>
                      <td>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void inspectGroup(g.id)}>
                          Inspect
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="pagination-row">
              <span className="stat-meta">Page {page} of {totalPages} · {total} checkout groups</span>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button type="button" className="btn btn-secondary btn-sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</button>
                <button type="button" className="btn btn-secondary btn-sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Next</button>
              </div>
            </div>
          </>
        )}
      </section>

      {selected && (
        <section className="panel" style={{ display: 'grid', gap: '16px' }}>
          <div className="panel-header">
            <div>
              <h2 className="panel-title">CheckoutGroup {selected.groupNumber}</h2>
              <p className="panel-subtitle">
                Buyer: {selected.buyerName} ({selected.buyerEmail}) · Payment: {selected.paymentIntentStatus ?? 'NONE'}
              </p>
            </div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSelected(null)}>Close</button>
          </div>

          <div>
            <h3 style={{ fontSize: '0.95rem', marginBottom: '8px' }}>Separate VendorOrders</h3>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>VendorOrder #</th>
                    <th>Shop</th>
                    <th>Status</th>
                    <th>Fulfillment</th>
                    <th>Subtotal</th>
                    <th>Commission</th>
                    <th>Vendor Payable</th>
                    <th>Exceptions / Returns / Disputes</th>
                  </tr>
                </thead>
                <tbody>
                  {selected.vendorOrders.map((vo) => (
                    <tr key={vo.id}>
                      <td><code>{vo.orderNumber}</code></td>
                      <td>{vo.shopName}</td>
                      <td><Badge tone={STATUS_TONE[vo.status] ?? 'neutral'}>{vo.status}</Badge></td>
                      <td>
                        {vo.fulfillmentStatus ? (
                          <Link href="/admin/fulfillments">{vo.fulfillmentStatus}</Link>
                        ) : (
                          'Not created'
                        )}
                      </td>
                      <td>{formatKes(vo.subtotalMinor)}</td>
                      <td>{formatKes(vo.commissionMinor)}</td>
                      <td>{formatKes(vo.netVendorPayableMinor)}</td>
                      <td>
                        {vo.openExceptionCount} exc · {vo.returnCount} ret · {vo.disputeCount} disp
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div>
            <h3 style={{ fontSize: '0.95rem', marginBottom: '8px' }}>Historical Order Items &amp; Commission Snapshots</h3>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Qty</th>
                    <th>Unit Price</th>
                    <th>Line Total</th>
                    <th>Commission Rate</th>
                    <th>Commission</th>
                  </tr>
                </thead>
                <tbody>
                  {selected.items.map((item) => (
                    <tr key={item.id}>
                      <td>{item.productTitle}</td>
                      <td>{item.quantity}</td>
                      <td>{formatKes(item.unitPriceMinor)}</td>
                      <td>{formatKes(item.lineTotalMinor)}</td>
                      <td>{item.commissionRateBps !== null ? `${(item.commissionRateBps / 100).toFixed(2)}%` : '—'}</td>
                      <td>{item.commissionAmountMinor !== null ? formatKes(item.commissionAmountMinor) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div>
            <h3 style={{ fontSize: '0.95rem', marginBottom: '8px' }}>Inventory Reservations</h3>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Offer ID</th>
                    <th>Qty</th>
                    <th>Status</th>
                    <th>Expires</th>
                  </tr>
                </thead>
                <tbody>
                  {selected.reservations.map((r) => (
                    <tr key={r.id}>
                      <td><code>{r.productOfferId}</code></td>
                      <td>{r.quantity}</td>
                      <td><Badge tone="info">{r.status}</Badge></td>
                      <td>{new Date(r.expiresAt).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

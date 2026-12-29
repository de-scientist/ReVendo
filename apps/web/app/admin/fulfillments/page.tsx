'use client';

import { useCallback, useEffect, useState } from 'react';
import type {
  AdminFulfillmentDetail,
  AdminFulfillmentSummary,
} from '@revendo/contracts';
import { AlertBanner, EmptyState, LoadingState } from '../../../src/components/ui/States';
import { Badge, type BadgeTone } from '../../../src/components/ui/StatusBadge';
import { BrowserApiError } from '../../../src/lib/browser-api';
import { formatKes } from '../../../src/lib/format';
import {
  getAdminFulfillmentDetailClient,
  listAdminFulfillmentsClient,
  resolveAdminFulfillmentExceptionClient,
} from '../../../src/lib/fulfillment-api';

const STATUS_TONE: Record<string, BadgeTone> = {
  COMPLETED: 'success',
  DELIVERED: 'success',
  COLLECTED: 'success',
  READY_FOR_PICKUP: 'info',
  IN_TRANSIT: 'info',
  OUT_FOR_DELIVERY: 'info',
  PREPARING: 'info',
  READY_FOR_HANDOVER: 'info',
  PENDING: 'warning',
  EXCEPTION: 'danger',
  CANCELLED: 'neutral',
};

export default function AdminFulfillmentsPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [items, setItems] = useState<AdminFulfillmentSummary[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [selected, setSelected] = useState<AdminFulfillmentDetail | null>(null);
  const [resolutionNote, setResolutionNote] = useState('');
  const [busy, setBusy] = useState(false);

  const loadList = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listAdminFulfillmentsClient({
        page: 1,
        pageSize: 25,
        status: statusFilter || undefined,
      });
      setItems(res.data);
    } catch (err) {
      setError(
        err instanceof BrowserApiError ? err.message : 'Unable to load fulfillments.',
      );
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  const inspect = async (fulfillmentId: string) => {
    setError(null);
    setNotice(null);
    try {
      const detail = await getAdminFulfillmentDetailClient(fulfillmentId);
      setSelected(detail);
    } catch (err) {
      setError(
        err instanceof BrowserApiError ? err.message : 'Unable to load fulfillment detail.',
      );
    }
  };

  const handleResolve = async (exceptionId: string, decision: 'RESOLVE' | 'DISMISS') => {
    if (resolutionNote.trim().length < 5) {
      setError('Resolution note must be at least 5 characters.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await resolveAdminFulfillmentExceptionClient(exceptionId, {
        decision,
        resolutionNote: resolutionNote.trim(),
      });
      setSelected(updated);
      setResolutionNote('');
      setNotice(`Exception ${decision === 'RESOLVE' ? 'resolved' : 'dismissed'}.`);
      await loadList();
    } catch (err) {
      setError(
        err instanceof BrowserApiError ? err.message : 'Unable to resolve exception.',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: 'grid', gap: '16px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
        <div>
          <h2 style={{ margin: 0 }}>Fulfillment Oversight</h2>
          <p style={{ margin: '4px 0 0', color: 'var(--text-muted)', fontSize: '0.9rem' }}>
            Track delivery & pickup progress, inventory consumption, and exception resolution.
          </p>
        </div>
        <select
          className="input"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="">All statuses</option>
          <option value="PENDING">Pending</option>
          <option value="PREPARING">Preparing</option>
          <option value="READY_FOR_HANDOVER">Ready for Handover</option>
          <option value="IN_TRANSIT">In Transit</option>
          <option value="READY_FOR_PICKUP">Ready for Pickup</option>
          <option value="DELIVERED">Delivered</option>
          <option value="COLLECTED">Collected</option>
          <option value="COMPLETED">Completed</option>
          <option value="EXCEPTION">Exception</option>
        </select>
      </div>

      {error && <AlertBanner tone="danger" message={error} />}
      {notice && <AlertBanner tone="success" message={notice} />}

      {loading ? (
        <LoadingState label="Loading fulfillments…" />
      ) : items.length === 0 ? (
        <EmptyState
          title="No fulfillments found"
          description="Fulfillment records appear here once paid vendor orders enter preparation or configuration."
        />
      ) : (
        <div className="checkout-history-list">
          {items.map((item) => (
            <article key={item.id} className="checkout-vendor-card">
              <div className="checkout-vendor-header">
                <div>
                  <div className="checkout-quote-title-row">
                    <strong>{item.fulfillmentNumber}</strong>
                    <Badge tone={STATUS_TONE[item.status] ?? 'neutral'}>{item.status}</Badge>
                    <Badge tone="neutral">{item.method}</Badge>
                    {item.openExceptionCount > 0 && (
                      <Badge tone="danger">{item.openExceptionCount} open exception</Badge>
                    )}
                  </div>
                  <p className="checkout-quote-meta">
                    Order {item.vendorOrderNumber} (Group {item.checkoutGroupOrderNumber}) · Shop:{' '}
                    {item.shopName} · Payment: {item.paymentStatus} · Stock consumed:{' '}
                    {item.inventoryConsumed ? 'Yes' : 'No'}
                  </p>
                </div>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <strong>{formatKes(item.merchandiseSubtotalMinor)}</strong>
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={() => void inspect(item.id)}
                  >
                    Inspect
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {selected && (
        <section className="checkout-vendor-card" aria-label="Fulfillment detail">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ margin: 0 }}>
              {selected.fulfillment.fulfillmentNumber} — {selected.shopName}
            </h3>
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => setSelected(null)}
            >
              Close
            </button>
          </div>
          <p className="checkout-quote-meta">
            Vendor Order: {selected.vendorOrderNumber} ({selected.vendorOrderStatus}) · Payment:{' '}
            {selected.paymentStatus} · Inventory consumed:{' '}
            {selected.fulfillment.inventoryConsumed ? 'Yes' : 'No'}
          </p>

          <h4>Inventory Reservations</h4>
          <ul>
            {selected.reservations.map((r) => (
              <li key={r.id}>
                {r.reservationRef} — Qty {r.quantity} — <strong>{r.status}</strong>
              </li>
            ))}
          </ul>

          <h4>Exceptions ({selected.fulfillment.exceptions.length})</h4>
          {selected.fulfillment.exceptions.length === 0 ? (
            <p style={{ fontSize: '0.88rem', color: 'var(--text-muted)' }}>No exceptions recorded.</p>
          ) : (
            <div style={{ display: 'grid', gap: '8px' }}>
              {selected.fulfillment.exceptions.map((exc) => (
                <div
                  key={exc.id}
                  style={{ padding: '10px', border: '1px solid var(--border-subtle)', borderRadius: '6px' }}
                >
                  <div>
                    <strong>{exc.category}</strong> · <Badge tone={exc.status === 'OPEN' ? 'danger' : 'success'}>{exc.status}</Badge>
                  </div>
                  <p style={{ margin: '4px 0', fontSize: '0.88rem' }}>{exc.description}</p>
                  {exc.status === 'OPEN' && (
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '6px' }}>
                      <input
                        className="input"
                        placeholder="Resolution note (min 5 chars)"
                        value={resolutionNote}
                        onChange={(e) => setResolutionNote(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn-primary btn-sm"
                        disabled={busy}
                        onClick={() => void handleResolve(exc.id, 'RESOLVE')}
                      >
                        Resolve
                      </button>
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        disabled={busy}
                        onClick={() => void handleResolve(exc.id, 'DISMISS')}
                      >
                        Dismiss
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          <h4>Event History ({selected.fulfillment.events.length})</h4>
          <ul>
            {selected.fulfillment.events.map((ev) => (
              <li key={ev.id}>
                <strong>{ev.eventType}</strong> ({ev.actorType}) → {ev.toStatus} ·{' '}
                {new Date(ev.createdAt).toLocaleString('en-KE')}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

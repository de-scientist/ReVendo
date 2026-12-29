'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import type { AdminShopListResponse, VendorShopResponse } from '@revendo/contracts';
import { ConfirmDialog } from '../../../src/components/ui/ConfirmDialog';
import { AlertBanner, EmptyState, LoadingState } from '../../../src/components/ui/States';
import { StatusBadge } from '../../../src/components/ui/StatusBadge';
import { BrowserApiError, browserApi, buildQs } from '../../../src/lib/browser-api';

export default function AdminShopsPage() {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [shops, setShops] = useState<VendorShopResponse[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [dialog, setDialog] = useState<{ shop: VendorShopResponse; action: 'suspend' | 'reactivate' } | null>(null);

  const loadShops = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = buildQs({
        page,
        pageSize: 20,
        status: status || undefined,
        search: search.trim() || undefined,
      });
      const res = await browserApi<AdminShopListResponse>(`/admin/shops${qs}`);
      setShops(res.data);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Unable to load shops.');
    } finally {
      setLoading(false);
    }
  }, [page, status, search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadShops();
    }, 200);
    return () => clearTimeout(timer);
  }, [loadShops]);

  const handleAction = async (reason?: string) => {
    if (!dialog || !reason) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await browserApi<VendorShopResponse>(`/admin/shops/${dialog.shop.id}/${dialog.action}`, {
        method: 'POST',
        body: { reason },
      });
      setSuccess(
        dialog.action === 'suspend'
          ? `Shop "${dialog.shop.name}" suspended.`
          : `Shop "${dialog.shop.name}" reactivated.`,
      );
      setDialog(null);
      await loadShops();
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Shop action failed.');
    } finally {
      setBusy(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / 20));

  return (
    <div>
      <div className="page-title-row">
        <div>
          <h1>Shops Management</h1>
          <p>Inspect vendor storefronts, suspend non-compliant shops, or reactivate eligible shops.</p>
        </div>
      </div>

      {error && <AlertBanner tone="danger" message={error} />}
      {success && <AlertBanner tone="success" message={success} />}

      <section className="panel">
        <div className="filter-bar">
          <div className="form-field" style={{ flex: 1, minWidth: '220px' }}>
            <label htmlFor="admin-shop-search" className="form-label">
              Search by shop name or slug
            </label>
            <input
              id="admin-shop-search"
              type="search"
              className="form-input"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>

          <div className="form-field" style={{ minWidth: '180px' }}>
            <label htmlFor="admin-shop-status" className="form-label">
              Status
            </label>
            <select
              id="admin-shop-status"
              className="form-select"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="DRAFT">Draft</option>
              <option value="SUSPENDED">Suspended</option>
              <option value="CLOSED">Closed</option>
            </select>
          </div>
        </div>

        {loading ? (
          <LoadingState label="Loading shops…" />
        ) : shops.length === 0 ? (
          <EmptyState title="No shops found" description="No vendor shops match your filter." />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Shop Name</th>
                    <th>Slug</th>
                    <th>Location</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {shops.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <strong>{s.name}</strong>
                        {s.suspensionReason && (
                          <div style={{ fontSize: '0.78rem', color: 'var(--danger)' }}>
                            {s.suspensionReason}
                          </div>
                        )}
                      </td>
                      <td>
                        <code>{s.slug}</code>
                      </td>
                      <td>{[s.town, s.county].filter(Boolean).join(', ') || '—'}</td>
                      <td>
                        <StatusBadge status={s.status} />
                      </td>
                      <td>
                        <div className="table-actions">
                          <Link
                            href={`/admin/vendors/${s.sellerProfileId}`}
                            className="btn btn-secondary btn-sm"
                          >
                            Vendor
                          </Link>
                          {(s.status === 'ACTIVE' || s.status === 'DRAFT') && (
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={() => setDialog({ shop: s, action: 'suspend' })}
                            >
                              Suspend
                            </button>
                          )}
                          {s.status === 'SUSPENDED' && (
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() => setDialog({ shop: s, action: 'reactivate' })}
                            >
                              Reactivate
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div
                className="form-actions"
                style={{ marginTop: '16px', justifyContent: 'space-between' }}
              >
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  Previous
                </button>
                <span style={{ fontSize: '0.88rem', color: 'var(--muted)' }}>
                  Page {page} of {totalPages}
                </span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </button>
              </div>
            )}
          </>
        )}
      </section>

      <ConfirmDialog
        open={dialog !== null}
        title={dialog?.action === 'suspend' ? 'Suspend Shop' : 'Reactivate Shop'}
        description={
          dialog?.action === 'suspend'
            ? `Suspend "${dialog?.shop.name}"? Its public storefront and offers will be hidden.`
            : `Reactivate "${dialog?.shop.name}"? Previously suspended offers will not be automatically republished.`
        }
        confirmLabel={dialog?.action === 'suspend' ? 'Suspend Shop' : 'Reactivate Shop'}
        tone={dialog?.action === 'suspend' ? 'danger' : 'primary'}
        requireReason
        reasonLabel="Governance reason"
        busy={busy}
        onCancel={() => setDialog(null)}
        onConfirm={handleAction}
      />
    </div>
  );
}

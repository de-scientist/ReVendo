'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AdminVendorItem, AdminVendorListResponse } from '@revendo/contracts';
import { AlertBanner, EmptyState, LoadingState } from '../../../src/components/ui/States';
import { StatusBadge } from '../../../src/components/ui/StatusBadge';
import { BrowserApiError, browserApi, buildQs } from '../../../src/lib/browser-api';

export default function AdminVendorsListPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [vendors, setVendors] = useState<AdminVendorItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const abortRef = useRef<AbortController | null>(null);

  const loadVendors = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError(null);
    try {
      const qs = buildQs({
        page,
        pageSize: 20,
        status: status || undefined,
        search: search.trim() || undefined,
      });
      const res = await browserApi<AdminVendorListResponse>(`/admin/vendors${qs}`, {
        signal: controller.signal,
      });
      setVendors(res.data);
      setTotal(res.total);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setError(err instanceof BrowserApiError ? err.message : 'Unable to load vendors.');
    } finally {
      setLoading(false);
    }
  }, [page, status, search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadVendors();
    }, 200);
    return () => {
      clearTimeout(timer);
      abortRef.current?.abort();
    };
  }, [loadVendors]);

  const totalPages = Math.max(1, Math.ceil(total / 20));

  return (
    <div>
      <div className="page-title-row">
        <div>
          <h1>Vendors</h1>
          <p>Inspect approved and suspended seller profiles across ReVendo.</p>
        </div>
        <Link href="/admin/vendors/applications" className="btn btn-secondary">
          Review Applications
        </Link>
      </div>

      {error && <AlertBanner tone="danger" message={error} />}

      <section className="panel">
        <div className="filter-bar">
          <div className="form-field" style={{ flex: 1, minWidth: '220px' }}>
            <label htmlFor="vendor-search" className="form-label">
              Search by business name, owner name, or email
            </label>
            <input
              id="vendor-search"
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
            <label htmlFor="vendor-status" className="form-label">
              Seller Status
            </label>
            <select
              id="vendor-status"
              className="form-select"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All statuses</option>
              <option value="APPROVED">Approved</option>
              <option value="SUSPENDED">Suspended</option>
              <option value="REVOKED">Revoked</option>
            </select>
          </div>
        </div>

        {loading ? (
          <LoadingState label="Loading vendors…" />
        ) : vendors.length === 0 ? (
          <EmptyState
            title="No vendors found"
            description="Approved vendor profiles will appear here."
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Vendor / Business</th>
                    <th>Owner Account</th>
                    <th>Shop</th>
                    <th>Offers</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {vendors.map((v) => (
                    <tr key={v.id}>
                      <td>
                        <strong>{v.shopName}</strong>
                      </td>
                      <td>
                        <div>{v.user.displayName}</div>
                        <div style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>
                          {v.user.email}
                        </div>
                      </td>
                      <td>
                        {v.shop ? (
                          <div>
                            {v.shop.name} <StatusBadge status={v.shop.status} />
                          </div>
                        ) : (
                          <span style={{ color: 'var(--muted)', fontSize: '0.85rem' }}>
                            Not initialized
                          </span>
                        )}
                      </td>
                      <td>{v.offerCount}</td>
                      <td>
                        <StatusBadge status={v.status} />
                      </td>
                      <td>
                        <Link href={`/admin/vendors/${v.id}`} className="btn btn-secondary btn-sm">
                          Inspect
                        </Link>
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
    </div>
  );
}

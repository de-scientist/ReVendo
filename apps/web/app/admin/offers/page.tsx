'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AdminOfferListResponse, AdminOfferResponse } from '@revendo/contracts';
import { AlertBanner, EmptyState, LoadingState } from '../../../src/components/ui/States';
import { StatusBadge } from '../../../src/components/ui/StatusBadge';
import { BrowserApiError, browserApi, buildQs } from '../../../src/lib/browser-api';
import { formatConditionLabel, formatKes } from '../../../src/lib/format';

export default function AdminOffersListPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [offers, setOffers] = useState<AdminOfferResponse[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const abortRef = useRef<AbortController | null>(null);

  const loadOffers = useCallback(async () => {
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
      const res = await browserApi<AdminOfferListResponse>(`/admin/offers${qs}`, {
        signal: controller.signal,
      });
      setOffers(res.data);
      setTotal(res.total);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setError(err instanceof BrowserApiError ? err.message : 'Unable to load offers.');
    } finally {
      setLoading(false);
    }
  }, [page, status, search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadOffers();
    }, 200);
    return () => {
      clearTimeout(timer);
      abortRef.current?.abort();
    };
  }, [loadOffers]);

  const totalPages = Math.max(1, Math.ceil(total / 20));

  return (
    <div>
      <div className="page-title-row">
        <div>
          <h1>Offer Moderation</h1>
          <p>Review vendor offers, approve compliant listings, or reject/suspend violations.</p>
        </div>
      </div>

      {error && <AlertBanner tone="danger" message={error} />}

      <section className="panel">
        <div className="filter-bar">
          <div className="form-field" style={{ flex: 1, minWidth: '220px' }}>
            <label htmlFor="admin-offer-search" className="form-label">
              Search by product, SKU, or vendor
            </label>
            <input
              id="admin-offer-search"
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
            <label htmlFor="admin-offer-status" className="form-label">
              Moderation Status
            </label>
            <select
              id="admin-offer-status"
              className="form-select"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All statuses</option>
              <option value="PENDING_REVIEW">Pending Review</option>
              <option value="ACTIVE">Active</option>
              <option value="REJECTED">Rejected</option>
              <option value="SUSPENDED">Suspended</option>
              <option value="DRAFT">Draft</option>
              <option value="ARCHIVED">Archived</option>
            </select>
          </div>
        </div>

        {loading ? (
          <LoadingState label="Loading offers queue…" />
        ) : offers.length === 0 ? (
          <EmptyState title="No offers found" description="No offers match your filter criteria." />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Vendor / Shop</th>
                    <th>Condition</th>
                    <th>Price</th>
                    <th>Stock</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {offers.map((offer) => (
                    <tr key={offer.id}>
                      <td>
                        <strong>{offer.product?.name ?? offer.productId}</strong>
                        <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
                          SKU: <code>{offer.vendorSku}</code>
                        </div>
                      </td>
                      <td>
                        <div>{offer.sellerProfile?.shopName ?? offer.sellerProfileId}</div>
                        <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
                          {offer.shop?.name ?? 'No shop'}
                        </div>
                      </td>
                      <td>{formatConditionLabel(offer.condition)}</td>
                      <td>{formatKes(offer.priceMinor)}</td>
                      <td>{offer.stockQuantity}</td>
                      <td>
                        <StatusBadge status={offer.status} />
                      </td>
                      <td>
                        <Link
                          href={`/admin/offers/${offer.id}`}
                          className="btn btn-primary btn-sm"
                        >
                          Moderate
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

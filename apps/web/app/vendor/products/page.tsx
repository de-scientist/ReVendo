'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { VendorOfferListResponse, VendorOfferResponse } from '@revendo/contracts';
import { AlertBanner, EmptyState, LoadingState } from '../../../src/components/ui/States';
import { StatusBadge } from '../../../src/components/ui/StatusBadge';
import { BrowserApiError, browserApi, buildQs } from '../../../src/lib/browser-api';
import { formatConditionLabel, formatKes } from '../../../src/lib/format';

export default function VendorOffersListPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [offers, setOffers] = useState<VendorOfferResponse[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState('');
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
        pageSize: 15,
        status: statusFilter || undefined,
        search: search.trim() || undefined,
      });
      const res = await browserApi<VendorOfferListResponse>(`/vendors/me/offers${qs}`, {
        signal: controller.signal,
      });
      setOffers(res.data);
      setTotal(res.total);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setError(err instanceof BrowserApiError ? err.message : 'Unable to load your offers.');
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadOffers();
    }, 200);
    return () => {
      clearTimeout(timer);
      abortRef.current?.abort();
    };
  }, [loadOffers]);

  const totalPages = Math.max(1, Math.ceil(total / 15));

  return (
    <div>
      <div className="page-title-row">
        <div>
          <h1>Products & Offers</h1>
          <p>Manage your vendor offers linked to canonical ReVendo catalogue products.</p>
        </div>
        <Link href="/vendor/products/new" className="btn btn-primary">
          + New Offer
        </Link>
      </div>

      {error && <AlertBanner tone="danger" message={error} />}

      <section className="panel">
        <div className="filter-bar">
          <div className="form-field" style={{ minWidth: '240px', flex: 1 }}>
            <label htmlFor="offer-search" className="form-label">
              Search by product, SKU, or title
            </label>
            <input
              id="offer-search"
              type="search"
              className="form-input"
              placeholder="e.g. ThinkPad, SKU-001"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>

          <div className="form-field" style={{ minWidth: '180px' }}>
            <label htmlFor="offer-status" className="form-label">
              Moderation Status
            </label>
            <select
              id="offer-status"
              className="form-select"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All statuses</option>
              <option value="DRAFT">Draft</option>
              <option value="PENDING_REVIEW">Pending Review</option>
              <option value="ACTIVE">Active</option>
              <option value="REJECTED">Rejected</option>
              <option value="SUSPENDED">Suspended</option>
              <option value="ARCHIVED">Archived</option>
            </select>
          </div>
        </div>

        {loading ? (
          <LoadingState label="Loading vendor offers…" />
        ) : offers.length === 0 ? (
          <EmptyState
            title="No offers match your filters"
            description="Create a new offer on an existing canonical product or clear your filters."
            action={
              <Link href="/vendor/products/new" className="btn btn-primary">
                Create Offer
              </Link>
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Canonical Product</th>
                    <th>SKU</th>
                    <th>Condition</th>
                    <th>Price (KES)</th>
                    <th>Stock (Phys / Res / Avail)</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {offers.map((offer) => (
                    <tr key={offer.id}>
                      <td>
                        <strong>{offer.product?.name ?? offer.productId}</strong>
                        {offer.rejectionReason && (
                          <div style={{ fontSize: '0.78rem', color: 'var(--danger)' }}>
                            Rejected: {offer.rejectionReason}
                          </div>
                        )}
                        {offer.suspensionReason && (
                          <div style={{ fontSize: '0.78rem', color: 'var(--danger)' }}>
                            Suspended: {offer.suspensionReason}
                          </div>
                        )}
                      </td>
                      <td>
                        <code>{offer.vendorSku}</code>
                      </td>
                      <td>{formatConditionLabel(offer.condition)}</td>
                      <td>{formatKes(offer.priceMinor)}</td>
                      <td>
                        {offer.stockQuantity} / {offer.reservedQuantity ?? 0} /{' '}
                        <strong>
                          {offer.availableQuantity ??
                            Math.max(0, offer.stockQuantity - (offer.reservedQuantity ?? 0))}
                        </strong>
                      </td>
                      <td>
                        <StatusBadge status={offer.status} />
                      </td>
                      <td>
                        <Link
                          href={`/vendor/products/${offer.id}`}
                          className="btn btn-secondary btn-sm"
                        >
                          Edit / View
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
                  Page {page} of {totalPages} ({total} total)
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

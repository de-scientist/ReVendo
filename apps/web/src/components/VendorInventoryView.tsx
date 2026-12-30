'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { VendorOfferListResponse, VendorOfferResponse } from '@revendo/contracts';
import { BrowserApiError, browserApi, buildQs } from '../lib/browser-api';
import { formatConditionLabel, formatKes } from '../lib/format';
import { AlertBanner, EmptyState, LoadingState } from './ui/States';
import { StatusBadge } from './ui/StatusBadge';

export function VendorInventoryView() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [offers, setOffers] = useState<VendorOfferResponse[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [stockFilter, setStockFilter] = useState<'ALL' | 'IN_STOCK' | 'OUT_OF_STOCK'>('ALL');
  const [draftQuantities, setDraftQuantities] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const loadInventory = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError(null);
    try {
      const qs = buildQs({
        page,
        pageSize: 20,
        search: search.trim() || undefined,
        inStock:
          stockFilter === 'IN_STOCK' ? 'true' : stockFilter === 'OUT_OF_STOCK' ? 'false' : undefined,
      });
      const res = await browserApi<VendorOfferListResponse>(`/vendors/me/offers${qs}`, {
        signal: controller.signal,
      });
      setOffers(res.data);
      setTotal(res.total);
      const nextDrafts: Record<string, string> = {};
      for (const o of res.data) {
        nextDrafts[o.id] = String(o.stockQuantity);
      }
      setDraftQuantities(nextDrafts);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setError(err instanceof BrowserApiError ? err.message : 'Unable to load vendor inventory.');
    } finally {
      setLoading(false);
    }
  }, [page, search, stockFilter]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadInventory();
    }, 150);
    return () => {
      clearTimeout(timer);
      abortRef.current?.abort();
    };
  }, [loadInventory]);

  const handleStockUpdate = async (offer: VendorOfferResponse) => {
    setError(null);
    setSuccess(null);
    const raw = draftQuantities[offer.id] ?? String(offer.stockQuantity);
    const parsed = Number.parseInt(raw, 10);
    if (Number.isNaN(parsed) || parsed < 0 || !Number.isInteger(Number(raw))) {
      setError(`Invalid stock quantity for ${offer.vendorSku}. Enter a whole non-negative integer.`);
      return;
    }
    const reserved = offer.reservedQuantity ?? 0;
    if (parsed < reserved) {
      setError(
        `Cannot reduce physical stock for ${offer.vendorSku} to ${parsed} while ${reserved} unit(s) are reserved.`,
      );
      return;
    }

    setSavingId(offer.id);
    try {
      const updated = await browserApi<VendorOfferResponse>(`/vendors/me/offers/${offer.id}`, {
        method: 'PATCH',
        body: { stockQuantity: parsed },
      });
      setOffers((prev) => prev.map((o) => (o.id === offer.id ? updated : o)));
      setDraftQuantities((prev) => ({ ...prev, [offer.id]: String(updated.stockQuantity) }));
      setSuccess(
        `Updated physical stock for ${updated.vendorSku} to ${updated.stockQuantity} (${updated.availableQuantity} available).`,
      );
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Failed to update stock quantity.');
    } finally {
      setSavingId(null);
    }
  };

  const totalPhysical = offers.reduce((s, o) => s + o.stockQuantity, 0);
  const totalReserved = offers.reduce((s, o) => s + (o.reservedQuantity ?? 0), 0);
  const totalAvailable = offers.reduce(
    (s, o) => s + (o.availableQuantity ?? Math.max(0, o.stockQuantity - (o.reservedQuantity ?? 0))),
    0,
  );
  const outOfStockCount = offers.filter(
    (o) => (o.availableQuantity ?? Math.max(0, o.stockQuantity - (o.reservedQuantity ?? 0))) === 0,
  ).length;
  const totalPages = Math.max(1, Math.ceil(total / 20));

  return (
    <div>
      <div className="page-title-row">
        <div>
          <h1>Inventory Control</h1>
          <p>
            Authoritative stock visibility across your offers:{' '}
            <code>availableQuantity = stockQuantity - reservedQuantity</code>.
          </p>
        </div>
        <Link href="/vendor/products" className="btn btn-secondary">
          Manage Offers
        </Link>
      </div>

      <AlertBanner
        tone="info"
        title="Inventory Reservation & Handover Invariants"
        message="Active and committed order reservations hold inventory without reducing physical stock. Physical stock is consumed only upon verified collection or authorized carrier handover. Returns and refunds never restock inventory automatically."
      />

      {error && <AlertBanner tone="danger" message={error} />}
      {success && <AlertBanner tone="success" message={success} />}

      <div className="stat-grid">
        <div className="stat-card">
          <div className="stat-label">Physical Stock</div>
          <div className="stat-value">{totalPhysical}</div>
          <div className="stat-meta">Units on hand across visible offers</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Reserved Stock</div>
          <div className="stat-value">{totalReserved}</div>
          <div className="stat-meta">Held by active or committed orders</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Available Stock</div>
          <div className="stat-value">{totalAvailable}</div>
          <div className="stat-meta">Purchasable quantity (Physical − Reserved)</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Out of Stock</div>
          <div className="stat-value">{outOfStockCount}</div>
          <div className="stat-meta">Offers with 0 available units</div>
        </div>
      </div>

      <section className="panel">
        <div className="filter-bar">
          <div className="form-field" style={{ minWidth: '240px', flex: 1 }}>
            <label htmlFor="inv-search" className="form-label">
              Search by product or SKU
            </label>
            <input
              id="inv-search"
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
            <label htmlFor="inv-stock-filter" className="form-label">
              Availability
            </label>
            <select
              id="inv-stock-filter"
              className="form-select"
              value={stockFilter}
              onChange={(e) => {
                setStockFilter(e.target.value as 'ALL' | 'IN_STOCK' | 'OUT_OF_STOCK');
                setPage(1);
              }}
            >
              <option value="ALL">All offers</option>
              <option value="IN_STOCK">In stock</option>
              <option value="OUT_OF_STOCK">Out of stock</option>
            </select>
          </div>
        </div>

        {loading ? (
          <LoadingState label="Loading inventory…" />
        ) : offers.length === 0 ? (
          <EmptyState
            title="No matching offers"
            description="Adjust your search or create an offer to manage stock."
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
                    <th>Product & SKU</th>
                    <th>Price</th>
                    <th>Physical</th>
                    <th>Reserved</th>
                    <th>Available</th>
                    <th>Status</th>
                    <th>Adjust Physical Stock</th>
                  </tr>
                </thead>
                <tbody>
                  {offers.map((offer) => {
                    const reserved = offer.reservedQuantity ?? 0;
                    const available =
                      offer.availableQuantity ?? Math.max(0, offer.stockQuantity - reserved);
                    const isArchived = offer.status === 'ARCHIVED';
                    return (
                      <tr key={offer.id}>
                        <td>
                          <strong>{offer.product?.name ?? offer.productId}</strong>
                          <div style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>
                            <code>{offer.vendorSku}</code> · {formatConditionLabel(offer.condition)}
                          </div>
                        </td>
                        <td>{formatKes(offer.priceMinor)}</td>
                        <td>{offer.stockQuantity}</td>
                        <td>{reserved}</td>
                        <td>
                          <strong
                            style={{
                              color: available === 0 ? 'var(--danger)' : 'var(--color-success)',
                            }}
                          >
                            {available}
                          </strong>
                          {available === 0 && (
                            <div style={{ fontSize: '0.75rem', color: 'var(--danger)' }}>
                              Out of stock
                            </div>
                          )}
                        </td>
                        <td>
                          <StatusBadge status={offer.status} />
                        </td>
                        <td>
                          {isArchived ? (
                            <span style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>
                              Archived (locked)
                            </span>
                          ) : (
                            <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                              <input
                                type="number"
                                min={reserved}
                                aria-label={`Physical stock for ${offer.vendorSku}`}
                                className="form-input"
                                style={{ width: '90px' }}
                                value={draftQuantities[offer.id] ?? String(offer.stockQuantity)}
                                onChange={(e) =>
                                  setDraftQuantities((prev) => ({
                                    ...prev,
                                    [offer.id]: e.target.value,
                                  }))
                                }
                                disabled={savingId === offer.id}
                              />
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                disabled={savingId === offer.id}
                                onClick={() => void handleStockUpdate(offer)}
                              >
                                {savingId === offer.id ? 'Saving…' : 'Update'}
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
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

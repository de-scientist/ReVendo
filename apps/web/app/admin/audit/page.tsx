'use client';

import { useCallback, useEffect, useState } from 'react';
import type { AdminAuditLogItem, AdminAuditLogListResponse } from '@revendo/contracts';
import { AlertBanner, EmptyState, LoadingState } from '../../../src/components/ui/States';
import { BrowserApiError, browserApi, buildQs } from '../../../src/lib/browser-api';

export default function AdminAuditPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [entries, setEntries] = useState<AdminAuditLogItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [entityType, setEntityType] = useState('');
  const [action, setAction] = useState('');

  const loadAudit = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = buildQs({
        page,
        pageSize: 25,
        entityType: entityType.trim() || undefined,
        action: action.trim() || undefined,
      });
      const res = await browserApi<AdminAuditLogListResponse>(`/admin/audit${qs}`);
      setEntries(res.data);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Unable to load audit log.');
    } finally {
      setLoading(false);
    }
  }, [page, entityType, action]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadAudit();
    }, 200);
    return () => clearTimeout(timer);
  }, [loadAudit]);

  const totalPages = Math.max(1, Math.ceil(total / 25));

  return (
    <div>
      <div className="page-title-row">
        <div>
          <h1>Audit Log</h1>
          <p>Read-only trail of operational, moderation, and governance events.</p>
        </div>
      </div>

      {error && <AlertBanner tone="danger" message={error} />}

      <section className="panel">
        <div className="filter-bar">
          <div className="form-field" style={{ minWidth: '200px' }}>
            <label htmlFor="audit-entity" className="form-label">
              Entity Type
            </label>
            <select
              id="audit-entity"
              className="form-select"
              value={entityType}
              onChange={(e) => {
                setEntityType(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All entities</option>
              <option value="VendorApplication">VendorApplication</option>
              <option value="SellerProfile">SellerProfile</option>
              <option value="Shop">Shop</option>
              <option value="Product">Product</option>
              <option value="ProductOffer">ProductOffer</option>
              <option value="MediaAsset">MediaAsset</option>
              <option value="User">User</option>
            </select>
          </div>

          <div className="form-field" style={{ flex: 1, minWidth: '220px' }}>
            <label htmlFor="audit-action" className="form-label">
              Action Filter
            </label>
            <input
              id="audit-action"
              type="search"
              className="form-input"
              placeholder="e.g. APPROVE, REJECT, SUSPEND"
              value={action}
              onChange={(e) => {
                setAction(e.target.value);
                setPage(1);
              }}
            />
          </div>
        </div>

        {loading ? (
          <LoadingState label="Loading audit trail…" />
        ) : entries.length === 0 ? (
          <EmptyState title="No audit records found" description="Try adjusting your filters." />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Timestamp</th>
                    <th>Actor</th>
                    <th>Action</th>
                    <th>Target</th>
                    <th>Summary</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((entry) => (
                    <tr key={entry.id}>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {new Date(entry.createdAt).toLocaleString()}
                      </td>
                      <td>
                        <div>{entry.actorName ?? 'System'}</div>
                        {entry.actorEmail && (
                          <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
                            {entry.actorEmail}
                          </div>
                        )}
                      </td>
                      <td>
                        <code>{entry.action}</code>
                      </td>
                      <td>
                        {entry.entityType} <code>{entry.entityId}</code>
                      </td>
                      <td style={{ fontSize: '0.82rem', color: 'var(--muted)' }}>
                        {entry.summary ? JSON.stringify(entry.summary) : '—'}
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

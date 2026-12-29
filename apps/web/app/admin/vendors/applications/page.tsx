'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import type {
  AdminVendorApplicationListResponse,
  VendorApplicationResponse,
} from '@revendo/contracts';
import { AlertBanner, EmptyState, LoadingState } from '../../../../src/components/ui/States';
import { StatusBadge } from '../../../../src/components/ui/StatusBadge';
import { BrowserApiError, browserApi, buildQs } from '../../../../src/lib/browser-api';

export default function AdminVendorApplicationsPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [apps, setApps] = useState<VendorApplicationResponse[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');

  const loadApps = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = buildQs({
        page,
        pageSize: 20,
        status: status || undefined,
      });
      const res = await browserApi<AdminVendorApplicationListResponse>(
        `/admin/vendors/applications${qs}`,
      );
      setApps(res.data);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Unable to load applications.');
    } finally {
      setLoading(false);
    }
  }, [page, status]);

  useEffect(() => {
    void loadApps();
  }, [loadApps]);

  const totalPages = Math.max(1, Math.ceil(total / 20));

  return (
    <div>
      <div className="page-title-row">
        <div>
          <h1>Vendor Applications</h1>
          <p>Review, approve, or reject vendor onboarding applications.</p>
        </div>
        <Link href="/admin/vendors" className="btn btn-secondary">
          All Vendors
        </Link>
      </div>

      {error && <AlertBanner tone="danger" message={error} />}

      <section className="panel">
        <div className="filter-bar">
          <div className="form-field" style={{ minWidth: '200px' }}>
            <label htmlFor="app-status-filter" className="form-label">
              Filter by Status
            </label>
            <select
              id="app-status-filter"
              className="form-select"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All statuses</option>
              <option value="PENDING_REVIEW">Pending Review</option>
              <option value="APPROVED">Approved</option>
              <option value="REJECTED">Rejected</option>
              <option value="DRAFT">Draft</option>
              <option value="WITHDRAWN">Withdrawn</option>
              <option value="SUSPENDED">Suspended</option>
            </select>
          </div>
        </div>

        {loading ? (
          <LoadingState label="Loading applications…" />
        ) : apps.length === 0 ? (
          <EmptyState
            title="No applications found"
            description="No vendor applications match the selected status filter."
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Business Name</th>
                    <th>Location</th>
                    <th>Submitted</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {apps.map((app) => (
                    <tr key={app.id}>
                      <td>
                        <strong>{app.businessName}</strong>
                      </td>
                      <td>
                        {app.town}, {app.county}
                      </td>
                      <td>
                        {app.submittedAt
                          ? new Date(app.submittedAt).toLocaleDateString()
                          : 'Not submitted'}
                      </td>
                      <td>
                        <StatusBadge status={app.status} />
                      </td>
                      <td>
                        <Link
                          href={`/admin/vendors/applications/${app.id}`}
                          className="btn btn-primary btn-sm"
                        >
                          Review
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

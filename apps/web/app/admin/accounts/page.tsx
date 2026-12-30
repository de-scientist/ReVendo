'use client';

import { useCallback, useEffect, useState } from 'react';
import type {
  AdminAccountDetail,
  AdminAccountListResponse,
  AdminAccountSummary,
} from '@revendo/contracts';
import { AlertBanner, EmptyState, LoadingState } from '../../../src/components/ui/States';
import { Badge, type BadgeTone } from '../../../src/components/ui/StatusBadge';
import { BrowserApiError, browserApi, buildQs } from '../../../src/lib/browser-api';

const STATUS_TONE: Record<string, BadgeTone> = {
  ACTIVE: 'success',
  PENDING_VERIFICATION: 'warning',
  SUSPENDED: 'danger',
  DEACTIVATED: 'neutral',
};

export default function AdminAccountsPage() {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [accounts, setAccounts] = useState<AdminAccountSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [role, setRole] = useState('');
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');

  const [selected, setSelected] = useState<AdminAccountDetail | null>(null);
  const [actionReason, setActionReason] = useState('');
  const [confirmAction, setConfirmAction] = useState<'suspend' | 'reactivate' | 'revoke' | null>(null);

  const loadAccounts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = buildQs({
        page,
        pageSize: 20,
        role: role || undefined,
        status: status || undefined,
        q: q.trim() || undefined,
      });
      const res = await browserApi<AdminAccountListResponse>(`/admin/accounts${qs}`);
      setAccounts(res.data);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Unable to load accounts.');
    } finally {
      setLoading(false);
    }
  }, [page, role, status, q]);

  useEffect(() => {
    const timer = setTimeout(() => void loadAccounts(), 200);
    return () => clearTimeout(timer);
  }, [loadAccounts]);

  const inspectAccount = async (userId: string) => {
    setError(null);
    setConfirmAction(null);
    setActionReason('');
    try {
      const detail = await browserApi<AdminAccountDetail>(`/admin/accounts/${userId}`);
      setSelected(detail);
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Unable to load account detail.');
    }
  };

  const executeAccountAction = async () => {
    if (!selected || !confirmAction) return;
    if (actionReason.trim().length < 5) {
      setError('Provide a governance reason (at least 5 characters).');
      return;
    }

    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const endpoint =
        confirmAction === 'suspend'
          ? `/admin/accounts/${selected.id}/suspend`
          : confirmAction === 'reactivate'
            ? `/admin/accounts/${selected.id}/reactivate`
            : `/admin/accounts/${selected.id}/revoke-sessions`;

      const updated = await browserApi<AdminAccountDetail>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ reason: actionReason.trim() }),
      });
      setSelected(updated);
      setConfirmAction(null);
      setActionReason('');
      setNotice(`Account action (${confirmAction}) recorded and audited.`);
      await loadAccounts();
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Account action failed.');
    } finally {
      setBusy(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / 20));

  return (
    <div style={{ display: 'grid', gap: '20px' }}>
      <div className="page-title-row">
        <div>
          <h1>Account Governance</h1>
          <p>Inspect buyer, vendor, and administrator accounts, active sessions, and lifecycle status.</p>
        </div>
      </div>

      {error && <AlertBanner tone="danger" message={error} />}
      {notice && <AlertBanner tone="success" message={notice} />}

      <section className="panel">
        <div className="filter-bar">
          <div className="form-field" style={{ minWidth: '220px' }}>
            <label htmlFor="acc-search" className="form-label">Search Email or Name</label>
            <input
              id="acc-search"
              className="form-input"
              value={q}
              onChange={(e) => { setQ(e.target.value); setPage(1); }}
              placeholder="e.g. amina@revendo.co.ke"
            />
          </div>
          <div className="form-field" style={{ minWidth: '150px' }}>
            <label htmlFor="acc-role" className="form-label">Role</label>
            <select
              id="acc-role"
              className="form-select"
              value={role}
              onChange={(e) => { setRole(e.target.value); setPage(1); }}
            >
              <option value="">All roles</option>
              <option value="USER">USER (Buyer/Vendor)</option>
              <option value="SUPPORT">SUPPORT</option>
              <option value="ADMIN">ADMIN</option>
            </select>
          </div>
          <div className="form-field" style={{ minWidth: '170px' }}>
            <label htmlFor="acc-status" className="form-label">Status</label>
            <select
              id="acc-status"
              className="form-select"
              value={status}
              onChange={(e) => { setStatus(e.target.value); setPage(1); }}
            >
              <option value="">All statuses</option>
              <option value="ACTIVE">ACTIVE</option>
              <option value="PENDING_VERIFICATION">PENDING_VERIFICATION</option>
              <option value="SUSPENDED">SUSPENDED</option>
              <option value="DEACTIVATED">DEACTIVATED</option>
            </select>
          </div>
        </div>

        {loading ? (
          <LoadingState label="Loading accounts..." />
        ) : accounts.length === 0 ? (
          <EmptyState title="No matching accounts" description="Adjust search or filter criteria." />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Account</th>
                    <th>Role</th>
                    <th>Status</th>
                    <th>Active Sessions</th>
                    <th>Vendor Profile</th>
                    <th>Registered</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {accounts.map((acc) => (
                    <tr key={acc.id}>
                      <td>
                        <strong>{acc.displayName}</strong>
                        <div className="stat-meta">{acc.email}</div>
                      </td>
                      <td>
                        <Badge tone="info">{acc.role}</Badge>
                      </td>
                      <td>
                        <Badge tone={STATUS_TONE[acc.status] ?? 'neutral'}>{acc.status}</Badge>
                      </td>
                      <td>{acc.activeSessionCount}</td>
                      <td>{acc.vendorProfile ? `${acc.vendorProfile.shopName} (${acc.vendorProfile.status})` : '—'}</td>
                      <td>{new Date(acc.createdAt).toLocaleDateString()}</td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => void inspectAccount(acc.id)}
                        >
                          Inspect
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="pagination-row">
              <span className="stat-meta">Page {page} of {totalPages} · {total} accounts</span>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button type="button" className="btn btn-secondary btn-sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</button>
                <button type="button" className="btn btn-secondary btn-sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Next</button>
              </div>
            </div>
          </>
        )}
      </section>

      {selected && (
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Account Detail: {selected.displayName}</h2>
              <p className="panel-subtitle">
                {selected.email} · ID <code>{selected.id}</code> · Audit events: {selected.recentAuditCount}
              </p>
            </div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSelected(null)}>
              Close
            </button>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '16px' }}>
            {selected.status === 'ACTIVE' && (
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => setConfirmAction('suspend')}
              >
                Suspend Account
              </button>
            )}
            {selected.status === 'SUSPENDED' && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setConfirmAction('reactivate')}
              >
                Reactivate Account
              </button>
            )}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setConfirmAction('revoke')}
            >
              Revoke Active Sessions
            </button>
          </div>

          {confirmAction && (
            <div style={{ padding: '14px', border: '1px solid var(--border)', borderRadius: '8px', marginBottom: '16px' }}>
              <p style={{ margin: '0 0 8px', fontWeight: 600 }}>
                Confirm {confirmAction === 'suspend' ? 'Account Suspension (revokes all sessions)' : confirmAction === 'reactivate' ? 'Account Reactivation' : 'Session Revocation'}
              </p>
              <div className="form-field" style={{ marginBottom: '10px' }}>
                <label htmlFor="acc-action-reason" className="form-label">Audit Reason (required)</label>
                <input
                  id="acc-action-reason"
                  className="form-input"
                  value={actionReason}
                  onChange={(e) => setActionReason(e.target.value)}
                  placeholder="Enter reason for audit log..."
                />
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => void executeAccountAction()}>
                  {busy ? 'Applying...' : 'Confirm'}
                </button>
                <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => setConfirmAction(null)}>
                  Cancel
                </button>
              </div>
            </div>
          )}

          <h3 style={{ fontSize: '0.95rem', marginBottom: '8px' }}>Recent Sessions (Metadata Only)</h3>
          {selected.sessions.length === 0 ? (
            <p className="stat-meta">No recorded sessions.</p>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Session ID</th>
                    <th>IP</th>
                    <th>User Agent</th>
                    <th>Expires</th>
                    <th>Revoked</th>
                  </tr>
                </thead>
                <tbody>
                  {selected.sessions.map((s) => (
                    <tr key={s.id}>
                      <td><code>{s.id}</code></td>
                      <td>{s.ipAddress ?? '—'}</td>
                      <td style={{ maxWidth: '240px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.userAgent ?? '—'}</td>
                      <td>{new Date(s.expiresAt).toLocaleString()}</td>
                      <td>{s.revokedAt ? new Date(s.revokedAt).toLocaleString() : 'Active'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

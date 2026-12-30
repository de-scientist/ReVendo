'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  ADMIN_PERMISSIONS,
  type AdminAccountListResponse,
  type AdminAccountSummary,
  type AdminPermission,
  type AdminPermissionScope,
} from '@revendo/contracts';
import { AlertBanner, EmptyState, LoadingState } from '../../../src/components/ui/States';
import { Badge } from '../../../src/components/ui/StatusBadge';
import { BrowserApiError, browserApi } from '../../../src/lib/browser-api';

const PERMISSION_CATEGORIES: { title: string; permissions: AdminPermission[] }[] = [
  { title: 'Platform', permissions: ['ADMIN_PLATFORM_READ', 'ADMIN_PLATFORM_MANAGE'] },
  {
    title: 'Vendor Governance',
    permissions: ['ADMIN_VENDOR_READ', 'ADMIN_VENDOR_REVIEW', 'ADMIN_VENDOR_APPROVE', 'ADMIN_VENDOR_SUSPEND'],
  },
  { title: 'Catalogue Governance', permissions: ['ADMIN_CATALOGUE_READ', 'ADMIN_CATALOGUE_MODERATE'] },
  { title: 'Account Administration', permissions: ['ADMIN_ACCOUNT_READ', 'ADMIN_ACCOUNT_MANAGE'] },
  {
    title: 'Orders & Fulfillment',
    permissions: ['ADMIN_ORDER_READ', 'ADMIN_ORDER_INTERVENE', 'ADMIN_FULFILLMENT_READ', 'ADMIN_FULFILLMENT_MANAGE'],
  },
  {
    title: 'Returns & Disputes',
    permissions: ['ADMIN_RETURN_READ', 'ADMIN_RETURN_REVIEW', 'ADMIN_DISPUTE_READ', 'ADMIN_DISPUTE_RESOLVE'],
  },
  {
    title: 'Financial Operations (Maker/Checker)',
    permissions: ['ADMIN_FINANCE_READ', 'ADMIN_FINANCE_PREPARE', 'ADMIN_FINANCE_APPROVE', 'ADMIN_FINANCE_RECONCILE'],
  },
  { title: 'Operations & Queues', permissions: ['ADMIN_OPERATIONS_READ', 'ADMIN_OPERATIONS_MANAGE'] },
  { title: 'Audit & Permissions', permissions: ['ADMIN_AUDIT_READ', 'ADMIN_PERMISSION_MANAGE'] },
];

export default function AdminPermissionsPage() {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [admins, setAdmins] = useState<AdminAccountSummary[]>([]);

  const [editingAdmin, setEditingAdmin] = useState<AdminAccountSummary | null>(null);
  const [scope, setScope] = useState<AdminPermissionScope>('SCOPED');
  const [selectedPerms, setSelectedPerms] = useState<Set<AdminPermission>>(new Set());
  const [note, setNote] = useState('');

  const loadAdmins = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await browserApi<AdminAccountListResponse>('/admin/accounts?role=ADMIN&page=1&pageSize=50');
      setAdmins(res.data);
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Unable to load administrator accounts.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAdmins();
  }, [loadAdmins]);

  const startEdit = (admin: AdminAccountSummary) => {
    setEditingAdmin(admin);
    setScope(admin.adminPermissionScope);
    setSelectedPerms(new Set(admin.adminPermissions));
    setNote('');
    setError(null);
    setNotice(null);
  };

  const togglePerm = (perm: AdminPermission) => {
    setSelectedPerms((prev) => {
      const next = new Set(prev);
      if (next.has(perm)) next.delete(perm);
      else next.add(perm);
      return next;
    });
  };

  const savePermissions = async () => {
    if (!editingAdmin) return;
    if (note.trim().length < 5) {
      setError('Provide an audit note (at least 5 characters) describing this permission change.');
      return;
    }

    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await browserApi(`/admin/accounts/${editingAdmin.id}/permissions`, {
        method: 'POST',
        body: JSON.stringify({
          adminPermissionScope: scope,
          permissions: Array.from(selectedPerms),
          note: note.trim(),
        }),
      });
      setNotice(`Updated administrative permissions for ${editingAdmin.email}.`);
      setEditingAdmin(null);
      await loadAdmins();
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Unable to update permissions.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: 'grid', gap: '20px' }}>
      <div className="page-title-row">
        <div>
          <h1>Administrative Permissions &amp; Least Privilege</h1>
          <p>
            Manage granular administrator permissions and enforce financial maker/checker separation.
            Administrators cannot modify their own permissions.
          </p>
        </div>
      </div>

      <AlertBanner
        tone="info"
        message="Maker/Checker Guardrail: Settlement preparation (ADMIN_FINANCE_PREPARE) and approval (ADMIN_FINANCE_APPROVE) are separate capabilities, and self-approval is always blocked at the service layer."
      />

      {error && <AlertBanner tone="danger" message={error} />}
      {notice && <AlertBanner tone="success" message={notice} />}

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Administrator Accounts</h2>
            <p className="panel-subtitle">
              SCOPED accounts are strictly restricted to their granted permissions; UNSCOPED_LEGACY preserves backward compatibility for bootstrap admins.
            </p>
          </div>
        </div>

        {loading ? (
          <LoadingState label="Loading administrators..." />
        ) : admins.length === 0 ? (
          <EmptyState title="No administrator accounts" description="No ADMIN accounts found." />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Administrator</th>
                  <th>Scope</th>
                  <th>Granted Permissions</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {admins.map((admin) => (
                  <tr key={admin.id}>
                    <td>
                      <strong>{admin.displayName}</strong>
                      <div className="stat-meta">{admin.email}</div>
                    </td>
                    <td>
                      <Badge tone={admin.adminPermissionScope === 'SCOPED' ? 'success' : 'warning'}>
                        {admin.adminPermissionScope}
                      </Badge>
                    </td>
                    <td>
                      {admin.adminPermissionScope === 'UNSCOPED_LEGACY'
                        ? 'Legacy full-admin compatibility'
                        : admin.adminPermissions.length === 0
                          ? 'None'
                          : `${admin.adminPermissions.length} granted (${admin.adminPermissions.slice(0, 3).join(', ')}${admin.adminPermissions.length > 3 ? '…' : ''})`}
                    </td>
                    <td>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => startEdit(admin)}>
                        Configure
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {editingAdmin && (
        <section className="panel" style={{ display: 'grid', gap: '16px' }}>
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Configure Permissions: {editingAdmin.email}</h2>
              <p className="panel-subtitle">Select least-privilege permissions for this administrator.</p>
            </div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditingAdmin(null)}>
              Cancel
            </button>
          </div>

          <div className="form-field" style={{ maxWidth: '300px' }}>
            <label htmlFor="perm-scope" className="form-label">Permission Scope</label>
            <select
              id="perm-scope"
              className="form-select"
              value={scope}
              onChange={(e) => setScope(e.target.value as AdminPermissionScope)}
            >
              <option value="SCOPED">SCOPED (Least Privilege)</option>
              <option value="UNSCOPED_LEGACY">UNSCOPED_LEGACY</option>
            </select>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '12px' }}>
            {PERMISSION_CATEGORIES.map((cat) => (
              <div key={cat.title} style={{ padding: '12px', border: '1px solid var(--border)', borderRadius: '8px' }}>
                <strong style={{ display: 'block', marginBottom: '8px', fontSize: '0.88rem' }}>{cat.title}</strong>
                <div style={{ display: 'grid', gap: '6px' }}>
                  {cat.permissions.map((perm) => (
                    <label key={perm} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.82rem' }}>
                      <input
                        type="checkbox"
                        checked={selectedPerms.has(perm)}
                        onChange={() => togglePerm(perm)}
                      />
                      <code>{perm}</code>
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="form-field">
            <label htmlFor="perm-note" className="form-label">Audit Note (required)</label>
            <input
              id="perm-note"
              className="form-input"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Reason for permission update..."
            />
          </div>

          <div>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void savePermissions()}>
              {busy ? 'Saving...' : 'Save Permissions'}
            </button>
          </div>
        </section>
      )}

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Registered Permission Catalog ({ADMIN_PERMISSIONS.length})</h2>
            <p className="panel-subtitle">All backend-enforced granular administrative permissions.</p>
          </div>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          {ADMIN_PERMISSIONS.map((p) => (
            <code key={p} style={{ padding: '4px 8px', background: 'var(--surface-alt, #f4f4f5)', borderRadius: '4px', fontSize: '0.8rem' }}>
              {p}
            </code>
          ))}
        </div>
      </section>
    </div>
  );
}

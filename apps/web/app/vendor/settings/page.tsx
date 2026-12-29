'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  type AccountSessionsResponse,
  type AuthMessageResponse,
  type PublicUser,
  UpdateAccountProfileRequestSchema,
} from '@revendo/contracts';
import { ConfirmDialog } from '../../../src/components/ui/ConfirmDialog';
import { AlertBanner, LoadingState } from '../../../src/components/ui/States';
import { BrowserApiError, browserApi } from '../../../src/lib/browser-api';

export default function VendorSettingsPage() {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [profile, setProfile] = useState<PublicUser | null>(null);
  const [sessions, setSessions] = useState<AccountSessionsResponse['sessions']>([]);
  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');
  const [revokeTarget, setRevokeTarget] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [p, s] = await Promise.all([
        browserApi<PublicUser>('/account/profile'),
        browserApi<AccountSessionsResponse>('/account/sessions'),
      ]);
      setProfile(p);
      setDisplayName(p.displayName);
      setPhone(p.phone ?? '');
      setSessions(s.sessions);
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Unable to load account settings.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const payload = {
      displayName: displayName.trim(),
      phone: phone.trim() ? phone.trim() : null,
    };
    const parsed = UpdateAccountProfileRequestSchema.safeParse(payload);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid profile details.');
      return;
    }

    setBusy(true);
    try {
      const updated = await browserApi<PublicUser>('/account/profile', {
        method: 'PATCH',
        body: parsed.data,
      });
      setProfile(updated);
      setDisplayName(updated.displayName);
      setPhone(updated.phone ?? '');
      setSuccess('Account profile updated.');
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Unable to update profile.');
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeSession = async () => {
    if (!revokeTarget) return;
    setBusy(true);
    setError(null);
    try {
      const res = await browserApi<AuthMessageResponse>(`/account/sessions/${revokeTarget}`, {
        method: 'DELETE',
      });
      setSuccess(res.message);
      setRevokeTarget(null);
      await loadSettings();
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Unable to revoke session.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <LoadingState label="Loading account settings…" />;
  }

  return (
    <div>
      <div className="page-title-row">
        <div>
          <h1>Account Settings</h1>
          <p>Manage your account profile and active login sessions.</p>
        </div>
      </div>

      {error && <AlertBanner tone="danger" message={error} />}
      {success && <AlertBanner tone="success" message={success} />}

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Profile Details</h2>
            <p className="panel-subtitle">
              Email address ({profile?.email}) is managed through verified identity flows.
            </p>
          </div>
        </div>

        <form onSubmit={handleSaveProfile} className="form-stack">
          <div className="form-grid">
            <div className="form-field">
              <label htmlFor="set-name" className="form-label">
                Display Name<span className="required-mark">*</span>
              </label>
              <input
                id="set-name"
                className="form-input"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                disabled={busy}
                required
              />
            </div>

            <div className="form-field">
              <label htmlFor="set-phone" className="form-label">
                Kenyan Mobile Number
              </label>
              <input
                id="set-phone"
                type="tel"
                placeholder="+2547XXXXXXXX"
                className="form-input"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                disabled={busy}
              />
            </div>
          </div>

          <div className="form-actions">
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'Saving…' : 'Save Profile'}
            </button>
          </div>
        </form>
      </section>

      <section className="panel" style={{ marginTop: '20px' }}>
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Active Sessions</h2>
            <p className="panel-subtitle">Revoke any unrecognized browser sessions.</p>
          </div>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Device / User Agent</th>
                <th>Created</th>
                <th>Expires</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((s) => (
                <tr key={s.id}>
                  <td>
                    <span style={{ fontSize: '0.85rem' }}>
                      {s.userAgent ?? 'Unknown browser'}
                    </span>
                    {s.isCurrent && (
                      <span className="badge badge-info" style={{ marginLeft: '8px' }}>
                        Current
                      </span>
                    )}
                  </td>
                  <td>{new Date(s.createdAt).toLocaleString()}</td>
                  <td>{new Date(s.expiresAt).toLocaleString()}</td>
                  <td>
                    {!s.isCurrent ? (
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => setRevokeTarget(s.id)}
                        disabled={busy}
                      >
                        Revoke
                      </button>
                    ) : (
                      <span style={{ color: 'var(--muted)', fontSize: '0.82rem' }}>Active</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        title="Revoke Session"
        description="This will immediately sign out that device."
        confirmLabel="Revoke Session"
        tone="danger"
        busy={busy}
        onCancel={() => setRevokeTarget(null)}
        onConfirm={handleRevokeSession}
      />
    </div>
  );
}

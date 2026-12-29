'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import type { RecoveryMessageResponse } from '@revendo/contracts';
import { AlertBanner } from '../../src/components/ui/States';
import { BrowserApiError, browserApi } from '../../src/lib/browser-api';

function PasswordResetForm() {
  const searchParams = useSearchParams();
  const [email, setEmail] = useState('');
  const [token, setToken] = useState(searchParams.get('token') ?? '');
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const handleRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setBusy(true);
    try {
      const res = await browserApi<RecoveryMessageResponse>('/auth/password-reset/request', {
        method: 'POST',
        body: { email: email.trim() },
      });
      setSuccess(res.message);
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Unable to request password reset.');
    } finally {
      setBusy(false);
    }
  };

  const handleComplete = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setBusy(true);
    try {
      const res = await browserApi<RecoveryMessageResponse>('/auth/password-reset/complete', {
        method: 'POST',
        body: { token: token.trim(), newPassword },
      });
      setSuccess(res.message);
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Unable to reset password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="auth-shell">
      <div className="auth-card">
        <h1>Reset password</h1>
        <p className="auth-subtitle">
          Request a password reset email or complete your reset using a valid token.
        </p>

        {error && <AlertBanner tone="danger" message={error} />}
        {success && <AlertBanner tone="success" message={success} />}

        <form onSubmit={handleRequest} className="form-stack">
          <div className="form-field">
            <label htmlFor="reset-email" className="form-label">
              Account email
            </label>
            <input
              id="reset-email"
              type="email"
              className="form-input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={busy}
            />
          </div>
          <button type="submit" className="btn btn-secondary" disabled={busy}>
            Send reset link
          </button>
        </form>

        <hr style={{ margin: '24px 0', border: 0, borderTop: '1px solid var(--border)' }} />

        <form onSubmit={handleComplete} className="form-stack">
          <div className="form-field">
            <label htmlFor="reset-token" className="form-label">
              Reset token
            </label>
            <input
              id="reset-token"
              type="text"
              className="form-input"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              disabled={busy}
            />
          </div>
          <div className="form-field">
            <label htmlFor="reset-password" className="form-label">
              New password (min 12 chars)
            </label>
            <input
              id="reset-password"
              type="password"
              className="form-input"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              disabled={busy}
            />
          </div>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            Update password
          </button>
        </form>

        <p style={{ marginTop: '20px', fontSize: '0.88rem' }}>
          <Link href="/login">Back to Sign in</Link>
        </p>
      </div>
    </main>
  );
}

export default function PasswordResetPage() {
  return (
    <Suspense fallback={<main className="auth-shell"><div className="auth-card">Loading…</div></main>}>
      <PasswordResetForm />
    </Suspense>
  );
}

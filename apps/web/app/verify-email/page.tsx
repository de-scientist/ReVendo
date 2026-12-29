'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import {
  type AuthMessageResponse,
  type RecoveryMessageResponse,
  VerifyEmailRequestSchema,
} from '@revendo/contracts';
import { AlertBanner } from '../../src/components/ui/States';
import { BrowserApiError, browserApi } from '../../src/lib/browser-api';

function VerifyEmailForm() {
  const searchParams = useSearchParams();
  const [token, setToken] = useState(searchParams.get('token') ?? '');
  const [resendEmail, setResendEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const parsed = VerifyEmailRequestSchema.safeParse({ token });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Verification token is required.');
      return;
    }

    setBusy(true);
    try {
      const res = await browserApi<AuthMessageResponse>('/auth/verify-email', {
        method: 'POST',
        body: parsed.data,
      });
      setSuccess(res.message);
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Email verification failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleResend = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    if (!resendEmail.trim()) {
      setError('Enter your email address to resend verification.');
      return;
    }

    setBusy(true);
    try {
      const res = await browserApi<RecoveryMessageResponse>('/auth/verification-email/resend', {
        method: 'POST',
        body: { email: resendEmail.trim() },
      });
      setSuccess(res.message);
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Unable to resend email.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="auth-shell">
      <div className="auth-card">
        <h1>Verify your email</h1>
        <p className="auth-subtitle">
          Paste the verification token from your email to activate your account.
        </p>

        {error && <AlertBanner tone="danger" message={error} />}
        {success && (
          <AlertBanner
            tone="success"
            message={success}
            action={
              <Link href="/login" className="btn btn-primary btn-sm">
                Sign in
              </Link>
            }
          />
        )}

        <form onSubmit={handleVerify} className="form-stack">
          <div className="form-field">
            <label htmlFor="verify-token" className="form-label">
              Verification token<span className="required-mark">*</span>
            </label>
            <input
              id="verify-token"
              type="text"
              className="form-input"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              disabled={busy}
            />
          </div>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Verifying…' : 'Verify email'}
          </button>
        </form>

        <hr style={{ margin: '24px 0', border: 0, borderTop: '1px solid var(--border)' }} />

        <form onSubmit={handleResend} className="form-stack">
          <div className="form-field">
            <label htmlFor="resend-email" className="form-label">
              Need a new verification email?
            </label>
            <input
              id="resend-email"
              type="email"
              placeholder="you@example.com"
              className="form-input"
              value={resendEmail}
              onChange={(e) => setResendEmail(e.target.value)}
              disabled={busy}
            />
          </div>
          <button type="submit" className="btn btn-secondary" disabled={busy}>
            Resend verification email
          </button>
        </form>
      </div>
    </main>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense fallback={<main className="auth-shell"><div className="auth-card">Loading…</div></main>}>
      <VerifyEmailForm />
    </Suspense>
  );
}

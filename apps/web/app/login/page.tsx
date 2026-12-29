'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { LoginRequestSchema, type PublicUser } from '@revendo/contracts';
import { AlertBanner } from '../../src/components/ui/States';
import { BrowserApiError, browserApi } from '../../src/lib/browser-api';

function safeNextPath(raw: string | null): string | null {
  if (!raw) return null;
  if (raw.startsWith('/') && !raw.startsWith('//')) return raw;
  return null;
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const expired = searchParams.get('expired') === '1';
  const verified = searchParams.get('verified') === '1';
  const nextPath = safeNextPath(searchParams.get('next'));

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const parsed = LoginRequestSchema.safeParse({ email, password });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Please enter a valid email and password.');
      return;
    }

    setBusy(true);
    try {
      const user = await browserApi<PublicUser>('/auth/login', {
        method: 'POST',
        body: parsed.data,
      });

      const target =
        nextPath ??
        (user.capabilities.includes('ADMIN')
          ? '/admin'
          : user.capabilities.includes('VENDOR') || user.capabilities.includes('BUYER')
            ? '/vendor'
            : '/products');

      router.push(target);
      router.refresh();
    } catch (err) {
      setError(
        err instanceof BrowserApiError
          ? err.message
          : 'Unable to sign in right now. Please try again.',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="auth-shell">
      <div className="auth-card">
        <h1>Sign in to ReVendo</h1>
        <p className="auth-subtitle">
          Access your buyer account, vendor portal, or administrator console.
        </p>

        {expired && (
          <AlertBanner
            tone="warning"
            message="Your session has expired. Please sign in again to continue."
          />
        )}

        {verified && (
          <AlertBanner
            tone="success"
            message="Your email has been verified. You can now sign in."
          />
        )}

        {error && <AlertBanner tone="danger" message={error} />}

        <form onSubmit={handleSubmit} className="form-stack" noValidate>
          <div className="form-field">
            <label htmlFor="login-email" className="form-label">
              Email address<span className="required-mark">*</span>
            </label>
            <input
              id="login-email"
              type="email"
              autoComplete="email"
              className="form-input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              disabled={busy}
            />
          </div>

          <div className="form-field">
            <label htmlFor="login-password" className="form-label">
              Password<span className="required-mark">*</span>
            </label>
            <input
              id="login-password"
              type="password"
              autoComplete="current-password"
              className="form-input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              disabled={busy}
            />
          </div>

          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>

        <div
          style={{
            marginTop: '20px',
            display: 'flex',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap',
            fontSize: '0.88rem',
          }}
        >
          <Link href="/register">Create an account</Link>
          <Link href="/password-reset">Forgot password?</Link>
        </div>
      </div>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<main className="auth-shell"><div className="auth-card">Loading…</div></main>}>
      <LoginForm />
    </Suspense>
  );
}

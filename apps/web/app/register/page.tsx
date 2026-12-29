'use client';

import Link from 'next/link';
import { useState } from 'react';
import { type AuthMessageResponse, RegisterRequestSchema } from '@revendo/contracts';
import { AlertBanner } from '../../src/components/ui/States';
import { BrowserApiError, browserApi } from '../../src/lib/browser-api';

export default function RegisterPage() {
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    const payload = {
      displayName,
      email,
      password,
      ...(phone.trim() ? { phone: phone.trim() } : {}),
    };

    const parsed = RegisterRequestSchema.safeParse(payload);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Please check your registration details.');
      return;
    }

    setBusy(true);
    try {
      const res = await browserApi<AuthMessageResponse>('/auth/register', {
        method: 'POST',
        body: parsed.data,
      });
      setSuccessMsg(res.message);
    } catch (err) {
      setError(
        err instanceof BrowserApiError
          ? err.message
          : 'Registration failed. Please try again.',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="auth-shell">
      <div className="auth-card">
        <h1>Create a ReVendo account</h1>
        <p className="auth-subtitle">
          Register to browse, save, or apply to become an approved vendor on ReVendo.
        </p>

        {error && <AlertBanner tone="danger" message={error} />}
        {successMsg && (
          <AlertBanner
            tone="success"
            message={successMsg}
            action={
              <Link href="/verify-email" className="btn btn-secondary btn-sm">
                Verify email
              </Link>
            }
          />
        )}

        <form onSubmit={handleSubmit} className="form-stack" noValidate>
          <div className="form-field">
            <label htmlFor="reg-name" className="form-label">
              Full name or display name<span className="required-mark">*</span>
            </label>
            <input
              id="reg-name"
              type="text"
              className="form-input"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              required
              disabled={busy}
            />
          </div>

          <div className="form-field">
            <label htmlFor="reg-email" className="form-label">
              Email address<span className="required-mark">*</span>
            </label>
            <input
              id="reg-email"
              type="email"
              className="form-input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              disabled={busy}
            />
          </div>

          <div className="form-field">
            <label htmlFor="reg-phone" className="form-label">
              Kenyan mobile number (optional)
            </label>
            <input
              id="reg-phone"
              type="tel"
              placeholder="+2547XXXXXXXX or 07XXXXXXXX"
              className="form-input"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              disabled={busy}
            />
          </div>

          <div className="form-field">
            <label htmlFor="reg-password" className="form-label">
              Password<span className="required-mark">*</span>
            </label>
            <input
              id="reg-password"
              type="password"
              className="form-input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              disabled={busy}
            />
            <span className="form-hint">Minimum 12 characters.</span>
          </div>

          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Creating account…' : 'Create account'}
          </button>
        </form>

        <p style={{ marginTop: '20px', fontSize: '0.88rem' }}>
          Already have an account? <Link href="/login">Sign in</Link>
        </p>
      </div>
    </main>
  );
}

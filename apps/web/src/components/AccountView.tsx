'use client';

import Link from 'next/link';
import React, { useState } from 'react';
import type { AccountSessionsResponse, PublicUser } from '@revendo/contracts';
import {
  revokeAccountSessionClient,
  updateAccountProfileClient,
} from '../lib/account-api';
import { BrowserApiError } from '../lib/browser-api';
import { AlertBanner } from './ui/States';
import { Badge } from './ui/StatusBadge';

export function AccountView({
  initialProfile,
  initialSessions,
}: {
  initialProfile: PublicUser;
  initialSessions: AccountSessionsResponse | null;
}) {
  const [profile, setProfile] = useState<PublicUser>(initialProfile);
  const [displayName, setDisplayName] = useState<string>(initialProfile.displayName ?? '');
  const [phone, setPhone] = useState<string>(initialProfile.phone ?? '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMessage, setProfileMessage] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);

  const [sessions, setSessions] = useState(initialSessions?.sessions ?? []);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [sessionMessage, setSessionMessage] = useState<string | null>(null);

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    setProfileMessage(null);
    setProfileError(null);
    try {
      const updated = await updateAccountProfileClient({
        displayName: displayName.trim() || undefined,
        phone: phone.trim() ? phone.trim() : null,
      });
      setProfile(updated);
      setProfileMessage('Profile updated successfully.');
    } catch (err) {
      setProfileError(
        err instanceof BrowserApiError ? err.message : 'Unable to update profile right now.',
      );
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleRevokeSession(sessionId: string) {
    setRevokingId(sessionId);
    setSessionMessage(null);
    try {
      await revokeAccountSessionClient(sessionId);
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      setSessionMessage('Session revoked.');
    } catch (err) {
      setProfileError(
        err instanceof BrowserApiError ? err.message : 'Unable to revoke session.',
      );
    } finally {
      setRevokingId(null);
    }
  }

  return (
    <div className="account-grid">
      <nav className="account-nav" aria-label="Account sections">
        <a href="#overview" className="active">
          Account Overview
        </a>
        <a href="#profile">Profile Details</a>
        <a href="#security">Security &amp; Sessions</a>
        <Link href="/orders">Orders &amp; Fulfillment</Link>
        <Link href="/cart">Shopping Cart</Link>
        <Link href="/notifications">Notifications</Link>
        <Link href="/password-reset">Reset Password</Link>
      </nav>

      <div className="form-stack">
        <section id="overview" className="panel">
          <div className="checkout-vendor-header">
            <div>
              <h2 style={{ margin: '0 0 4px' }}>
                {profile.displayName || profile.email}
              </h2>
              <p style={{ margin: 0, color: 'var(--color-text-secondary)', fontSize: '0.92rem' }}>
                {profile.email}
                {profile.phone ? ` · ${profile.phone}` : ''}
              </p>
            </div>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <Badge tone={profile.emailVerifiedAt ? 'success' : 'warning'}>
                {profile.emailVerifiedAt ? 'Email Verified' : 'Email Unverified'}
              </Badge>
              <Badge tone="info">{profile.status}</Badge>
            </div>
          </div>

          <div className="hero-actions" style={{ marginTop: '16px' }}>
            <Link href="/orders" className="btn btn-primary btn-sm">
              Track My Orders
            </Link>
            <Link href="/cart" className="btn btn-secondary btn-sm">
              View Shopping Cart
            </Link>
            <Link href="/notifications" className="btn btn-secondary btn-sm">
              Notifications
            </Link>
          </div>
        </section>

        <section id="profile" className="panel">
          <h2 style={{ margin: '0 0 12px' }}>Profile Details</h2>
          {profileMessage && <AlertBanner tone="success" message={profileMessage} />}
          {profileError && <AlertBanner tone="danger" message={profileError} />}

          <form onSubmit={handleSaveProfile} className="form-stack" style={{ marginTop: '12px' }}>
            <div>
              <label htmlFor="account-email" className="form-label">
                Email Address
              </label>
              <input
                id="account-email"
                type="email"
                value={profile.email}
                disabled
                className="filter-input"
              />
            </div>

            <div>
              <label htmlFor="account-display-name" className="form-label">
                Display Name
              </label>
              <input
                id="account-display-name"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                maxLength={100}
                className="filter-input"
              />
            </div>

            <div>
              <label htmlFor="account-phone" className="form-label">
                Phone Number (Kenya)
              </label>
              <input
                id="account-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+2547..."
                maxLength={32}
                className="filter-input"
              />
            </div>

            <div>
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                disabled={savingProfile}
              >
                {savingProfile ? 'Saving...' : 'Save Profile'}
              </button>
            </div>
          </form>
        </section>

        <section id="security" className="panel">
          <div className="section-header-row">
            <h2 style={{ margin: 0 }}>Active Sessions</h2>
            <Link href="/password-reset" className="section-link">
              Change password →
            </Link>
          </div>
          {sessionMessage && <AlertBanner tone="info" message={sessionMessage} />}

          {sessions.length === 0 ? (
            <p style={{ color: 'var(--color-text-secondary)', margin: '8px 0 0' }}>
              No active session details available.
            </p>
          ) : (
            <div className="checkout-history-list" style={{ marginTop: '12px' }}>
              {sessions.map((session) => (
                <div key={session.id} className="checkout-history-item">
                  <div>
                    <strong>
                      {session.isCurrent ? 'Current Session' : 'Signed-in Device'}
                    </strong>
                    {session.isCurrent && (
                      <span style={{ marginLeft: '8px' }}>
                        <Badge tone="success">Current</Badge>
                      </span>
                    )}
                    <div style={{ fontSize: '0.84rem', color: 'var(--color-text-secondary)' }}>
                      {session.userAgent ?? 'Unknown browser'} · IP: {session.ip ?? 'Unavailable'}
                    </div>
                  </div>
                  {!session.isCurrent && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={revokingId === session.id}
                      onClick={() => handleRevokeSession(session.id)}
                    >
                      {revokingId === session.id ? 'Revoking...' : 'Revoke'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

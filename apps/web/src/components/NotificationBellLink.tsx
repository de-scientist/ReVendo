'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { fetchUnreadNotificationCount } from '../lib/operations-api';

export function NotificationBellLink({ isAuthenticated }: { isAuthenticated: boolean }) {
  const [unreadCount, setUnreadCount] = useState<number | null>(null);

  useEffect(() => {
    if (!isAuthenticated) return;
    let active = true;
    void fetchUnreadNotificationCount()
      .then((res) => {
        if (active) setUnreadCount(res.unreadCount);
      })
      .catch(() => {
        if (active) setUnreadCount(null);
      });
    return () => {
      active = false;
    };
  }, [isAuthenticated]);

  if (!isAuthenticated) return null;

  return (
    <Link
      href="/notifications"
      aria-label={
        unreadCount && unreadCount > 0
          ? `Notifications (${unreadCount} unread)`
          : 'Notifications'
      }
      style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
    >
      <span>Notifications</span>
      {unreadCount !== null && unreadCount > 0 && (
        <span
          className="badge"
          style={{
            background: 'var(--brand, #0f766e)',
            color: '#fff',
            borderRadius: '999px',
            padding: '1px 7px',
            fontSize: '0.75rem',
            fontWeight: 600,
          }}
        >
          {unreadCount}
        </span>
      )}
    </Link>
  );
}

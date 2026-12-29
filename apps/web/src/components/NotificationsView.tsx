'use client';

import type { NotificationItem, NotificationRecipientRole } from '@revendo/contracts';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../lib/operations-api';
import { EmptyState, ErrorState, LoadingState } from './ui/States';

function resolveEntityHref(item: NotificationItem): string | null {
  if (!item.entityType || !item.entityId) return null;
  if (item.recipientRole === 'BUYER') {
    if (item.entityType === 'CheckoutGroup') return `/orders/${item.entityId}`;
    if (item.entityType === 'VendorOrder') return '/orders';
  }
  if (item.recipientRole === 'VENDOR') {
    if (item.entityType === 'VendorOrder') return '/vendor/orders';
    if (item.entityType === 'ReturnRequest' || item.entityType === 'Dispute') {
      return '/vendor/returns';
    }
    if (item.entityType === 'VendorSettlement') return '/vendor/finance';
  }
  if (item.recipientRole === 'ADMIN') {
    return '/admin/operations';
  }
  return null;
}

export function NotificationsView({
  title = 'Notifications',
  subtitle = 'Updates about your orders, payments, and operational alerts.',
  roleFilter,
}: {
  title?: string;
  subtitle?: string;
  roleFilter?: NotificationRecipientRole;
}) {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [total, setTotal] = useState(0);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchNotifications({
        page: 1,
        pageSize: 30,
        unreadOnly,
        role: roleFilter,
      });
      setItems(res.data);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load notifications');
    } finally {
      setLoading(false);
    }
  }, [unreadOnly, roleFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleMarkRead = async (id: string) => {
    setBusyId(id);
    try {
      const updated = await markNotificationRead(id);
      setItems((prev) => prev.map((item) => (item.id === id ? updated : item)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to mark notification as read');
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkAllRead = async () => {
    setMarkingAll(true);
    try {
      await markAllNotificationsRead();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to mark notifications as read');
    } finally {
      setMarkingAll(false);
    }
  };

  const unreadCount = items.filter((i) => !i.isRead).length;

  return (
    <section aria-labelledby="notifications-heading">
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '12px',
          marginBottom: '16px',
        }}
      >
        <div>
          <h1 id="notifications-heading" style={{ margin: 0 }}>
            {title}
          </h1>
          <p style={{ margin: '4px 0 0', color: 'var(--muted)' }}>{subtitle}</p>
        </div>

        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`btn btn-sm ${unreadOnly ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setUnreadOnly((prev) => !prev)}
          >
            {unreadOnly ? 'Showing Unread' : 'Filter: Unread Only'}
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={markingAll || unreadCount === 0}
            onClick={() => void handleMarkAllRead()}
          >
            {markingAll ? 'Marking...' : 'Mark All Read'}
          </button>
        </div>
      </div>

      {loading && <LoadingState label="Loading notifications..." />}
      {!loading && error && <ErrorState message={error} onRetry={() => void load()} />}
      {!loading && !error && items.length === 0 && (
        <EmptyState
          title="No notifications"
          description={
            unreadOnly
              ? 'You have no unread notifications.'
              : 'You have not received any notifications yet.'
          }
        />
      )}

      {!loading && !error && items.length > 0 && (
        <div style={{ display: 'grid', gap: '12px' }}>
          <div style={{ fontSize: '0.85rem', color: 'var(--muted)' }}>
            Showing {items.length} of {total} notification(s)
          </div>
          {items.map((item) => {
            const href = resolveEntityHref(item);
            return (
              <article
                key={item.id}
                className="card"
                style={{
                  padding: '16px',
                  borderLeft: item.isRead
                    ? '4px solid transparent'
                    : '4px solid var(--brand, #0f766e)',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: '12px',
                    alignItems: 'flex-start',
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                      <strong>{item.title}</strong>
                      <span className="badge">{item.isRead ? 'Read' : 'Unread'}</span>
                    </div>
                    <p style={{ margin: '6px 0 0', color: 'var(--text)' }}>{item.body}</p>
                    <div style={{ marginTop: '8px', fontSize: '0.8rem', color: 'var(--muted)' }}>
                      {new Date(item.createdAt).toLocaleString()} · {item.type}
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    {href && (
                      <Link href={href} className="btn btn-secondary btn-sm">
                        View
                      </Link>
                    )}
                    {!item.isRead && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={busyId === item.id}
                        onClick={() => void handleMarkRead(item.id)}
                      >
                        {busyId === item.id ? 'Saving...' : 'Mark Read'}
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

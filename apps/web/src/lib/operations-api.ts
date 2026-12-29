'use client';

import type {
  AdminJobExecutionItem,
  AdminJobExecutionListResponse,
  AdminOperationalAlertItem,
  AdminOperationalAlertListResponse,
  AdminOutboxEventItem,
  AdminOutboxListResponse,
  NotificationItem,
  NotificationListResponse,
  OperationalHealthResponse,
  UnreadCountResponse,
} from '@revendo/contracts';
import { browserApi } from './browser-api';

export function fetchNotifications(params?: {
  page?: number;
  pageSize?: number;
  unreadOnly?: boolean;
  role?: 'BUYER' | 'VENDOR' | 'ADMIN';
}): Promise<NotificationListResponse> {
  const qs = new URLSearchParams();
  if (params?.page) qs.set('page', String(params.page));
  if (params?.pageSize) qs.set('pageSize', String(params.pageSize));
  if (params?.unreadOnly) qs.set('unreadOnly', 'true');
  if (params?.role) qs.set('role', params.role);
  const query = qs.toString();
  return browserApi<NotificationListResponse>(`/notifications${query ? `?${query}` : ''}`);
}

export function fetchUnreadNotificationCount(): Promise<UnreadCountResponse> {
  return browserApi<UnreadCountResponse>('/notifications/unread-count');
}

export function markNotificationRead(id: string): Promise<NotificationItem> {
  return browserApi<NotificationItem>(`/notifications/${encodeURIComponent(id)}/read`, {
    method: 'POST',
  });
}

export function markAllNotificationsRead(): Promise<{ updatedCount: number }> {
  return browserApi<{ updatedCount: number }>('/notifications/read-bulk', {
    method: 'POST',
    body: { all: true },
  });
}

export function fetchAdminOperationalHealth(): Promise<OperationalHealthResponse> {
  return browserApi<OperationalHealthResponse>('/admin/operations/health');
}

export function fetchAdminOutboxEvents(params?: {
  page?: number;
  pageSize?: number;
  status?: string;
}): Promise<AdminOutboxListResponse> {
  const qs = new URLSearchParams();
  if (params?.page) qs.set('page', String(params.page));
  if (params?.pageSize) qs.set('pageSize', String(params.pageSize));
  if (params?.status) qs.set('status', params.status);
  const query = qs.toString();
  return browserApi<AdminOutboxListResponse>(`/admin/operations/outbox${query ? `?${query}` : ''}`);
}

export function requeueAdminOutboxEvent(id: string): Promise<AdminOutboxEventItem> {
  return browserApi<AdminOutboxEventItem>(
    `/admin/operations/outbox/${encodeURIComponent(id)}/requeue`,
    { method: 'POST' },
  );
}

export function fetchAdminJobExecutions(params?: {
  page?: number;
  pageSize?: number;
  status?: string;
}): Promise<AdminJobExecutionListResponse> {
  const qs = new URLSearchParams();
  if (params?.page) qs.set('page', String(params.page));
  if (params?.pageSize) qs.set('pageSize', String(params.pageSize));
  if (params?.status) qs.set('status', params.status);
  const query = qs.toString();
  return browserApi<AdminJobExecutionListResponse>(
    `/admin/operations/jobs${query ? `?${query}` : ''}`,
  );
}

export function retryAdminJobExecution(id: string): Promise<AdminJobExecutionItem> {
  return browserApi<AdminJobExecutionItem>(
    `/admin/operations/jobs/${encodeURIComponent(id)}/retry`,
    { method: 'POST' },
  );
}

export function fetchAdminOperationalAlerts(params?: {
  page?: number;
  pageSize?: number;
  status?: string;
}): Promise<AdminOperationalAlertListResponse> {
  const qs = new URLSearchParams();
  if (params?.page) qs.set('page', String(params.page));
  if (params?.pageSize) qs.set('pageSize', String(params.pageSize));
  if (params?.status) qs.set('status', params.status);
  const query = qs.toString();
  return browserApi<AdminOperationalAlertListResponse>(
    `/admin/operations/alerts${query ? `?${query}` : ''}`,
  );
}

export function acknowledgeAdminOperationalAlert(id: string): Promise<AdminOperationalAlertItem> {
  return browserApi<AdminOperationalAlertItem>(
    `/admin/operations/alerts/${encodeURIComponent(id)}/acknowledge`,
    { method: 'POST' },
  );
}

export function triggerAdminReconciliation(runType: string): Promise<unknown> {
  return browserApi<unknown>('/admin/operations/reconciliations/trigger', {
    method: 'POST',
    body: { runType },
  });
}

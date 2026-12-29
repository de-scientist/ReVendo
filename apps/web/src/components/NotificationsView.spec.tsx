import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { NotificationsView } from './NotificationsView';

const mockFetchNotifications = vi.fn();
const mockMarkNotificationRead = vi.fn();
const mockMarkAllNotificationsRead = vi.fn();

vi.mock('../lib/operations-api', () => ({
  fetchNotifications: (...args: unknown[]) => mockFetchNotifications(...args),
  markNotificationRead: (...args: unknown[]) => mockMarkNotificationRead(...args),
  markAllNotificationsRead: (...args: unknown[]) => mockMarkAllNotificationsRead(...args),
}));

describe('NotificationsView', () => {
  it('renders empty state when there are no notifications', async () => {
    mockFetchNotifications.mockResolvedValueOnce({
      data: [],
      page: 1,
      pageSize: 30,
      total: 0,
    });

    render(<NotificationsView />);

    await waitFor(() => {
      expect(screen.getByText('No notifications')).toBeInTheDocument();
    });
  });

  it('renders notifications and marks one as read', async () => {
    mockFetchNotifications.mockResolvedValueOnce({
      data: [
        {
          id: 'notif_1',
          recipientUserId: 'usr_1',
          recipientRole: 'BUYER',
          type: 'ORDER_CREATED',
          title: 'Order ORD-100 created',
          body: 'Your order is awaiting payment.',
          metadata: null,
          entityType: 'CheckoutGroup',
          entityId: 'cg_1',
          isRead: false,
          readAt: null,
          emailStatus: 'NOT_APPLICABLE',
          createdAt: '2026-12-29T10:00:00.000Z',
        },
      ],
      page: 1,
      pageSize: 30,
      total: 1,
    });

    mockMarkNotificationRead.mockResolvedValueOnce({
      id: 'notif_1',
      recipientUserId: 'usr_1',
      recipientRole: 'BUYER',
      type: 'ORDER_CREATED',
      title: 'Order ORD-100 created',
      body: 'Your order is awaiting payment.',
      metadata: null,
      entityType: 'CheckoutGroup',
      entityId: 'cg_1',
      isRead: true,
      readAt: '2026-12-29T10:05:00.000Z',
      emailStatus: 'NOT_APPLICABLE',
      createdAt: '2026-12-29T10:00:00.000Z',
    });

    render(<NotificationsView />);

    await waitFor(() => {
      expect(screen.getByText('Order ORD-100 created')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Mark Read' }));
    await waitFor(() => {
      expect(mockMarkNotificationRead).toHaveBeenCalledWith('notif_1');
    });
  });

  it('renders error state when loading fails', async () => {
    mockFetchNotifications.mockRejectedValueOnce(new Error('Network error'));
    render(<NotificationsView />);

    await waitFor(() => {
      expect(screen.getByText('Network error')).toBeInTheDocument();
    });
  });
});

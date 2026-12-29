import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AdminOperationsView } from './AdminOperationsView';

vi.mock('../lib/operations-api', () => ({
  fetchAdminOperationalHealth: vi.fn().mockResolvedValue({
    timestamp: '2026-12-29T10:00:00.000Z',
    dependencies: { postgres: 'ok', redis: 'error', workers: 'degraded' },
    queues: [
      {
        queueName: 'notifications',
        status: 'UNAVAILABLE',
        waiting: 0,
        active: 0,
        completed: 0,
        failed: 0,
        delayed: 0,
        workerActive: false,
      },
    ],
    outbox: {
      pendingCount: 1,
      processingCount: 0,
      publishedCount: 5,
      failedCount: 0,
      deadLetterCount: 0,
      oldestPendingAgeSeconds: 12,
      expiredLeaseCount: 0,
    },
    recentReconciliations: [],
    openAlertsCount: 1,
    slaPolicies: [
      {
        key: 'SLA_FULFILLMENT_PREP_HOURS',
        domain: 'FULFILLMENT',
        meaning: 'Max prep hours',
        owner: 'JB Mercantile',
        state: 'UNCONFIGURED',
        thresholdHours: null,
        requiresOwnerDecision: true,
      },
    ],
  }),
  fetchAdminOutboxEvents: vi.fn().mockResolvedValue({ data: [], page: 1, pageSize: 20, total: 0 }),
  fetchAdminJobExecutions: vi.fn().mockResolvedValue({ data: [], page: 1, pageSize: 20, total: 0 }),
  fetchAdminOperationalAlerts: vi.fn().mockResolvedValue({ data: [], page: 1, pageSize: 20, total: 0 }),
  requeueAdminOutboxEvent: vi.fn(),
  retryAdminJobExecution: vi.fn(),
  acknowledgeAdminOperationalAlert: vi.fn(),
  triggerAdminReconciliation: vi.fn(),
}));

describe('AdminOperationsView', () => {
  it('displays dependency health, queue status, and UNCONFIGURED SLA policies honestly', async () => {
    render(<AdminOperationsView />);

    await waitFor(() => {
      expect(screen.getByText('Operations, Queues & Outbox Reliability')).toBeInTheDocument();
    });

    expect(screen.getByText('notifications')).toBeInTheDocument();
    expect(screen.getByText('SLA_FULFILLMENT_PREP_HOURS')).toBeInTheDocument();
    expect(screen.getAllByText('UNCONFIGURED').length).toBeGreaterThanOrEqual(2);
  });
});

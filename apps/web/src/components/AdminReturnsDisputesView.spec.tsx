import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AdminReturnsDisputesView } from './AdminReturnsDisputesView';

vi.mock('../lib/returns-api', () => ({
  fetchAdminReturnsClient: vi.fn().mockResolvedValue({ data: [], page: 1, pageSize: 50, total: 0 }),
  fetchAdminRefundsClient: vi.fn().mockResolvedValue({ data: [], page: 1, pageSize: 50, total: 0 }),
  fetchAdminDisputesClient: vi.fn().mockResolvedValue({ data: [], page: 1, pageSize: 50, total: 0 }),
  resolveAdminReturnClient: vi.fn(),
  authorizeAdminRestockClient: vi.fn(),
  approveAdminRefundClient: vi.fn(),
  authorizeAdminRefundClient: vi.fn(),
  simulateAdminRefundExecutionClient: vi.fn(),
  escalateAdminDisputeClient: vi.fn(),
  resolveAdminDisputeClient: vi.fn(),
}));

describe('AdminReturnsDisputesView', () => {
  it('renders safety boundary notice and oversight tabs', async () => {
    render(<AdminReturnsDisputesView />);

    await waitFor(() => {
      expect(
        screen.getByText(/Real-money refund execution is strictly disabled in Phase 6\.7/i),
      ).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /returns \(0\)/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /refunds \(0\)/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /disputes \(0\)/i })).toBeInTheDocument();
  });
});

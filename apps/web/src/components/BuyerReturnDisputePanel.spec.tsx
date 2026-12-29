import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { BuyerReturnDisputePanel } from './BuyerReturnDisputePanel';

const fetchEligMock = vi.fn();
const fetchReturnsMock = vi.fn();
const fetchRefundsMock = vi.fn();
const fetchDisputesMock = vi.fn();

vi.mock('../lib/returns-api', () => ({
  fetchBuyerReturnEligibilityClient: (...args: unknown[]) => fetchEligMock(...args),
  fetchBuyerOrderReturnsClient: (...args: unknown[]) => fetchReturnsMock(...args),
  fetchBuyerOrderRefundsClient: (...args: unknown[]) => fetchRefundsMock(...args),
  fetchBuyerOrderDisputesClient: (...args: unknown[]) => fetchDisputesMock(...args),
  createBuyerReturnClient: vi.fn(),
  withdrawBuyerReturnClient: vi.fn(),
  dispatchBuyerReturnClient: vi.fn(),
  openBuyerDisputeClient: vi.fn(),
}));

describe('BuyerReturnDisputePanel', () => {
  it('renders return eligibility, refund notice, and dispute trigger', async () => {
    fetchEligMock.mockResolvedValue({
      vendorOrderId: 'vo_1',
      checkoutGroupId: 'cg_1',
      vendorOrderNumber: 'VO-1',
      orderStatus: 'COMPLETED',
      fulfillmentStatus: 'COMPLETED',
      evaluatedAt: '2026-12-29T17:00:00.000Z',
      hasEligibleItems: true,
      items: [
        {
          orderItemId: 'oi_1',
          productOfferId: 'po_1',
          productId: 'pr_1',
          productName: 'ThinkPad X1 Carbon',
          vendorSku: 'TP-X1',
          purchasedQuantity: 2,
          alreadyRequestedQuantity: 0,
          remainingEligibleQuantity: 2,
          eligible: true,
          requiresAdminReview: false,
          eligibilityStatus: 'ELIGIBLE',
          reasons: [],
          policySource: 'ORDER_ITEM_SNAPSHOT:ACCEPTED',
          isApprovedPolicy: false,
          returnWindowDays: 7,
          windowExpiresAt: '2027-01-05T17:00:00.000Z',
          authoritativeHandoverAt: '2026-12-29T17:00:00.000Z',
          unitPriceMinor: '500000',
          currency: 'KES',
        },
      ],
    });
    fetchReturnsMock.mockResolvedValue([]);
    fetchRefundsMock.mockResolvedValue([]);
    fetchDisputesMock.mockResolvedValue([]);

    render(<BuyerReturnDisputePanel vendorOrderId="vo_1" />);

    await waitFor(() => {
      expect(screen.getByText('Request Return')).toBeInTheDocument();
    });
    expect(screen.getByText('Open Dispute')).toBeInTheDocument();
    expect(
      screen.getByText(/Real-money refund execution is disabled in Phase 6\.7/i),
    ).toBeInTheDocument();
  });
});

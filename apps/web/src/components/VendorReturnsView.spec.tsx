import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { VendorReturnsView } from './VendorReturnsView';

const mockFetchVendorReturns = vi.fn();
const mockFetchVendorDisputes = vi.fn();
const mockRequestVendorReturnInfo = vi.fn();
const mockSubmitVendorDisputeEvidence = vi.fn();

vi.mock('../lib/returns-api', () => ({
  fetchVendorReturnsClient: (...args: unknown[]) => mockFetchVendorReturns(...args),
  fetchVendorDisputesClient: (...args: unknown[]) => mockFetchVendorDisputes(...args),
  approveVendorReturnClient: vi.fn(),
  rejectVendorReturnClient: vi.fn(),
  requestVendorReturnInfoClient: (...args: unknown[]) => mockRequestVendorReturnInfo(...args),
  receiveVendorReturnClient: vi.fn(),
  inspectVendorReturnClient: vi.fn(),
  submitVendorDisputeEvidenceClient: (...args: unknown[]) => mockSubmitVendorDisputeEvidence(...args),
}));

describe('VendorReturnsView', () => {
  beforeEach(() => {
    mockFetchVendorReturns.mockReset();
    mockFetchVendorDisputes.mockReset();
    mockRequestVendorReturnInfo.mockReset();
    mockSubmitVendorDisputeEvidence.mockReset();
  });

  it('renders returns and disputes and supports inline info request and dispute evidence submission', async () => {
    const returnsPayload = {
      data: [
        {
          id: 'ret_1',
          returnNumber: 'RET-2026-001',
          vendorOrderId: 'vo_1',
          checkoutGroupId: 'cg_1',
          reason: 'DEFECTIVE',
          explanation: 'Screen flickers on boot',
          status: 'SUBMITTED',
          items: [
            {
              id: 'ri_1',
              productName: 'ThinkPad T14',
              vendorSku: 'LEN-T14-01',
              requestedQuantity: 1,
              authorizedQuantity: 0,
              receivedQuantity: 0,
              inspectedQuantity: 0,
              inspectionOutcome: null,
            },
          ],
          events: [],
          evidence: [],
        },
      ],
      page: 1,
      pageSize: 50,
      total: 1,
    };

    const disputesPayload = {
      data: [
        {
          id: 'dsp_1',
          disputeNumber: 'DSP-2026-001',
          vendorOrderId: 'vo_1',
          category: 'ITEM_NOT_AS_DESCRIBED',
          title: 'Missing charger',
          description: 'Box did not include power cable',
          status: 'OPEN',
          evidence: [],
        },
      ],
      page: 1,
      pageSize: 50,
      total: 1,
    };

    mockFetchVendorReturns.mockResolvedValue(returnsPayload);
    mockFetchVendorDisputes.mockResolvedValue(disputesPayload);
    mockRequestVendorReturnInfo.mockResolvedValue(returnsPayload.data[0]);
    mockSubmitVendorDisputeEvidence.mockResolvedValue({
      id: 'ev_1',
      evidenceType: 'DOCUMENT',
      fileReference: 'PACK-LIST-01',
    });

    render(<VendorReturnsView />);

    expect(await screen.findByText('RET-2026-001')).toBeInTheDocument();
    expect(screen.getByText(/DSP-2026-001/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Request Info' }));
    fireEvent.change(screen.getByLabelText(/Information requested from buyer/), {
      target: { value: 'Please share serial number photo.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send Request' }));

    await waitFor(() => {
      expect(mockRequestVendorReturnInfo).toHaveBeenCalledWith(
        'ret_1',
        'Please share serial number photo.',
      );
    });

    fireEvent.click(screen.getByRole('button', { name: 'Submit Vendor Evidence' }));
    fireEvent.change(screen.getByPlaceholderText(/Evidence reference/), {
      target: { value: 'PACK-LIST-01' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit Evidence' }));

    await waitFor(() => {
      expect(mockSubmitVendorDisputeEvidence).toHaveBeenCalledWith('dsp_1', {
        evidenceType: 'DOCUMENT',
        fileReference: 'PACK-LIST-01',
        description: undefined,
      });
    });
  });
});

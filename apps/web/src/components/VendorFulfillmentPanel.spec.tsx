import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { VendorFulfillmentPanel } from './VendorFulfillmentPanel';
import * as fulfillmentApi from '../lib/fulfillment-api';

describe('VendorFulfillmentPanel', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('shows carrier handover form when DELIVERY fulfillment is READY_FOR_HANDOVER', async () => {
    vi.spyOn(fulfillmentApi, 'fetchVendorFulfillmentClient').mockResolvedValue({
      vendorOrderId: 'vo_1',
      vendorOrderNumber: 'RV-2026-001-V1',
      vendorOrderStatus: 'PROCESSING',
      checkoutGroupId: 'cg_1',
      paymentConfirmed: true,
      allowedActions: ['DISPATCH', 'REPORT_EXCEPTION'],
      fulfillment: {
        id: 'ful_1',
        fulfillmentNumber: 'FUL-2026-001',
        vendorOrderId: 'vo_1',
        checkoutGroupId: 'cg_1',
        shopId: 'shop_1',
        method: 'DELIVERY',
        status: 'READY_FOR_HANDOVER',
        previousStatusBeforeException: null,
        deliveryAddressSnapshot: {
          recipientName: 'Amina Wanjiku',
          recipientPhone: '+254712345678',
          county: 'Nairobi',
          town: 'Kilimani',
          addressLine: 'Argwings Kodhek Rd',
        },
        pickupLocationSnapshot: null,
        carrierName: null,
        carrierContact: null,
        trackingReference: null,
        handoverEvidenceRef: null,
        inventoryConsumed: false,
        inventoryConsumedAt: null,
        preparedAt: '2026-12-30T10:00:00.000Z',
        readyAt: '2026-12-30T10:15:00.000Z',
        dispatchedAt: null,
        handedOverAt: null,
        deliveredAt: null,
        collectedAt: null,
        buyerConfirmedAt: null,
        completedAt: null,
        cancelledAt: null,
        cancellationReason: null,
        createdAt: '2026-12-30T10:00:00.000Z',
        updatedAt: '2026-12-30T10:15:00.000Z',
        events: [],
        exceptions: [],
      },
    });

    render(<VendorFulfillmentPanel vendorOrderId="vo_1" />);

    await waitFor(() => {
      expect(screen.getByText('Record Carrier Handover & Dispatch')).toBeInTheDocument();
    });
    expect(screen.getByText('Report Fulfillment Exception')).toBeInTheDocument();
  });
});

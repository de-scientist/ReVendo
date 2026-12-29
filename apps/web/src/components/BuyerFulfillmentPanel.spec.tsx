import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BuyerFulfillmentPanel } from './BuyerFulfillmentPanel';
import * as fulfillmentApi from '../lib/fulfillment-api';

describe('BuyerFulfillmentPanel', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders pickup ready state with collection code action and hides receipt confirmation before collection', async () => {
    vi.spyOn(fulfillmentApi, 'fetchBuyerFulfillmentClient').mockResolvedValue({
      vendorOrderId: 'vo_1',
      vendorOrderNumber: 'RV-2026-001-V1',
      vendorOrderStatus: 'PROCESSING',
      checkoutGroupId: 'cg_1',
      shopId: 'shop_1',
      shopName: 'Nairobi Tech Hub',
      paymentConfirmed: true,
      canConfigureMethod: false,
      canConfirmReceipt: false,
      canReportException: true,
      canViewCollectionCode: true,
      fulfillment: {
        id: 'ful_1',
        fulfillmentNumber: 'FUL-2026-001',
        vendorOrderId: 'vo_1',
        checkoutGroupId: 'cg_1',
        shopId: 'shop_1',
        method: 'PICKUP',
        status: 'READY_FOR_PICKUP',
        previousStatusBeforeException: null,
        deliveryAddressSnapshot: null,
        pickupLocationSnapshot: {
          shopName: 'Nairobi Tech Hub',
          county: 'Nairobi',
          town: 'Westlands',
          publicPhone: '+254700111222',
        },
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

    render(<BuyerFulfillmentPanel vendorOrderId="vo_1" />);

    await waitFor(() => {
      expect(screen.getByText('Ready for pickup')).toBeInTheDocument();
    });
    expect(screen.getByText('Show Collection Verification Code')).toBeInTheDocument();
    expect(screen.queryByText('Confirm Collection')).not.toBeInTheDocument();
    expect(screen.getByText('Report a Problem')).toBeInTheDocument();
  });

  it('renders confirm receipt button when delivery is DELIVERED', async () => {
    vi.spyOn(fulfillmentApi, 'fetchBuyerFulfillmentClient').mockResolvedValue({
      vendorOrderId: 'vo_2',
      vendorOrderNumber: 'RV-2026-002-V1',
      vendorOrderStatus: 'PROCESSING',
      checkoutGroupId: 'cg_2',
      shopId: 'shop_1',
      shopName: 'Nairobi Tech Hub',
      paymentConfirmed: true,
      canConfigureMethod: false,
      canConfirmReceipt: true,
      canReportException: true,
      canViewCollectionCode: false,
      fulfillment: {
        id: 'ful_2',
        fulfillmentNumber: 'FUL-2026-002',
        vendorOrderId: 'vo_2',
        checkoutGroupId: 'cg_2',
        shopId: 'shop_1',
        method: 'DELIVERY',
        status: 'DELIVERED',
        previousStatusBeforeException: null,
        deliveryAddressSnapshot: {
          recipientName: 'Amina Wanjiku',
          recipientPhone: '+254712345678',
          county: 'Nairobi',
          town: 'Kilimani',
          addressLine: 'Argwings Kodhek Rd',
        },
        pickupLocationSnapshot: null,
        carrierName: 'ReVendo Rider',
        carrierContact: null,
        trackingReference: 'TRK-7788',
        handoverEvidenceRef: 'POD-7788',
        inventoryConsumed: true,
        inventoryConsumedAt: '2026-12-30T10:20:00.000Z',
        preparedAt: '2026-12-30T10:00:00.000Z',
        readyAt: '2026-12-30T10:10:00.000Z',
        dispatchedAt: '2026-12-30T10:20:00.000Z',
        handedOverAt: '2026-12-30T10:20:00.000Z',
        deliveredAt: '2026-12-30T11:00:00.000Z',
        collectedAt: null,
        buyerConfirmedAt: null,
        completedAt: null,
        cancelledAt: null,
        cancellationReason: null,
        createdAt: '2026-12-30T10:00:00.000Z',
        updatedAt: '2026-12-30T11:00:00.000Z',
        events: [],
        exceptions: [],
      },
    });

    render(<BuyerFulfillmentPanel vendorOrderId="vo_2" />);

    await waitFor(() => {
      expect(screen.getByText('Delivered')).toBeInTheDocument();
    });
    expect(screen.getByText('Confirm Receipt')).toBeInTheDocument();
    expect(screen.getByText('TRK-7788')).toBeInTheDocument();
  });
});

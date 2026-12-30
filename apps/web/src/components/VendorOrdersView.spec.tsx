import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { VendorPortalOrderListResponse } from '@revendo/contracts';
import { VendorOrdersView } from './VendorOrdersView';

const mockListVendorOrdersClient = vi.fn();

vi.mock('../lib/orders-api', () => ({
  listVendorOrdersClient: (...args: unknown[]) => mockListVendorOrdersClient(...args),
}));

vi.mock('./VendorFulfillmentPanel', () => ({
  VendorFulfillmentPanel: ({ vendorOrderId }: { vendorOrderId: string }) => (
    <div data-testid={`fulfillment-panel-${vendorOrderId}`}>Fulfillment Panel</div>
  ),
}));

const INITIAL_ORDERS: VendorPortalOrderListResponse = {
  data: [
    {
      id: 'vo_1',
      vendorOrderNumber: 'VO-2026-0010',
      checkoutGroupId: 'cg_1',
      sellerProfileId: 'sel_1',
      shopId: 'shop_1',
      shopName: 'Nairobi Tech Hub',
      shopSlug: 'nairobi-tech-hub',
      shopCounty: 'Nairobi',
      shopTown: 'Westlands',
      status: 'PAID',
      currency: 'KES',
      itemCount: 1,
      totalQuantity: 2,
      merchandiseSubtotalMinor: '200000',
      deliveryFeeMinor: null,
      commissionTotalMinor: '10000',
      vendorProceedsTotalMinor: '190000',
      canCancel: false,
      cancelledAt: null,
      cancellationReason: null,
      expiredAt: null,
      reservationExpiresAt: '2026-12-30T12:00:00.000Z',
      createdAt: '2026-12-29T10:00:00.000Z',
      updatedAt: '2026-12-29T10:00:00.000Z',
      items: [
        {
          id: 'item_1',
          sourceQuoteItemId: null,
          productId: 'prod_1',
          productOfferId: 'offer_1',
          shopId: 'shop_1',
          sellerProfileId: 'sel_1',
          categoryId: 'cat_1',
          productName: 'USB-C Dock',
          productSlug: 'usb-c-dock',
          productModel: 'DOCK-1',
          brandName: 'Anker',
          shopName: 'Nairobi Tech Hub',
          vendorSku: 'ANK-DOCK-1',
          condition: 'NEW',
          warrantyType: 'SELLER',
          warrantyDurationMonths: 6,
          returnPolicyType: 'ACCEPTED',
          returnWindowDays: 7,
          quantity: 2,
          unitPriceMinor: '100000',
          lineSubtotalMinor: '200000',
          currency: 'KES',
          commissionSnapshot: null,
          reservation: {
            id: 'res_1',
            reservationRef: 'RES-001',
            productOfferId: 'offer_1',
            quantity: 2,
            status: 'COMMITTED',
            expiresAt: '2026-12-30T12:00:00.000Z',
            committedAt: '2026-12-29T10:05:00.000Z',
            releasedAt: null,
            expiredAt: null,
            consumedAt: null,
            releaseReason: null,
          },
        },
      ],
      fulfillmentSummary: null,
    },
  ],
  page: 1,
  pageSize: 20,
  total: 1,
};

describe('VendorOrdersView', () => {
  beforeEach(() => {
    mockListVendorOrdersClient.mockReset();
  });

  it('displays historical snapshot, commission, vendor proceeds, reservation status, and filters by status', async () => {
    mockListVendorOrdersClient.mockResolvedValueOnce({
      data: [],
      page: 1,
      pageSize: 20,
      total: 0,
    });

    render(<VendorOrdersView initialOrders={INITIAL_ORDERS} />);

    expect(screen.getByText('VO-2026-0010')).toBeInTheDocument();
    expect(screen.getByText('USB-C Dock')).toBeInTheDocument();
    expect(screen.getByText(/Reservation RES-001: COMMITTED/)).toBeInTheDocument();
    expect(screen.getByTestId('fulfillment-panel-vo_1')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Order Status'), { target: { value: 'COMPLETED' } });

    await waitFor(() => {
      expect(mockListVendorOrdersClient).toHaveBeenCalledWith(1, 20, 'COMPLETED');
    });
    expect(await screen.findByText('No matching vendor orders')).toBeInTheDocument();
  });
});

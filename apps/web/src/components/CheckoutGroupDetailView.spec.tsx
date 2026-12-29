import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { CheckoutGroupDetail } from '@revendo/contracts';
import { ORDER_PAYMENT_UNPROCESSED_NOTICE } from '@revendo/contracts';
import { CheckoutGroupDetailView } from './CheckoutGroupDetailView';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock('../lib/orders-api', () => ({
  cancelCheckoutGroupClient: vi.fn(),
  cancelVendorOrderClient: vi.fn(),
  fetchCheckoutGroupClient: vi.fn(),
}));

const sampleGroup: CheckoutGroupDetail = {
  id: 'cg_1',
  orderNumber: 'RV-2026-TEST01',
  sourceQuoteId: 'cq_1',
  status: 'AWAITING_PAYMENT',
  currency: 'KES',
  itemCount: 2,
  totalQuantity: 3,
  vendorOrderCount: 2,
  merchandiseSubtotalMinor: '350000',
  deliveryTotalMinor: null,
  taxTotalMinor: null,
  paymentFeeMinor: null,
  grandTotalMinor: null,
  paymentStatus: 'UNPAID',
  paymentProcessed: false,
  paymentNotice: ORDER_PAYMENT_UNPROCESSED_NOTICE,
  canCancel: true,
  policySnapshot: {
    deliveryPolicyStatus: 'UNRESOLVED',
    taxPolicyStatus: 'UNRESOLVED',
    paymentMethodReady: false,
    reservationTtlSeconds: 900,
    reservationTtlOwnerApproved: false,
  },
  reservationExpiresAt: '2026-12-29T18:00:00.000Z',
  cancelledAt: null,
  cancellationReason: null,
  expiredAt: null,
  createdAt: '2026-12-29T17:45:00.000Z',
  updatedAt: '2026-12-29T17:45:00.000Z',
  vendorOrders: [
    {
      id: 'vo_1',
      vendorOrderNumber: 'RV-2026-TEST01-1',
      checkoutGroupId: 'cg_1',
      sellerProfileId: 'sp_1',
      shopId: 'shop_1',
      shopName: 'Alpha Tech',
      shopSlug: 'alpha-tech',
      shopCounty: 'Nairobi',
      shopTown: 'Nairobi',
      status: 'AWAITING_PAYMENT',
      currency: 'KES',
      itemCount: 1,
      totalQuantity: 2,
      merchandiseSubtotalMinor: '200000',
      deliveryFeeMinor: null,
      commissionTotalMinor: '20000',
      vendorProceedsTotalMinor: '180000',
      canCancel: true,
      reservationExpiresAt: '2026-12-29T18:00:00.000Z',
      cancelledAt: null,
      cancellationReason: null,
      expiredAt: null,
      createdAt: '2026-12-29T17:45:00.000Z',
      updatedAt: '2026-12-29T17:45:00.000Z',
      items: [
        {
          id: 'oi_1',
          sourceQuoteItemId: 'qi_1',
          productId: 'prod_1',
          productOfferId: 'offer_1',
          shopId: 'shop_1',
          sellerProfileId: 'sp_1',
          categoryId: 'cat_1',
          productName: 'ThinkPad X1',
          productSlug: 'thinkpad-x1',
          productModel: 'Gen 11',
          brandName: 'Lenovo',
          shopName: 'Alpha Tech',
          vendorSku: 'SKU-1',
          condition: 'NEW',
          warrantyType: 'MANUFACTURER',
          warrantyDurationMonths: 12,
          returnPolicyType: 'ACCEPTED',
          returnWindowDays: 7,
          quantity: 2,
          unitPriceMinor: '100000',
          lineSubtotalMinor: '200000',
          currency: 'KES',
          commissionSnapshot: null,
          reservation: {
            id: 'res_1',
            reservationRef: 'RES-2026-001',
            productOfferId: 'offer_1',
            quantity: 2,
            status: 'ACTIVE',
            expiresAt: '2026-12-29T18:00:00.000Z',
            committedAt: null,
            releasedAt: null,
            expiredAt: null,
            consumedAt: null,
            releaseReason: null,
          },
        },
      ],
    },
    {
      id: 'vo_2',
      vendorOrderNumber: 'RV-2026-TEST01-2',
      checkoutGroupId: 'cg_1',
      sellerProfileId: 'sp_2',
      shopId: 'shop_2',
      shopName: 'Beta Electronics',
      shopSlug: 'beta-electronics',
      shopCounty: 'Mombasa',
      shopTown: 'Mombasa',
      status: 'AWAITING_PAYMENT',
      currency: 'KES',
      itemCount: 1,
      totalQuantity: 1,
      merchandiseSubtotalMinor: '150000',
      deliveryFeeMinor: null,
      commissionTotalMinor: '15000',
      vendorProceedsTotalMinor: '135000',
      canCancel: true,
      reservationExpiresAt: '2026-12-29T18:00:00.000Z',
      cancelledAt: null,
      cancellationReason: null,
      expiredAt: null,
      createdAt: '2026-12-29T17:45:00.000Z',
      updatedAt: '2026-12-29T17:45:00.000Z',
      items: [
        {
          id: 'oi_2',
          sourceQuoteItemId: 'qi_2',
          productId: 'prod_2',
          productOfferId: 'offer_2',
          shopId: 'shop_2',
          sellerProfileId: 'sp_2',
          categoryId: 'cat_1',
          productName: 'Dell Monitor',
          productSlug: 'dell-monitor',
          productModel: 'U2723QE',
          brandName: 'Dell',
          shopName: 'Beta Electronics',
          vendorSku: 'SKU-2',
          condition: 'NEW',
          warrantyType: 'SELLER',
          warrantyDurationMonths: 6,
          returnPolicyType: 'ACCEPTED',
          returnWindowDays: 7,
          quantity: 1,
          unitPriceMinor: '150000',
          lineSubtotalMinor: '150000',
          currency: 'KES',
          commissionSnapshot: null,
          reservation: {
            id: 'res_2',
            reservationRef: 'RES-2026-002',
            productOfferId: 'offer_2',
            quantity: 1,
            status: 'ACTIVE',
            expiresAt: '2026-12-29T18:00:00.000Z',
            committedAt: null,
            releasedAt: null,
            expiredAt: null,
            consumedAt: null,
            releaseReason: null,
          },
        },
      ],
    },
  ],
};

describe('CheckoutGroupDetailView', () => {
  it('displays CheckoutGroup reference, vendor order breakdown, and explicit unpaid notice without fake payment button', () => {
    render(<CheckoutGroupDetailView initialGroup={sampleGroup} />);

    expect(screen.getByText('RV-2026-TEST01')).toBeTruthy();
    expect(screen.getAllByText(/Payment has not been processed\./i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Alpha Tech \(RV-2026-TEST01-1\)/i)).toBeTruthy();
    expect(screen.getByText(/Beta Electronics \(RV-2026-TEST01-2\)/i)).toBeTruthy();
    expect(screen.getByText(/RES-2026-001/)).toBeTruthy();
    expect(screen.getByText(/Cancel Entire Order Group/i)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /pay now/i })).toBeNull();
  });

  it('displays payment confirmed and awaiting fulfillment for PAID orders with COMMITTED reservations without claiming dispatched/fulfilled', () => {
    const paidGroup: CheckoutGroupDetail = {
      ...sampleGroup,
      status: 'PAID',
      canCancel: false,
      vendorOrders: sampleGroup.vendorOrders.map((vo) => ({
        ...vo,
        status: 'PAID',
        canCancel: false,
        items: vo.items.map((item) => ({
          ...item,
          reservation: item.reservation
            ? {
                ...item.reservation,
                status: 'COMMITTED',
                committedAt: '2026-12-29T17:50:00.000Z',
              }
            : null,
        })),
      })),
    };

    render(<CheckoutGroupDetailView initialGroup={paidGroup} />);

    expect(screen.getByText(/Payment confirmed\./i)).toBeTruthy();
    expect(screen.getByText(/Inventory is committed and awaiting vendor fulfillment\./i)).toBeTruthy();
    expect(screen.getAllByText(/COMMITTED/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText(/Payment has not been processed\./i)).toBeNull();
    expect(screen.queryByText(/Cancel Entire Order Group/i)).toBeNull();
    expect(screen.queryByText(/dispatched/i)).toBeNull();
  });
});

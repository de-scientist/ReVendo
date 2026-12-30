import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { VendorDashboardView } from './VendorDashboardView';

describe('VendorDashboardView', () => {
  it('renders onboarding prompt when user is not yet an approved vendor', () => {
    render(
      <VendorDashboardView
        isVendor={false}
        application={null}
        shop={null}
        offersData={null}
        offerCounts={{
          total: 0,
          active: 0,
          pendingReview: 0,
          draft: 0,
          rejected: 0,
          suspended: 0,
          outOfStock: 0,
        }}
        ordersData={null}
        returnsData={null}
        disputesData={null}
        financeData={null}
        unreadNotifications={null}
        loadError={null}
      />,
    );

    expect(screen.getByText(/Vendor onboarding required/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Apply to Sell' })).toHaveAttribute(
      'href',
      '/vendor/onboarding',
    );
  });

  it('renders real operational metrics, action center, and unavailable finance honestly', () => {
    render(
      <VendorDashboardView
        isVendor={true}
        application={null}
        shop={{
          id: 'shop_1',
          sellerProfileId: 'sel_1',
          name: 'Nairobi Tech Hub',
          slug: 'nairobi-tech-hub',
          shortDescription: 'Quality laptops',
          description: null,
          county: 'Nairobi',
          town: 'Westlands',
          publicEmail: null,
          publicPhone: null,
          logoMediaId: null,
          bannerMediaId: null,
          status: 'ACTIVE',
          publishedAt: '2026-12-28T10:00:00.000Z',
          suspendedAt: null,
          suspensionReason: null,
          closedAt: null,
          closedReason: null,
          createdAt: '2026-12-28T09:00:00.000Z',
          updatedAt: '2026-12-28T10:00:00.000Z',
        }}
        offersData={{
          data: [
            {
              id: 'offer_1',
              sellerProfileId: 'sel_1',
              shopId: 'shop_1',
              productId: 'prod_1',
              vendorSku: 'LEN-T14-01',
              priceMinor: '12500000',
              currency: 'KES',
              stockQuantity: 10,
              reservedQuantity: 3,
              availableQuantity: 7,
              inStock: true,
              condition: 'NEW',
              status: 'ACTIVE',
              offerTitle: null,
              offerDescription: null,
              warrantyType: 'SELLER',
              warrantyDurationMonths: 6,
              warrantyDescription: null,
              returnPolicyType: 'ACCEPTED',
              returnWindowDays: 7,
              returnPolicyDescription: null,
              submittedAt: null,
              reviewedAt: null,
              rejectionReason: null,
              publishedAt: null,
              suspendedAt: null,
              suspensionReason: null,
              archivedAt: null,
              createdAt: '2026-12-28T09:00:00.000Z',
              updatedAt: '2026-12-28T09:00:00.000Z',
              product: {
                id: 'prod_1',
                name: 'ThinkPad T14',
                slug: 'thinkpad-t14',
                model: 'T14',
                brand: { id: 'b1', name: 'Lenovo', slug: 'lenovo' },
                category: { id: 'c1', name: 'Laptops', slug: 'laptops' },
              },
              shop: {
                id: 'shop_1',
                name: 'Nairobi Tech Hub',
                slug: 'nairobi-tech-hub',
                county: 'Nairobi',
                town: 'Westlands',
              },
            },
          ],
          page: 1,
          pageSize: 100,
          total: 1,
        }}
        offerCounts={{
          total: 1,
          active: 1,
          pendingReview: 0,
          draft: 0,
          rejected: 0,
          suspended: 0,
          outOfStock: 0,
        }}
        ordersData={{
          data: [
            {
              id: 'vo_1',
              vendorOrderNumber: 'VO-2026-0001',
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
              totalQuantity: 1,
              merchandiseSubtotalMinor: '12500000',
              deliveryFeeMinor: null,
              commissionTotalMinor: '625000',
              vendorProceedsTotalMinor: '11875000',
              canCancel: false,
              cancelledAt: null,
              cancellationReason: null,
              expiredAt: null,
              reservationExpiresAt: '2026-12-30T12:00:00.000Z',
              createdAt: '2026-12-29T10:00:00.000Z',
              updatedAt: '2026-12-29T10:00:00.000Z',
              items: [],
              fulfillmentSummary: null,
            },
          ],
          page: 1,
          pageSize: 50,
          total: 1,
        }}
        returnsData={{ data: [], page: 1, pageSize: 50, total: 0 }}
        disputesData={{ data: [], page: 1, pageSize: 50, total: 0 }}
        financeData={null}
        unreadNotifications={2}
        loadError={null}
      />,
    );

    expect(screen.getByText('Nairobi Tech Hub')).toBeInTheDocument();
    expect(screen.getByText('10 physical · 3 reserved')).toBeInTheDocument();
    expect(screen.getByText('1 paid order awaiting preparation')).toBeInTheDocument();
    expect(screen.getByText('Unavailable')).toBeInTheDocument();
    expect(screen.getByText('ThinkPad T14')).toBeInTheDocument();
  });
});

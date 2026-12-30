import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { VendorInventoryView } from './VendorInventoryView';

const mockBrowserApi = vi.fn();

vi.mock('../lib/browser-api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/browser-api')>();
  return {
    ...actual,
    browserApi: (...args: unknown[]) => mockBrowserApi(...args),
  };
});

const SAMPLE_OFFER = {
  id: 'offer_1',
  sellerProfileId: 'sel_1',
  shopId: 'shop_1',
  productId: 'prod_1',
  vendorSku: 'LEN-T14-01',
  priceMinor: '12500000',
  currency: 'KES',
  stockQuantity: 10,
  reservedQuantity: 4,
  availableQuantity: 6,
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
};

describe('VendorInventoryView', () => {
  beforeEach(() => {
    mockBrowserApi.mockReset();
  });

  it('displays physical, reserved, and available stock and blocks reducing below reserved', async () => {
    mockBrowserApi.mockResolvedValueOnce({
      data: [SAMPLE_OFFER],
      page: 1,
      pageSize: 20,
      total: 1,
    });

    render(<VendorInventoryView />);

    expect(await screen.findByText('ThinkPad T14')).toBeInTheDocument();
    expect(screen.getAllByText('10').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('4').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('6').length).toBeGreaterThanOrEqual(1);

    const input = screen.getByLabelText('Physical stock for LEN-T14-01');
    fireEvent.change(input, { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update' }));

    expect(
      await screen.findByText(/Cannot reduce physical stock for LEN-T14-01 to 2 while 4 unit\(s\) are reserved/),
    ).toBeInTheDocument();
    expect(mockBrowserApi).toHaveBeenCalledTimes(1);
  });

  it('updates physical stock via PATCH /vendors/me/offers/:offerId', async () => {
    mockBrowserApi
      .mockResolvedValueOnce({
        data: [SAMPLE_OFFER],
        page: 1,
        pageSize: 20,
        total: 1,
      })
      .mockResolvedValueOnce({
        ...SAMPLE_OFFER,
        stockQuantity: 15,
        availableQuantity: 11,
      });

    render(<VendorInventoryView />);

    expect(await screen.findByText('ThinkPad T14')).toBeInTheDocument();
    const input = screen.getByLabelText('Physical stock for LEN-T14-01');
    fireEvent.change(input, { target: { value: '15' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update' }));

    await waitFor(() => {
      expect(mockBrowserApi).toHaveBeenCalledWith('/vendors/me/offers/offer_1', {
        method: 'PATCH',
        body: { stockQuantity: 15 },
      });
    });

    expect(
      await screen.findByText('Updated physical stock for LEN-T14-01 to 15 (11 available).'),
    ).toBeInTheDocument();
  });
});

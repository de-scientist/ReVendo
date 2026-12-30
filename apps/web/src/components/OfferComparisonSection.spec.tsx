import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { PublicOfferItem } from '@revendo/contracts';
import { OfferComparisonSection } from './OfferComparisonSection';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

const offers: PublicOfferItem[] = [
  {
    id: 'offer_1',
    offerTitle: 'Standard Box',
    offerDescription: 'Sealed unit',
    vendorSku: 'SKU-1',
    condition: 'NEW',
    priceMinor: '6500000',
    currency: 'KES',
    stockQuantity: 4,
    inStock: true,
    publishedAt: '2026-12-29T00:00:00.000Z',
    warrantyType: 'MANUFACTURER',
    warrantyDurationMonths: 12,
    warrantyDescription: null,
    returnPolicyType: 'ACCEPTED',
    returnWindowDays: 7,
    returnPolicyDescription: null,
    shop: {
      id: 'shop_1',
      name: 'Nairobi Tech Hub',
      slug: 'nairobi-tech-hub',
      town: 'Nairobi',
      county: 'Nairobi',
      logoMedia: null,
    },
    media: [],
  },
  {
    id: 'offer_2',
    offerTitle: 'Refurbished Grade A',
    offerDescription: 'Tested by technician',
    vendorSku: 'SKU-2',
    condition: 'REFURBISHED',
    priceMinor: '5200000',
    currency: 'KES',
    stockQuantity: 2,
    inStock: true,
    publishedAt: '2026-12-29T00:00:00.000Z',
    warrantyType: 'SELLER',
    warrantyDurationMonths: 6,
    warrantyDescription: null,
    returnPolicyType: 'CONDITIONAL',
    returnWindowDays: 7,
    returnPolicyDescription: 'Seal intact',
    shop: {
      id: 'shop_2',
      name: 'Mombasa IT Centre',
      slug: 'mombasa-it-centre',
      town: 'Mombasa',
      county: 'Mombasa',
      logoMedia: null,
    },
    media: [],
  },
];

describe('OfferComparisonSection', () => {
  it('highlights the selected offer and updates summary when another offer is selected', () => {
    render(
      <OfferComparisonSection
        offers={offers}
        productSlug="thinkpad-t14"
        isAuthenticated={true}
      />,
    );

    const summary = screen.getByLabelText('Selected vendor offer summary');
    expect(summary).toHaveTextContent('Nairobi Tech Hub');
    expect(summary).toHaveTextContent('KSh 65,000.00');

    const selectButtons = screen.getAllByRole('button', { name: 'Select Offer' });
    fireEvent.click(selectButtons[0]);

    expect(summary).toHaveTextContent('Mombasa IT Centre');
    expect(summary).toHaveTextContent('KSh 52,000.00');
    expect(summary).toHaveTextContent('Refurbished');
  });
});

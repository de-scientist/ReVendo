import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CartResponse } from '@revendo/contracts';
import { CartView } from './CartView';
import * as cartApi from '../lib/cart-api';

vi.mock('../lib/cart-api', async () => {
  const actual = await vi.importActual<typeof import('../lib/cart-api')>('../lib/cart-api');
  return {
    ...actual,
    fetchCartClient: vi.fn(),
    updateCartItemClient: vi.fn(),
    removeCartItemClient: vi.fn(),
    clearCartClient: vi.fn(),
  };
});

const emptyCart: CartResponse = {
  id: 'cart_1',
  status: 'ACTIVE',
  currency: 'KES',
  itemCount: 0,
  totalQuantity: 0,
  merchandiseSubtotalMinor: '0',
  requiresAttention: false,
  pricingDisclaimer: 'Estimated merchandise subtotal.',
  expiresAt: '2027-03-29T12:00:00.000Z',
  createdAt: '2026-12-29T12:00:00.000Z',
  updatedAt: '2026-12-29T12:00:00.000Z',
  items: [],
};

const populatedCart: CartResponse = {
  ...emptyCart,
  itemCount: 1,
  totalQuantity: 2,
  merchandiseSubtotalMinor: '25000000',
  items: [
    {
      id: 'item_1',
      productOfferId: 'offer_1',
      quantity: 2,
      unitPriceMinor: '12500000',
      lineSubtotalMinor: '25000000',
      currency: 'KES',
      availabilityStatus: 'AVAILABLE',
      isAvailable: true,
      unavailableReason: null,
      availableStock: 5,
      condition: 'REFURBISHED',
      vendorSku: 'TP-X1-001',
      warrantyType: 'SELLER',
      warrantyDurationMonths: 6,
      warrantyDescription: null,
      returnPolicyType: 'ACCEPTED',
      returnWindowDays: 7,
      returnPolicyDescription: null,
      product: {
        id: 'prod_1',
        name: 'ThinkPad X1 Carbon',
        slug: 'thinkpad-x1-carbon',
        model: 'X1-G9',
        brand: { id: 'b1', name: 'Lenovo', slug: 'lenovo' },
      },
      shop: {
        id: 'shop_1',
        name: 'Nairobi Tech Hub',
        slug: 'nairobi-tech-hub',
        county: 'Nairobi',
        town: 'Westlands',
      },
      image: null,
      createdAt: '2026-12-29T12:00:00.000Z',
      updatedAt: '2026-12-29T12:00:00.000Z',
    },
  ],
};

describe('CartView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders empty cart state with link to catalogue', () => {
    render(<CartView initialCart={emptyCart} />);
    expect(screen.getByText('Your cart is empty')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse Catalogue' })).toHaveAttribute(
      'href',
      '/products',
    );
  });

  it('renders populated cart with vendor details, KES subtotal, and disclaimer', () => {
    render(<CartView initialCart={populatedCart} />);
    expect(screen.getByText('ThinkPad X1 Carbon')).toBeInTheDocument();
    expect(screen.getByText('Nairobi Tech Hub')).toBeInTheDocument();
    expect(screen.getAllByText('KSh 250,000.00').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Estimated merchandise subtotal.')).toBeInTheDocument();
  });

  it('updates item quantity and reflects updated cart', async () => {
    const updated: CartResponse = {
      ...populatedCart,
      totalQuantity: 3,
      merchandiseSubtotalMinor: '37500000',
      items: [
        {
          ...populatedCart.items[0],
          quantity: 3,
          lineSubtotalMinor: '37500000',
        },
      ],
    };
    vi.mocked(cartApi.updateCartItemClient).mockResolvedValueOnce(updated);

    render(<CartView initialCart={populatedCart} />);
    fireEvent.click(screen.getByRole('button', { name: 'Increase quantity for ThinkPad X1 Carbon' }));

    await waitFor(() => {
      expect(cartApi.updateCartItemClient).toHaveBeenCalledWith('item_1', 3);
    });
    expect(screen.getByText('Updated quantity for ThinkPad X1 Carbon.')).toBeInTheDocument();
  });

  it('removes an item and shows empty state when last item removed', async () => {
    vi.mocked(cartApi.removeCartItemClient).mockResolvedValueOnce(emptyCart);

    render(<CartView initialCart={populatedCart} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));

    await waitFor(() => {
      expect(cartApi.removeCartItemClient).toHaveBeenCalledWith('item_1');
    });
    expect(screen.getByText('Your cart is empty')).toBeInTheDocument();
  });

  it('clears the cart after confirmation', async () => {
    vi.mocked(cartApi.clearCartClient).mockResolvedValueOnce(emptyCart);

    render(<CartView initialCart={populatedCart} />);
    fireEvent.click(screen.getByRole('button', { name: 'Clear Cart' }));
    expect(screen.getByText('Clear shopping cart?')).toBeInTheDocument();

    const confirmButtons = screen.getAllByRole('button', { name: 'Clear Cart' });
    fireEvent.click(confirmButtons[confirmButtons.length - 1]);

    await waitFor(() => {
      expect(cartApi.clearCartClient).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByText('Your cart is empty')).toBeInTheDocument();
  });

  it('displays unavailable item messaging when requiresAttention is true', () => {
    const staleCart: CartResponse = {
      ...populatedCart,
      requiresAttention: true,
      merchandiseSubtotalMinor: '0',
      items: [
        {
          ...populatedCart.items[0],
          availabilityStatus: 'OFFER_UNAVAILABLE',
          isAvailable: false,
          unavailableReason: 'This offer is no longer available.',
        },
      ],
    };

    render(<CartView initialCart={staleCart} />);
    expect(screen.getByText('This offer is no longer available.')).toBeInTheDocument();
    expect(screen.getByText(/One or more items in your cart require attention/)).toBeInTheDocument();
  });

  it('renders error and retry state when initial load fails', async () => {
    vi.mocked(cartApi.fetchCartClient).mockResolvedValueOnce(emptyCart);

    render(<CartView initialCart={null} initialError="Unable to load your cart (503)." />);
    expect(screen.getByText('Could not load your cart')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    await waitFor(() => {
      expect(cartApi.fetchCartClient).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByText('Your cart is empty')).toBeInTheDocument();
  });
});

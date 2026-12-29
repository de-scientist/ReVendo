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
    validateCartClient: vi.fn(),
    acknowledgeCartItemPriceClient: vi.fn(),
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
  eligibleItemCount: 0,
  excludedItemCount: 0,
  actionRequiredItemCount: 0,
  merchandiseSubtotalMinor: '0',
  eligibleMerchandiseSubtotalMinor: '0',
  requiresAttention: false,
  requiresBuyerAction: false,
  isCartValid: true,
  validatedAt: '2026-12-29T12:00:00.000Z',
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
  eligibleItemCount: 1,
  excludedItemCount: 0,
  actionRequiredItemCount: 0,
  merchandiseSubtotalMinor: '25000000',
  eligibleMerchandiseSubtotalMinor: '25000000',
  items: [
    {
      id: 'item_1',
      productOfferId: 'offer_1',
      quantity: 2,
      unitPriceMinor: '12500000',
      observedUnitPriceMinor: '12500000',
      currentUnitPriceMinor: '12500000',
      priceChanged: false,
      previousUnitPriceMinor: null,
      priceChangeDirection: null,
      requiresPriceAcknowledgement: false,
      priceObservedAt: '2026-12-29T12:00:00.000Z',
      priceAcknowledgedAt: null,
      lineSubtotalMinor: '25000000',
      currency: 'KES',
      availabilityStatus: 'AVAILABLE',
      validationStatus: 'VALID',
      issueCodes: [],
      issues: [],
      isAvailable: true,
      isEligibleForCheckout: true,
      actionRequired: 'NONE',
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
      eligibleMerchandiseSubtotalMinor: '37500000',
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

  it('displays price increase warning, excludes from subtotal, and acknowledges new price', async () => {
    const priceChangedCart: CartResponse = {
      ...populatedCart,
      eligibleItemCount: 0,
      excludedItemCount: 1,
      actionRequiredItemCount: 1,
      merchandiseSubtotalMinor: '0',
      eligibleMerchandiseSubtotalMinor: '0',
      requiresAttention: true,
      requiresBuyerAction: true,
      isCartValid: false,
      items: [
        {
          ...populatedCart.items[0],
          unitPriceMinor: '14000000',
          observedUnitPriceMinor: '12500000',
          currentUnitPriceMinor: '14000000',
          priceChanged: true,
          previousUnitPriceMinor: '12500000',
          priceChangeDirection: 'INCREASED',
          requiresPriceAcknowledgement: true,
          validationStatus: 'PRICE_CHANGED',
          issueCodes: ['PRICE_INCREASED'],
          issues: [
            {
              code: 'PRICE_INCREASED',
              message:
                'The price of this offer has increased since it was added. Acknowledge the new price to include it in your subtotal.',
            },
          ],
          isEligibleForCheckout: false,
          actionRequired: 'ACKNOWLEDGE_PRICE',
          unavailableReason:
            'The price of this offer has increased since it was added. Acknowledge the new price to include it in your subtotal.',
        },
      ],
    };

    const acknowledgedCart: CartResponse = {
      ...populatedCart,
      merchandiseSubtotalMinor: '28000000',
      eligibleMerchandiseSubtotalMinor: '28000000',
      items: [
        {
          ...populatedCart.items[0],
          unitPriceMinor: '14000000',
          observedUnitPriceMinor: '14000000',
          currentUnitPriceMinor: '14000000',
          lineSubtotalMinor: '28000000',
        },
      ],
    };

    vi.mocked(cartApi.acknowledgeCartItemPriceClient).mockResolvedValueOnce(acknowledgedCart);

    render(<CartView initialCart={priceChangedCart} />);
    expect(screen.getByText('Price increased')).toBeInTheDocument();
    expect(screen.getByText('Previously KSh 125,000.00')).toBeInTheDocument();
    expect(screen.getByText('Excluded from eligible subtotal until resolved.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Accept New Price' }));
    await waitFor(() => {
      expect(cartApi.acknowledgeCartItemPriceClient).toHaveBeenCalledWith('item_1', '14000000');
    });
    expect(
      screen.getByText(/Acknowledged updated price \(KSh 140,000.00\) for ThinkPad X1 Carbon/),
    ).toBeInTheDocument();
  });

  it('displays price decrease and allows acknowledgement', () => {
    const decreasedCart: CartResponse = {
      ...populatedCart,
      eligibleItemCount: 0,
      excludedItemCount: 1,
      actionRequiredItemCount: 1,
      merchandiseSubtotalMinor: '0',
      eligibleMerchandiseSubtotalMinor: '0',
      requiresAttention: true,
      requiresBuyerAction: true,
      isCartValid: false,
      items: [
        {
          ...populatedCart.items[0],
          unitPriceMinor: '11000000',
          observedUnitPriceMinor: '12500000',
          currentUnitPriceMinor: '11000000',
          priceChanged: true,
          previousUnitPriceMinor: '12500000',
          priceChangeDirection: 'DECREASED',
          requiresPriceAcknowledgement: true,
          validationStatus: 'PRICE_CHANGED',
          issueCodes: ['PRICE_DECREASED'],
          issues: [
            {
              code: 'PRICE_DECREASED',
              message:
                'The price of this offer has decreased since it was added. Acknowledge the updated price to include it in your subtotal.',
            },
          ],
          isEligibleForCheckout: false,
          actionRequired: 'ACKNOWLEDGE_PRICE',
        },
      ],
    };

    render(<CartView initialCart={decreasedCart} />);
    expect(screen.getByText('Price decreased')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Accept New Price' })).toBeInTheDocument();
  });

  it('displays insufficient stock and allows adjusting quantity to available stock', async () => {
    const insufficientCart: CartResponse = {
      ...populatedCart,
      eligibleItemCount: 0,
      excludedItemCount: 1,
      actionRequiredItemCount: 1,
      merchandiseSubtotalMinor: '0',
      eligibleMerchandiseSubtotalMinor: '0',
      requiresAttention: true,
      requiresBuyerAction: true,
      isCartValid: false,
      items: [
        {
          ...populatedCart.items[0],
          quantity: 4,
          availableStock: 2,
          availabilityStatus: 'INSUFFICIENT_STOCK',
          validationStatus: 'INSUFFICIENT_STOCK',
          issueCodes: ['INSUFFICIENT_STOCK'],
          issues: [{ code: 'INSUFFICIENT_STOCK', message: 'Only 2 unit(s) currently available.' }],
          isAvailable: false,
          isEligibleForCheckout: false,
          actionRequired: 'REDUCE_QUANTITY',
          unavailableReason: 'Only 2 unit(s) currently available.',
        },
      ],
    };

    vi.mocked(cartApi.updateCartItemClient).mockResolvedValueOnce(populatedCart);

    render(<CartView initialCart={insufficientCart} />);
    expect(screen.getByText('Only 2 available (requested 4)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Set to 2' }));

    await waitFor(() => {
      expect(cartApi.updateCartItemClient).toHaveBeenCalledWith('item_1', 2);
    });
  });

  it('supports manual cart revalidation via Revalidate Cart button', async () => {
    vi.mocked(cartApi.validateCartClient).mockResolvedValueOnce(populatedCart);

    render(<CartView initialCart={populatedCart} />);
    fireEvent.click(screen.getByRole('button', { name: 'Revalidate Cart' }));

    await waitFor(() => {
      expect(cartApi.validateCartClient).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByText('All cart items are valid and up to date.')).toBeInTheDocument();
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

  it('displays unavailable item messaging when requiresBuyerAction is true', () => {
    const staleCart: CartResponse = {
      ...populatedCart,
      eligibleItemCount: 0,
      excludedItemCount: 1,
      actionRequiredItemCount: 1,
      requiresAttention: true,
      requiresBuyerAction: true,
      isCartValid: false,
      merchandiseSubtotalMinor: '0',
      eligibleMerchandiseSubtotalMinor: '0',
      items: [
        {
          ...populatedCart.items[0],
          availabilityStatus: 'OFFER_UNAVAILABLE',
          validationStatus: 'OFFER_UNAVAILABLE',
          issueCodes: ['OFFER_INACTIVE'],
          issues: [{ code: 'OFFER_INACTIVE', message: 'This offer is no longer available.' }],
          isAvailable: false,
          isEligibleForCheckout: false,
          actionRequired: 'REMOVE_ITEM',
          unavailableReason: 'This offer is no longer available.',
        },
      ],
    };

    render(<CartView initialCart={staleCart} />);
    expect(screen.getByText('This offer is no longer available.')).toBeInTheDocument();
    expect(screen.getByText(/item\(s\) in your cart require attention/)).toBeInTheDocument();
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

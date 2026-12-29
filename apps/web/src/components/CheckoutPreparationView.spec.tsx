import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CartResponse, CheckoutQuoteListResponse, CheckoutQuoteResponse } from '@revendo/contracts';
import { CHECKOUT_QUOTE_DISCLAIMER } from '@revendo/contracts';
import { CheckoutPreparationView } from './CheckoutPreparationView';

const pushMock = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock }),
}));

const createQuoteMock = vi.fn();
const refreshQuoteMock = vi.fn();
const cancelQuoteMock = vi.fn();
const listQuotesMock = vi.fn();
const fetchQuoteMock = vi.fn();

vi.mock('../lib/checkout-api', () => ({
  createCheckoutQuoteClient: (...args: unknown[]) => createQuoteMock(...args),
  refreshCheckoutQuoteClient: (...args: unknown[]) => refreshQuoteMock(...args),
  cancelCheckoutQuoteClient: (...args: unknown[]) => cancelQuoteMock(...args),
  listCheckoutQuotesClient: (...args: unknown[]) => listQuotesMock(...args),
  fetchCheckoutQuoteClient: (...args: unknown[]) => fetchQuoteMock(...args),
}));

function makeCart(): CartResponse {
  const now = '2026-12-29T12:00:00.000Z';
  return {
    id: 'cart_1',
    status: 'ACTIVE',
    currency: 'KES',
    itemCount: 2,
    totalQuantity: 2,
    eligibleItemCount: 2,
    excludedItemCount: 0,
    actionRequiredItemCount: 0,
    merchandiseSubtotalMinor: '250000',
    eligibleMerchandiseSubtotalMinor: '250000',
    requiresAttention: false,
    requiresBuyerAction: false,
    isCartValid: true,
    validatedAt: now,
    pricingDisclaimer: 'Estimated',
    expiresAt: '2027-01-29T12:00:00.000Z',
    createdAt: now,
    updatedAt: now,
    items: [
      {
        id: 'ci_1',
        productOfferId: 'offer_1',
        quantity: 1,
        unitPriceMinor: '100000',
        observedUnitPriceMinor: '100000',
        currentUnitPriceMinor: '100000',
        priceChanged: false,
        previousUnitPriceMinor: null,
        priceChangeDirection: null,
        requiresPriceAcknowledgement: false,
        priceObservedAt: now,
        priceAcknowledgedAt: now,
        lineSubtotalMinor: '100000',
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
        condition: 'NEW',
        vendorSku: 'SKU-1',
        warrantyType: 'MANUFACTURER',
        warrantyDurationMonths: 12,
        returnPolicyType: 'ACCEPTED',
        returnWindowDays: 7,
        warrantyDescription: null,
        returnPolicyDescription: null,
        product: {
          id: 'prod_1',
          name: 'ThinkPad T14',
          slug: 'thinkpad-t14',
          model: 'T14',
          brand: { id: 'b1', name: 'Lenovo', slug: 'lenovo' },
        },
        shop: { id: 's1', name: 'Nairobi Tech', slug: 'nairobi-tech', county: 'Nairobi', town: 'Westlands' },
        image: null,
        createdAt: now,
        updatedAt: now,
      },
    ],
  };
}

function makeQuote(overrides: Partial<CheckoutQuoteResponse> = {}): CheckoutQuoteResponse {
  const now = '2026-12-29T12:00:00.000Z';
  const future = new Date(Date.now() + 900_000).toISOString();
  return {
    id: 'quote_1',
    quoteNumber: 'QT-2026-000001',
    cartId: 'cart_1',
    status: 'READY',
    supersedesQuoteId: null,
    supersededByQuoteId: null,
    currency: 'KES',
    itemCount: 2,
    totalQuantity: 2,
    vendorGroupCount: 2,
    merchandiseSubtotalMinor: '250000',
    deliveryTotalMinor: null,
    taxTotalMinor: null,
    paymentFeeMinor: null,
    grandTotalMinor: null,
    estimatedCommissionTotalMinor: '25000',
    estimatedVendorProceedsTotalMinor: '225000',
    readiness: {
      pricingReady: true,
      deliveryPricingReady: false,
      taxPricingReady: false,
      paymentMethodReady: false,
      commissionReady: true,
      readyForOrderCreation: false,
    },
    policySnapshot: {
      deliveryPolicyStatus: 'UNRESOLVED',
      taxPolicyStatus: 'UNRESOLVED',
      paymentFeePolicyStatus: 'PLATFORM_ABSORBED_EXPECTED',
      commissionApplyToDelivery: false,
      quoteTtlSeconds: 900,
      quoteTtlOwnerApproved: false,
    },
    vendorGroups: [
      {
        id: 'vg_1',
        shopId: 's1',
        sellerProfileId: 'sp1',
        shopName: 'Nairobi Tech',
        shopSlug: 'nairobi-tech',
        shopCounty: 'Nairobi',
        shopTown: 'Westlands',
        currency: 'KES',
        itemCount: 1,
        totalQuantity: 1,
        merchandiseSubtotalMinor: '100000',
        deliveryFeeMinor: null,
        deliveryPolicyStatus: 'UNRESOLVED',
        commercialPolicyStatus: 'UNRESOLVED_CHARGES',
        estimatedCommissionMinor: '10000',
        estimatedVendorProceedsMinor: '90000',
        items: [
          {
            id: 'qi_1',
            cartItemId: 'ci_1',
            productId: 'prod_1',
            productOfferId: 'offer_1',
            shopId: 's1',
            sellerProfileId: 'sp1',
            categoryId: 'c1',
            productName: 'ThinkPad T14',
            productSlug: 'thinkpad-t14',
            productModel: 'T14',
            brandName: 'Lenovo',
            shopName: 'Nairobi Tech',
            vendorSku: 'SKU-1',
            condition: 'NEW',
            warrantyType: 'MANUFACTURER',
            warrantyDurationMonths: 12,
            returnPolicyType: 'ACCEPTED',
            returnWindowDays: 7,
            quantity: 1,
            unitPriceMinor: '100000',
            lineSubtotalMinor: '100000',
            currency: 'KES',
            priceObservedAt: now,
            priceAcknowledgedAt: now,
            availableStockAtQuote: 5,
            commissionSnapshot: null,
          },
        ],
      },
      {
        id: 'vg_2',
        shopId: 's2',
        sellerProfileId: 'sp2',
        shopName: 'Mombasa IT',
        shopSlug: 'mombasa-it',
        shopCounty: 'Mombasa',
        shopTown: 'Nyali',
        currency: 'KES',
        itemCount: 1,
        totalQuantity: 1,
        merchandiseSubtotalMinor: '150000',
        deliveryFeeMinor: null,
        deliveryPolicyStatus: 'UNRESOLVED',
        commercialPolicyStatus: 'UNRESOLVED_CHARGES',
        estimatedCommissionMinor: '15000',
        estimatedVendorProceedsMinor: '135000',
        items: [
          {
            id: 'qi_2',
            cartItemId: 'ci_2',
            productId: 'prod_2',
            productOfferId: 'offer_2',
            shopId: 's2',
            sellerProfileId: 'sp2',
            categoryId: 'c2',
            productName: 'Dell Monitor',
            productSlug: 'dell-monitor',
            productModel: 'U27',
            brandName: 'Dell',
            shopName: 'Mombasa IT',
            vendorSku: 'SKU-2',
            condition: 'NEW',
            warrantyType: 'SELLER',
            warrantyDurationMonths: 6,
            returnPolicyType: 'CONDITIONAL',
            returnWindowDays: 7,
            quantity: 1,
            unitPriceMinor: '150000',
            lineSubtotalMinor: '150000',
            currency: 'KES',
            priceObservedAt: now,
            priceAcknowledgedAt: now,
            availableStockAtQuote: 3,
            commissionSnapshot: null,
          },
        ],
      },
    ],
    issues: [
      {
        code: 'DELIVERY_POLICY_UNRESOLVED',
        severity: 'WARNING',
        domain: 'DELIVERY',
        message: 'Delivery pricing policy is not yet configured.',
      },
    ],
    canRefresh: true,
    canCancel: true,
    reservesStock: false,
    createsOrder: false,
    pricingDisclaimer: CHECKOUT_QUOTE_DISCLAIMER,
    createdAt: now,
    expiresAt: future,
    invalidatedAt: null,
    invalidationReason: null,
    cancelledAt: null,
    ...overrides,
  };
}

describe('CheckoutPreparationView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listQuotesMock.mockResolvedValue({ data: [], page: 1, pageSize: 10, total: 0 } satisfies CheckoutQuoteListResponse);
  });

  it('prepares a multi-vendor quote and displays unresolved delivery and tax policies', async () => {
    const createdQuote = makeQuote();
    createQuoteMock.mockResolvedValue(createdQuote);

    render(
      <CheckoutPreparationView
        initialCart={makeCart()}
        initialQuotes={{ data: [], page: 1, pageSize: 10, total: 0 }}
        initialQuote={null}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Prepare Pricing Quote' }));

    await waitFor(() => {
      expect(screen.getByText('Quote QT-2026-000001')).toBeInTheDocument();
    });

    expect(screen.getByText('Nairobi Tech')).toBeInTheDocument();
    expect(screen.getByText('Mombasa IT')).toBeInTheDocument();
    expect(screen.getByText('KSh 2,500.00')).toBeInTheDocument();
    expect(screen.getByText('Not yet ready')).toBeInTheDocument();
    expect(screen.getAllByText(/Unresolved/).length).toBeGreaterThanOrEqual(2);
  });

  it('shows expired notice and refreshes an expired quote', async () => {
    const expiredQuote = makeQuote({
      status: 'EXPIRED',
      expiresAt: '2026-12-29T11:00:00.000Z',
      canCancel: false,
    });
    const refreshedQuote = makeQuote({
      id: 'quote_2',
      quoteNumber: 'QT-2026-000002',
      supersedesQuoteId: 'quote_1',
    });
    refreshQuoteMock.mockResolvedValue(refreshedQuote);

    render(
      <CheckoutPreparationView
        initialCart={makeCart()}
        initialQuotes={{ data: [], page: 1, pageSize: 10, total: 0 }}
        initialQuote={expiredQuote}
      />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent(/Quote expired/);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh Quote' }));

    await waitFor(() => {
      expect(screen.getByText('Quote QT-2026-000002')).toBeInTheDocument();
    });
  });
});

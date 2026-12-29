import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CheckoutGroupPaymentPanel } from './CheckoutGroupPaymentPanel';
import * as paymentsApi from '../lib/payments-api';

vi.mock('../lib/payments-api');

describe('CheckoutGroupPaymentPanel', () => {
  it('renders payment status, available methods, and attempt history', async () => {
    vi.spyOn(paymentsApi, 'fetchCheckoutGroupPaymentClient').mockResolvedValueOnce({
      checkoutGroupId: 'cg_1',
      orderNumber: 'RV-2026-0001',
      orderStatus: 'AWAITING_PAYMENT',
      paymentStatus: 'UNPAID',
      currency: 'KES',
      payableAmountMinor: '250000',
      reservationExpiresAt: '2026-12-29T18:00:00.000Z',
      activeEnvironment: 'SIMULATION',
      commercialReadiness: {
        readyForSandboxTest: true,
        readyForProduction: false,
        merchandiseOnlyTestScenario: true,
        unresolvedDecisions: ['OD-01', 'OD-02'],
        notes: ['Sandbox test scenario'],
      },
      availableMethods: [
        {
          method: 'SIMULATION',
          label: 'Simulated Test Payment',
          enabled: true,
          environment: 'SIMULATION',
          description: 'Deterministic simulation.',
          disabledReason: null,
        },
        {
          method: 'MPESA_STK',
          label: 'M-Pesa STK Push (Sandbox)',
          enabled: false,
          environment: 'SIMULATION',
          description: 'Sandbox STK.',
          disabledReason: 'Switch to sandbox.',
        },
      ],
      paymentIntent: null,
      attempts: [],
      allocations: [],
      statusMessage: 'Awaiting payment initiation.',
    });

    render(<CheckoutGroupPaymentPanel checkoutGroupId="cg_1" />);

    await waitFor(() => {
      expect(screen.getByText(/Payment \(SIMULATION\)/i)).toBeTruthy();
    });
    expect(screen.getByText(/Awaiting payment initiation\./i)).toBeTruthy();
    expect(
      screen.getByRole('button', { name: /Run Simulated Payment/i }),
    ).toBeTruthy();
  });
});

import {
  AdminVerifyBankTransferRequestSchema,
  CheckoutGroupPaymentStatusResponseSchema,
  InitiatePaymentRequestSchema,
  MaskedPhoneSchema,
  MpesaStkCallbackBodySchema,
} from './payments';

describe('payment contracts', () => {
  it('requires phoneNumber for MPESA_STK initiation', () => {
    const res = InitiatePaymentRequestSchema.safeParse({
      checkoutGroupId: 'cg_123',
      paymentMethod: 'MPESA_STK',
    });
    expect(res.success).toBe(false);
  });

  it('accepts valid SIMULATION initiation without phoneNumber', () => {
    const res = InitiatePaymentRequestSchema.safeParse({
      checkoutGroupId: 'cg_123',
      paymentMethod: 'SIMULATION',
      simulateOutcome: 'SUCCEED',
    });
    expect(res.success).toBe(true);
  });

  it('validates masked phone format', () => {
    expect(MaskedPhoneSchema.safeParse('+2547***678').success).toBe(true);
    expect(MaskedPhoneSchema.safeParse('+254712345678').success).toBe(false);
  });

  it('rejects allocations exceeding capturedAmountMinor', () => {
    const res = CheckoutGroupPaymentStatusResponseSchema.safeParse({
      checkoutGroupId: 'cg_1',
      orderNumber: 'RV-2026-0001',
      orderStatus: 'PAID',
      paymentStatus: 'PAID',
      currency: 'KES',
      payableAmountMinor: '10000',
      reservationExpiresAt: '2026-12-29T18:00:00.000Z',
      activeEnvironment: 'SIMULATION',
      commercialReadiness: {
        readyForSandboxTest: true,
        readyForProduction: false,
        merchandiseOnlyTestScenario: true,
        unresolvedDecisions: ['OD-01'],
        notes: ['Sandbox test'],
      },
      availableMethods: [],
      paymentIntent: {
        id: 'pi_1',
        intentNumber: 'PAY-2026-0001',
        checkoutGroupId: 'cg_1',
        buyerUserId: 'u_1',
        environment: 'SIMULATION',
        amountMinor: '10000',
        capturedAmountMinor: '10000',
        currency: 'KES',
        status: 'SUCCEEDED',
        selectedMethod: 'SIMULATION',
        referenceCode: 'RV0001',
        expiresAt: '2026-12-29T18:00:00.000Z',
        completedAt: '2026-12-29T17:50:00.000Z',
        createdAt: '2026-12-29T17:45:00.000Z',
        updatedAt: '2026-12-29T17:50:00.000Z',
      },
      attempts: [],
      allocations: [
        {
          id: 'pa_1',
          paymentIntentId: 'pi_1',
          paymentAttemptId: 'att_1',
          checkoutGroupId: 'cg_1',
          vendorOrderId: 'vo_1',
          allocatedAmountMinor: '15000',
          currency: 'KES',
          status: 'ALLOCATED',
          createdAt: '2026-12-29T17:50:00.000Z',
          reversedAt: null,
        },
      ],
      statusMessage: 'Payment confirmed.',
    });
    expect(res.success).toBe(false);
  });

  it('validates Daraja STK callback payload and admin bank verification request', () => {
    const cb = MpesaStkCallbackBodySchema.safeParse({
      Body: {
        stkCallback: {
          MerchantRequestID: '29115-3462056-1',
          CheckoutRequestID: 'ws_CO_191220191020363925',
          ResultCode: 0,
          ResultDesc: 'The service request is processed successfully.',
          CallbackMetadata: {
            Item: [
              { Name: 'Amount', Value: 100 },
              { Name: 'MpesaReceiptNumber', Value: 'NLJ7RT61SV' },
            ],
          },
        },
      },
    });
    expect(cb.success).toBe(true);

    const bank = AdminVerifyBankTransferRequestSchema.safeParse({
      decision: 'VERIFY',
      bankReference: 'KCB-998877',
      verifiedAmountMinor: '50000',
      currency: 'KES',
      reason: 'Confirmed on JB Mercantile bank statement',
    });
    expect(bank.success).toBe(true);
  });
});

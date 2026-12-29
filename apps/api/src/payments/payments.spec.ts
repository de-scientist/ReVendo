import { loadEnv } from '../config/env';
import { ManualBankTransferVerificationAdapter } from './adapters/bank-transfer-verification.adapter';
import { MpesaDarajaSandboxProvider } from './adapters/mpesa-daraja-sandbox.provider';
import { MpesaPaybillReconciliationAdapter } from './adapters/paybill-reconciliation.adapter';
import { SimulationPaymentProvider } from './adapters/simulation-payment.provider';
import { PaymentConfigService } from './payment-config.service';

describe('Payments Unit Suite', () => {
  const baseEnv = loadEnv({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://revendo:revendo@localhost:5432/revendo_test',
    SESSION_SECRET: 'test-session-secret-at-least-32-chars!!',
    PAYMENT_ENVIRONMENT: 'sandbox',
    MPESA_SANDBOX_CONSUMER_KEY: 'test_consumer_key',
    MPESA_SANDBOX_CONSUMER_SECRET: 'super_secret_consumer_secret',
    MPESA_SANDBOX_SHORTCODE: '174379',
    MPESA_SANDBOX_PASSKEY: 'super_secret_passkey',
    MPESA_SANDBOX_CALLBACK_URL: 'https://sandbox.example.com/api/v1/payments/webhooks/mpesa',
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('fails closed when PAYMENT_ENVIRONMENT=production without authorization gate', () => {
    expect(() =>
      loadEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://revendo:revendo@localhost:5432/revendo_prod',
        SESSION_SECRET: 'prod-session-secret-at-least-32-characters-long',
        EMAIL_PROVIDER: 'smtp',
        MEDIA_STORAGE_PROVIDER: 'cloudinary',
        CLOUDINARY_CLOUD_NAME: 'revendo',
        CLOUDINARY_API_KEY: 'key',
        CLOUDINARY_API_SECRET: 'secret',
        PAYMENT_ENVIRONMENT: 'production',
        PAYMENT_PRODUCTION_AUTHORIZED: 'false',
      }),
    ).toThrow(/PAYMENT_ENVIRONMENT=production is blocked/);
  });

  it('evaluates commercial readiness as sandbox-only with unresolved decisions', () => {
    const daraja = new MpesaDarajaSandboxProvider(baseEnv);
    const config = new PaymentConfigService(baseEnv, daraja);

    const readiness = config.evaluateCommercialReadiness({
      currency: 'KES',
      merchandiseSubtotalMinor: 500000n,
      deliveryTotalMinor: null,
      taxTotalMinor: null,
      paymentFeeMinor: null,
    });

    expect(readiness.readyForProduction).toBe(false);
    expect(readiness.readyForSandboxTest).toBe(true);
    expect(readiness.merchandiseOnlyTestScenario).toBe(true);
    expect(readiness.unresolvedDecisions).toEqual(
      expect.arrayContaining(['OD-01', 'OD-02', 'OD-05', 'OD-06', 'LEG-02', 'LEG-03']),
    );
  });

  it('SimulationPaymentProvider produces deterministic SUCCEED, FAIL, and PENDING outcomes', async () => {
    const sim = new SimulationPaymentProvider();
    const succeed = await sim.initiatePayment({
      environment: 'SIMULATION',
      paymentIntentId: 'pi_1',
      paymentAttemptId: 'att_1',
      checkoutGroupId: 'cg_1',
      orderNumber: 'RV-2026-0001',
      referenceCode: 'RV0001',
      merchantReference: 'RV_0001_A',
      amountMinor: 150000n,
      currency: 'KES',
      paymentMethod: 'SIMULATION',
      simulateOutcome: 'SUCCEED',
    });

    expect(succeed.accepted).toBe(true);
    expect(succeed.attemptStatus).toBe('INITIATED');
    expect(succeed.immediateEvent?.outcome).toBe('SUCCEEDED');
    expect(succeed.immediateEvent?.providerTransactionRef).toMatch(/^SIM_TXN_/);

    const verifyMismatch = await sim.verifyPayment({
      environment: 'SIMULATION',
      merchantReference: 'RV_0001_A',
      expectedAmountMinor: 150000n,
      expectedCurrency: 'KES',
      eventAmountMinor: 140000n,
      eventCurrency: 'KES',
      eventOutcome: 'SUCCEEDED',
    });
    expect(verifyMismatch.verified).toBe(false);
    expect(verifyMismatch.outcome).toBe('REJECTED');

    const pending = await sim.initiatePayment({
      environment: 'SIMULATION',
      paymentIntentId: 'pi_1',
      paymentAttemptId: 'att_2',
      checkoutGroupId: 'cg_1',
      orderNumber: 'RV-2026-0001',
      referenceCode: 'RV0001',
      merchantReference: 'RV_0001_B',
      amountMinor: 150000n,
      currency: 'KES',
      paymentMethod: 'SIMULATION',
      simulateOutcome: 'PENDING',
    });
    expect(pending.accepted).toBe(true);
    expect(pending.attemptStatus).toBe('AWAITING_PROVIDER');
    expect(pending.immediateEvent).toBeUndefined();
  });

  it('MpesaDarajaSandboxProvider treats STK Push ResponseCode=0 as AWAITING_PROVIDER (pending), never SUCCEEDED', async () => {
    const fetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ access_token: 'sandbox_tok_123', expires_in: '3599' }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          MerchantRequestID: '29115-3462056-1',
          CheckoutRequestID: 'ws_CO_191220191020363925',
          ResponseCode: '0',
          ResponseDescription: 'Success. Request accepted for processing',
          CustomerMessage: 'Success. Request accepted for processing',
        }),
      } as Response);

    const daraja = new MpesaDarajaSandboxProvider(baseEnv);
    const res = await daraja.initiatePayment({
      environment: 'SANDBOX',
      paymentIntentId: 'pi_1',
      paymentAttemptId: 'att_1',
      checkoutGroupId: 'cg_1',
      orderNumber: 'RV-2026-0001',
      referenceCode: 'RV0001',
      merchantReference: 'RV_0001_A',
      amountMinor: 250000n,
      currency: 'KES',
      paymentMethod: 'MPESA_STK',
      normalizedPhone: '+254708920430',
      maskedPayerRef: '+2547***430',
    });

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(res.accepted).toBe(true);
    expect(res.attemptStatus).toBe('AWAITING_PROVIDER');
    expect(res.providerRequestId).toBe('ws_CO_191220191020363925');
    expect(res.immediateEvent).toBeUndefined();
  });

  it('MpesaDarajaSandboxProvider marks network timeout as UNKNOWN and handles OAuth failure', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: false,
      status: 401,
      json: async () => ({ errorMessage: 'Invalid credentials' }),
    } as Response);

    const daraja = new MpesaDarajaSandboxProvider(baseEnv);
    const authFail = await daraja.initiatePayment({
      environment: 'SANDBOX',
      paymentIntentId: 'pi_1',
      paymentAttemptId: 'att_1',
      checkoutGroupId: 'cg_1',
      orderNumber: 'RV-2026-0001',
      referenceCode: 'RV0001',
      merchantReference: 'RV_0001_A',
      amountMinor: 10000n,
      currency: 'KES',
      paymentMethod: 'MPESA_STK',
      normalizedPhone: '+254708920430',
    });
    expect(authFail.accepted).toBe(false);
    expect(authFail.failureCode).toBe('PROVIDER_AUTH_FAILED');

    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ access_token: 'tok_2', expires_in: '3599' }),
      } as Response)
      .mockRejectedValueOnce(new Error('ETIMEDOUT'));

    const timeoutRes = await daraja.initiatePayment({
      environment: 'SANDBOX',
      paymentIntentId: 'pi_1',
      paymentAttemptId: 'att_2',
      checkoutGroupId: 'cg_1',
      orderNumber: 'RV-2026-0001',
      referenceCode: 'RV0001',
      merchantReference: 'RV_0001_B',
      amountMinor: 10000n,
      currency: 'KES',
      paymentMethod: 'MPESA_STK',
      normalizedPhone: '+254708920430',
    });
    expect(timeoutRes.accepted).toBe(false);
    expect(timeoutRes.attemptStatus).toBe('UNKNOWN');
  });

  it('MpesaDarajaSandboxProvider parses callback and masks phone without leaking secrets', async () => {
    const daraja = new MpesaDarajaSandboxProvider(baseEnv);
    const event = await daraja.processProviderEvent({
      environment: 'SANDBOX',
      rawBody: {
        Body: {
          stkCallback: {
            MerchantRequestID: '29115-3462056-1',
            CheckoutRequestID: 'ws_CO_191220191020363925',
            ResultCode: 0,
            ResultDesc: 'The service request is processed successfully.',
            CallbackMetadata: {
              Item: [
                { Name: 'Amount', Value: 1500 },
                { Name: 'MpesaReceiptNumber', Value: 'NLJ7RT61SV' },
                { Name: 'TransactionDate', Value: 20261229153000 },
                { Name: 'PhoneNumber', Value: 254708920430 },
              ],
            },
          },
        },
      },
    });

    expect(event.outcome).toBe('SUCCEEDED');
    expect(event.amountMinor).toBe(150000n);
    expect(event.providerTransactionRef).toBe('NLJ7RT61SV');
    expect(event.maskedPayerRef).toBe('+2547***430');
    expect(JSON.stringify(event.sanitizedPayload)).not.toContain('254708920430');
  });

  it('Paybill and Bank adapters normalize and enforce exact amount verification', () => {
    const paybill = new MpesaPaybillReconciliationAdapter();
    const evt = paybill.normalizePaybillNotification({
      providerTransactionRef: 'PB_998877',
      accountReference: 'rv0001',
      amountMinor: 50000n,
      currency: 'KES',
      receivingShortcode: '174379',
      transactionTimestamp: new Date('2026-12-29T12:00:00Z'),
    });
    expect(evt.accountReference).toBe('RV0001');
    expect(evt.providerEventId).toBe('paybill_PB_998877');

    const bank = new ManualBankTransferVerificationAdapter();
    const mismatch = bank.evaluateAdminVerification({
      decision: 'VERIFY',
      bankReference: 'KCB12345',
      verifiedAmountMinor: 40000n,
      currency: 'KES',
      expectedAmountMinor: 50000n,
      adminUserId: 'adm_1',
      reason: 'Short payment on statement',
    });
    expect(mismatch.verified).toBe(false);
    expect(mismatch.outcome).toBe('REJECTED');

    const ok = bank.evaluateAdminVerification({
      decision: 'VERIFY',
      bankReference: 'KCB12345',
      verifiedAmountMinor: 50000n,
      currency: 'KES',
      expectedAmountMinor: 50000n,
      adminUserId: 'adm_1',
      reason: 'Matched exact credit on JB Mercantile statement',
    });
    expect(ok.verified).toBe(true);
    expect(ok.outcome).toBe('SUCCEEDED');
  });
});

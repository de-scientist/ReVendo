import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  MpesaStkCallbackBodySchema,
  normalizeKenyaPhone,
} from '@revendo/contracts';
import { redactSensitive } from '../../common/logging/redact.util';
import { APP_ENV } from '../../config/app-config.module';
import type { AppEnv } from '../../config/env';
import type {
  NormalizedProviderEvent,
  PaymentProviderAdapter,
  ProviderEventParseInput,
  ProviderInitiateInput,
  ProviderInitiateResult,
  ProviderQueryInput,
  ProviderQueryResult,
  ProviderReconcileInput,
  ProviderReconcileResult,
  ProviderVerificationResult,
  ProviderVerifyInput,
} from './payment-provider.interface';

/**
 * Safaricom Daraja API v1 Sandbox Adapter (M-Pesa Express / STK Push).
 *
 * Official Daraja API v1 Sandbox Reference:
 * - OAuth: GET https://sandbox.safaricom.co.ke/oauth/v1/generate?grant_type=client_credentials
 * - STK Push: POST https://sandbox.safaricom.co.ke/mpesa/stkpush/v1/processrequest
 * - STK Query: POST https://sandbox.safaricom.co.ke/mpesa/stkpushquery/v1/query
 *
 * Security notes:
 * - Strictly pinned to sandbox.safaricom.co.ke in Phase 6.5 (never live production URLs).
 * - Daraja STK callbacks are NOT cryptographically signed by Safaricom. Therefore,
 *   callbacks are corroborated via strict CheckoutRequestID + MerchantRequestID + Amount
 *   matching and STK Push Query (`stkpushquery/v1/query`) where sandbox credentials exist.
 * - Never logs Consumer Key, Consumer Secret, Passkey, OAuth Bearer tokens, or full phones.
 */
@Injectable()
export class MpesaDarajaSandboxProvider implements PaymentProviderAdapter {
  readonly provider = 'MPESA_DARAJA' as const;
  readonly supportedMethods = ['MPESA_STK'] as const;

  private readonly logger = new Logger(MpesaDarajaSandboxProvider.name);
  private readonly sandboxBaseUrl = 'https://sandbox.safaricom.co.ke';
  private cachedToken: { token: string; expiresAtMs: number } | null = null;

  constructor(@Inject(APP_ENV) private readonly env: AppEnv) {}

  private getSandboxCredentials() {
    const consumerKey =
      this.env.MPESA_SANDBOX_CONSUMER_KEY || this.env.DARAJA_CONSUMER_KEY;
    const consumerSecret =
      this.env.MPESA_SANDBOX_CONSUMER_SECRET || this.env.DARAJA_CONSUMER_SECRET;
    const shortcode =
      this.env.MPESA_SANDBOX_SHORTCODE || this.env.DARAJA_SHORTCODE;
    const passkey =
      this.env.MPESA_SANDBOX_PASSKEY || this.env.DARAJA_PASSKEY;
    const callbackUrl =
      this.env.MPESA_SANDBOX_CALLBACK_URL || this.env.DARAJA_CALLBACK_URL;

    return { consumerKey, consumerSecret, shortcode, passkey, callbackUrl };
  }

  hasCredentials(): boolean {
    const creds = this.getSandboxCredentials();
    return Boolean(
      creds.consumerKey &&
        creds.consumerSecret &&
        creds.shortcode &&
        creds.passkey &&
        creds.callbackUrl,
    );
  }

  /** Format Daraja timestamp YYYYMMDDHHmmss in EAT (UTC+3). */
  formatDarajaTimestamp(date: Date = new Date()): string {
    const eatMs = date.getTime() + 3 * 60 * 60 * 1000;
    const d = new Date(eatMs);
    const pad = (n: number) => String(n).padStart(2, '0');
    return (
      `${d.getUTCFullYear()}` +
      `${pad(d.getUTCMonth() + 1)}` +
      `${pad(d.getUTCDate())}` +
      `${pad(d.getUTCHours())}` +
      `${pad(d.getUTCMinutes())}` +
      `${pad(d.getUTCSeconds())}`
    );
  }

  buildPassword(shortcode: string, passkey: string, timestamp: string): string {
    return Buffer.from(`${shortcode}${passkey}${timestamp}`, 'utf8').toString('base64');
  }

  maskKenyanPhone(e164Phone: string): string {
    return e164Phone.replace(/(\+254\d)(\d{5})(\d{3})/, '$1***$3');
  }

  private async getAccessToken(): Promise<string> {
    if (this.cachedToken && Date.now() < this.cachedToken.expiresAtMs - 30_000) {
      return this.cachedToken.token;
    }
    const { consumerKey, consumerSecret } = this.getSandboxCredentials();
    if (!consumerKey || !consumerSecret) {
      throw new Error('DARAJA_SANDBOX_CREDENTIALS_MISSING');
    }

    const basic = Buffer.from(`${consumerKey}:${consumerSecret}`, 'utf8').toString('base64');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);

    try {
      const response = await fetch(
        `${this.sandboxBaseUrl}/oauth/v1/generate?grant_type=client_credentials`,
        {
          method: 'GET',
          headers: { Authorization: `Basic ${basic}` },
          signal: controller.signal,
        },
      );
      if (!response.ok) {
        throw new Error(`DARAJA_AUTH_HTTP_${response.status}`);
      }
      const data = (await response.json()) as { access_token?: string; expires_in?: string };
      if (!data.access_token) {
        throw new Error('DARAJA_AUTH_TOKEN_MISSING');
      }
      const expiresSec = Number(data.expires_in ?? '3599');
      this.cachedToken = {
        token: data.access_token,
        expiresAtMs: Date.now() + (Number.isFinite(expiresSec) ? expiresSec * 1000 : 3500_000),
      };
      return data.access_token;
    } finally {
      clearTimeout(timer);
    }
  }

  async initiatePayment(input: ProviderInitiateInput): Promise<ProviderInitiateResult> {
    if (input.environment !== 'SANDBOX') {
      return {
        accepted: false,
        attemptStatus: 'FAILED',
        failureCode: 'ENVIRONMENT_NOT_SANDBOX',
        failureDescription: 'M-Pesa Daraja sandbox adapter is restricted to SANDBOX mode.',
      };
    }

    if (!this.hasCredentials()) {
      return {
        accepted: false,
        attemptStatus: 'FAILED',
        failureCode: 'SANDBOX_CREDENTIALS_UNCONFIGURED',
        failureDescription:
          'Daraja sandbox credentials are not configured on this server.',
      };
    }

    const normalized = input.normalizedPhone ?? (input.maskedPayerRef ? null : null);
    if (!normalized) {
      return {
        accepted: false,
        attemptStatus: 'FAILED',
        failureCode: 'INVALID_PHONE',
        failureDescription: 'Valid Kenyan phone number is required for M-Pesa STK Push.',
      };
    }

    // Daraja STK Push expects integer KES shillings (no fractional cents).
    if (input.amountMinor % 100n !== 0n) {
      return {
        accepted: false,
        attemptStatus: 'FAILED',
        failureCode: 'FRACTIONAL_KES_UNSUPPORTED',
        failureDescription:
          'M-Pesa STK Push requires whole KES shilling amounts without fractional cents.',
      };
    }

    const kesAmount = Number(input.amountMinor / 100n);
    const { shortcode, passkey, callbackUrl } = this.getSandboxCredentials();
    const timestamp = this.formatDarajaTimestamp();
    const password = this.buildPassword(shortcode!, passkey!, timestamp);
    const msisdn = normalized.replace(/^\+/, '');

    let accessToken: string;
    try {
      accessToken = await this.getAccessToken();
    } catch (err) {
      const code = err instanceof Error ? err.message : 'DARAJA_AUTH_ERROR';
      this.logger.warn(`Daraja sandbox OAuth failed: ${code}`);
      return {
        accepted: false,
        attemptStatus: 'FAILED',
        failureCode: 'PROVIDER_AUTH_FAILED',
        failureDescription: 'Unable to authenticate with M-Pesa Daraja sandbox.',
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);

    try {
      const response = await fetch(`${this.sandboxBaseUrl}/mpesa/stkpush/v1/processrequest`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          BusinessShortCode: shortcode,
          Password: password,
          Timestamp: timestamp,
          TransactionType: 'CustomerPayBillOnline',
          Amount: kesAmount,
          PartyA: msisdn,
          PartyB: shortcode,
          PhoneNumber: msisdn,
          CallBackURL: callbackUrl,
          AccountReference: input.referenceCode.slice(0, 12),
          TransactionDesc: `ReVendo ${input.orderNumber}`.slice(0, 13),
        }),
        signal: controller.signal,
      });

      const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;

      if (!response.ok || payload.ResponseCode !== '0') {
        const errorCode =
          typeof payload.errorCode === 'string'
            ? payload.errorCode
            : typeof payload.ResponseCode === 'string'
              ? payload.ResponseCode
              : `HTTP_${response.status}`;
        const errorDesc =
          typeof payload.errorMessage === 'string'
            ? payload.errorMessage
            : typeof payload.ResponseDescription === 'string'
              ? payload.ResponseDescription
              : 'M-Pesa STK Push request rejected by Daraja sandbox.';

        return {
          accepted: false,
          attemptStatus: 'FAILED',
          failureCode: errorCode.slice(0, 60),
          failureDescription: errorDesc.slice(0, 255),
          sanitizedMeta: redactSensitive({
            responseCode: payload.ResponseCode ?? null,
            errorCode,
          }),
        };
      }

      // IMPORTANT: ResponseCode === '0' only means STK prompt was accepted by Daraja.
      // It is NEVER proof of payment. Status remains AWAITING_PROVIDER.
      return {
        accepted: true,
        attemptStatus: 'AWAITING_PROVIDER',
        providerRequestId:
          typeof payload.CheckoutRequestID === 'string' ? payload.CheckoutRequestID : undefined,
        providerMerchantRequestId:
          typeof payload.MerchantRequestID === 'string' ? payload.MerchantRequestID : undefined,
        sanitizedMeta: {
          responseCode: payload.ResponseCode,
          responseDescription: payload.ResponseDescription ?? null,
          customerMessage: payload.CustomerMessage ?? null,
        },
      };
    } catch (err) {
      // Timeout or network ambiguity after potential provider receipt -> UNKNOWN, never blind retry.
      this.logger.warn(
        `Daraja STK Push ambiguous/timeout for ${input.merchantReference}: ${
          err instanceof Error ? err.name : 'UnknownError'
        }`,
      );
      return {
        accepted: false,
        attemptStatus: 'UNKNOWN',
        failureCode: 'PROVIDER_TIMEOUT_OR_NETWORK',
        failureDescription:
          'STK Push request timed out or encountered a network error; status must be queried before retrying.',
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async queryTransaction(input: ProviderQueryInput): Promise<ProviderQueryResult> {
    if (input.environment !== 'SANDBOX' || !this.hasCredentials()) {
      return { reachable: false, outcome: 'UNKNOWN' };
    }

    try {
      const accessToken = await this.getAccessToken();
      const { shortcode, passkey } = this.getSandboxCredentials();
      const timestamp = this.formatDarajaTimestamp();
      const password = this.buildPassword(shortcode!, passkey!, timestamp);

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12_000);
      try {
        const response = await fetch(`${this.sandboxBaseUrl}/mpesa/stkpushquery/v1/query`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            BusinessShortCode: shortcode,
            Password: password,
            Timestamp: timestamp,
            CheckoutRequestID: input.providerRequestId,
          }),
          signal: controller.signal,
        });

        const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
        if (!response.ok) {
          return {
            reachable: false,
            outcome: 'UNKNOWN',
            resultCode: `HTTP_${response.status}`,
          };
        }

        const resultCode =
          payload.ResultCode !== undefined ? String(payload.ResultCode) : undefined;
        const resultDesc =
          typeof payload.ResultDesc === 'string' ? payload.ResultDesc : undefined;

        if (resultCode === '0') {
          return {
            reachable: true,
            outcome: 'SUCCEEDED',
            resultCode,
            resultDesc,
          };
        }
        if (resultCode && resultCode !== '0') {
          return {
            reachable: true,
            outcome: 'FAILED',
            resultCode,
            resultDesc,
          };
        }
        return {
          reachable: true,
          outcome: 'PENDING',
          resultCode,
          resultDesc,
        };
      } finally {
        clearTimeout(timer);
      }
    } catch {
      return { reachable: false, outcome: 'UNKNOWN' };
    }
  }

  async verifyPayment(input: ProviderVerifyInput): Promise<ProviderVerificationResult> {
    if (input.environment !== 'SANDBOX') {
      return {
        verified: false,
        outcome: 'REJECTED',
        reason: 'Daraja sandbox verification rejected outside SANDBOX environment.',
        corroboratedByQuery: false,
      };
    }

    if (input.eventOutcome === 'FAILED') {
      return {
        verified: true,
        outcome: 'FAILED',
        reason: 'Daraja callback reported failed/cancelled STK attempt.',
        corroboratedByQuery: false,
      };
    }

    if (input.eventOutcome === 'REVERSED') {
      return {
        verified: true,
        outcome: 'REVERSED',
        reason: 'Daraja reversal event recorded.',
        providerTransactionRef: input.providerTransactionRef ?? undefined,
        corroboratedByQuery: false,
      };
    }

    if (!input.providerTransactionRef) {
      return {
        verified: false,
        outcome: 'REJECTED',
        reason: 'Missing MpesaReceiptNumber on successful STK callback.',
        corroboratedByQuery: false,
      };
    }

    if (
      input.eventAmountMinor === null ||
      input.eventAmountMinor === undefined ||
      input.eventAmountMinor !== input.expectedAmountMinor
    ) {
      return {
        verified: false,
        outcome: 'REJECTED',
        reason: 'Callback amount does not match expected PaymentAttempt amount.',
        corroboratedByQuery: false,
      };
    }

    if (input.eventCurrency && input.eventCurrency !== input.expectedCurrency) {
      return {
        verified: false,
        outcome: 'REJECTED',
        reason: 'Callback currency does not match expected currency.',
        corroboratedByQuery: false,
      };
    }

    // Corroborate via Daraja STK Push Query when credentials + providerRequestId are available.
    let corroboratedByQuery = false;
    if (input.corroborateWithProvider && input.providerRequestId && this.hasCredentials()) {
      const query = await this.queryTransaction({
        environment: input.environment,
        merchantReference: input.merchantReference,
        providerRequestId: input.providerRequestId,
      });
      if (query.reachable) {
        if (query.outcome === 'FAILED') {
          return {
            verified: false,
            outcome: 'REJECTED',
            reason: `STK Query contradicted callback (${query.resultCode ?? 'FAILED'}).`,
            corroboratedByQuery: true,
          };
        }
        if (query.outcome === 'SUCCEEDED') {
          corroboratedByQuery = true;
        }
      }
    }

    return {
      verified: true,
      outcome: 'SUCCEEDED',
      reason: corroboratedByQuery
        ? 'Daraja callback verified and corroborated by STK Query.'
        : 'Daraja callback verified against correlated CheckoutRequestID, receipt, and amount.',
      providerTransactionRef: input.providerTransactionRef,
      verifiedAmountMinor: input.eventAmountMinor,
      verifiedCurrency: input.expectedCurrency,
      corroboratedByQuery,
    };
  }

  async processProviderEvent(input: ProviderEventParseInput): Promise<NormalizedProviderEvent> {
    const parsed = MpesaStkCallbackBodySchema.parse(input.rawBody);
    const cb = parsed.Body.stkCallback;

    const items = cb.CallbackMetadata?.Item ?? [];
    const getItem = (name: string) => items.find((i) => i.Name === name)?.Value;

    const rawAmount = getItem('Amount');
    const amountMinor =
      typeof rawAmount === 'number' && Number.isFinite(rawAmount) && rawAmount >= 0
        ? BigInt(Math.round(rawAmount * 100))
        : typeof rawAmount === 'string' && /^\d+(\.\d{1,2})?$/.test(rawAmount)
          ? BigInt(Math.round(Number(rawAmount) * 100))
          : undefined;

    const receiptRaw = getItem('MpesaReceiptNumber');
    const providerTransactionRef =
      typeof receiptRaw === 'string' && receiptRaw.trim().length > 0
        ? receiptRaw.trim()
        : undefined;

    const phoneRaw = getItem('PhoneNumber');
    let maskedPayerRef: string | undefined;
    if (phoneRaw !== undefined) {
      const normalized = normalizeKenyaPhone(String(phoneRaw));
      maskedPayerRef = normalized ? this.maskKenyanPhone(normalized) : '***';
    }

    const txDateRaw = getItem('TransactionDate');
    let providerTimestamp: Date | undefined;
    if (txDateRaw !== undefined && /^\d{14}$/.test(String(txDateRaw))) {
      const s = String(txDateRaw);
      // Daraja TransactionDate is EAT (UTC+3)
      const iso = `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T${s.slice(8, 10)}:${s.slice(10, 12)}:${s.slice(12, 14)}+03:00`;
      const d = new Date(iso);
      if (!Number.isNaN(d.getTime())) providerTimestamp = d;
    }

    const outcome = cb.ResultCode === 0 ? 'SUCCEEDED' : 'FAILED';
    const providerEventId =
      providerTransactionRef ??
      `daraja_${cb.CheckoutRequestID}_${cb.ResultCode}`;

    return {
      provider: 'MPESA_DARAJA',
      providerEventId,
      eventType: outcome === 'SUCCEEDED' ? 'MPESA_STK_CALLBACK_SUCCESS' : 'MPESA_STK_CALLBACK_FAILURE',
      outcome,
      providerRequestId: cb.CheckoutRequestID,
      providerMerchantRequestId: cb.MerchantRequestID,
      providerTransactionRef,
      amountMinor,
      currency: 'KES',
      maskedPayerRef,
      providerTimestamp,
      failureCode: cb.ResultCode === 0 ? undefined : String(cb.ResultCode),
      failureDescription: cb.ResultCode === 0 ? undefined : cb.ResultDesc.slice(0, 255),
      sanitizedPayload: redactSensitive({
        MerchantRequestID: cb.MerchantRequestID,
        CheckoutRequestID: cb.CheckoutRequestID,
        ResultCode: cb.ResultCode,
        ResultDesc: cb.ResultDesc,
        MpesaReceiptNumber: providerTransactionRef ?? null,
        AmountMinor: amountMinor?.toString() ?? null,
        MaskedPhone: maskedPayerRef ?? null,
        TransactionDate: txDateRaw ?? null,
      }),
    };
  }

  async reconcileTransaction(input: ProviderReconcileInput): Promise<ProviderReconcileResult> {
    if (!input.providerRequestId) {
      return {
        status: 'UNREACHABLE',
        summary: 'Cannot query Daraja without CheckoutRequestID.',
      };
    }

    const query = await this.queryTransaction({
      environment: input.environment,
      merchantReference: input.merchantReference,
      providerRequestId: input.providerRequestId,
    });

    if (!query.reachable) {
      return {
        status: 'UNREACHABLE',
        summary: 'Daraja STK Query endpoint unreachable or sandbox credentials not configured.',
      };
    }

    if (query.outcome === 'SUCCEEDED') {
      return {
        status: 'MATCHED_SUCCEEDED',
        summary: `Daraja STK Query confirmed success (${query.resultCode ?? '0'}).`,
        providerTransactionRef: query.providerTransactionRef,
      };
    }

    if (query.outcome === 'FAILED') {
      return {
        status: 'MATCHED_FAILED',
        summary: `Daraja STK Query reported failure (${query.resultCode ?? 'unknown'}): ${query.resultDesc ?? ''}`.trim(),
      };
    }

    return {
      status: 'PENDING',
      summary: 'Daraja STK Query indicates transaction is still pending.',
    };
  }
}

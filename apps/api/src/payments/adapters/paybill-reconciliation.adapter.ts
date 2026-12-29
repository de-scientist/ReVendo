import { Injectable } from '@nestjs/common';
import { redactSensitive } from '../../common/logging/redact.util';
import type {
  NormalizedProviderEvent,
  PaybillIntakeInput,
  PaybillReconciliationAdapter,
} from './payment-provider.interface';

/**
 * M-Pesa Paybill (C2B) Reconciliation Adapter.
 * Phase 6.5 scope: structured intake & reconciliation matching against PaymentIntent.referenceCode.
 * No live production Paybill shortcode is activated.
 */
@Injectable()
export class MpesaPaybillReconciliationAdapter implements PaybillReconciliationAdapter {
  readonly provider = 'MPESA_DARAJA' as const;

  normalizePaybillNotification(input: PaybillIntakeInput): NormalizedProviderEvent {
    return {
      provider: 'MPESA_DARAJA',
      providerEventId: `paybill_${input.providerTransactionRef}`,
      eventType: 'MPESA_PAYBILL_C2B_NOTIFICATION',
      outcome: 'SUCCEEDED',
      providerTransactionRef: input.providerTransactionRef,
      accountReference: input.accountReference.trim().toUpperCase(),
      amountMinor: input.amountMinor,
      currency: input.currency,
      maskedPayerRef: input.maskedPayerRef,
      providerTimestamp: input.transactionTimestamp,
      sanitizedPayload: redactSensitive({
        rail: 'MPESA_PAYBILL',
        providerTransactionRef: input.providerTransactionRef,
        accountReference: input.accountReference.trim().toUpperCase(),
        amountMinor: input.amountMinor.toString(),
        currency: input.currency,
        receivingShortcode: input.receivingShortcode,
        maskedPayerRef: input.maskedPayerRef ?? null,
        transactionTimestamp: input.transactionTimestamp.toISOString(),
      }),
    };
  }
}

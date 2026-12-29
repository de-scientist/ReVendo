import crypto from 'node:crypto';
import { Injectable } from '@nestjs/common';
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
 * Deterministic non-financial simulation provider for local dev and automated tests.
 * Never active in production. Always routes outcomes through PaymentEvent + verification.
 */
@Injectable()
export class SimulationPaymentProvider implements PaymentProviderAdapter {
  readonly provider = 'SIMULATION' as const;
  readonly supportedMethods = ['SIMULATION'] as const;

  async initiatePayment(input: ProviderInitiateInput): Promise<ProviderInitiateResult> {
    if (input.environment !== 'SIMULATION') {
      return {
        accepted: false,
        attemptStatus: 'FAILED',
        failureCode: 'ENVIRONMENT_MISMATCH',
        failureDescription: 'Simulation provider can only run in SIMULATION environment.',
      };
    }

    const digestSuffix = crypto
      .createHash('sha256')
      .update(`${input.merchantReference}:${input.amountMinor.toString()}`)
      .digest('hex')
      .slice(0, 10)
      .toUpperCase();

    const providerRequestId = `SIM_REQ_${digestSuffix}`;
    const outcome = input.simulateOutcome ?? 'SUCCEED';

    if (outcome === 'PENDING') {
      return {
        accepted: true,
        attemptStatus: 'AWAITING_PROVIDER',
        providerRequestId,
        sanitizedMeta: {
          simulated: true,
          outcome: 'PENDING',
          note: 'Awaiting simulated callback confirmation.',
        },
      };
    }

    const providerTransactionRef =
      outcome === 'SUCCEED' ? `SIM_TXN_${digestSuffix}` : undefined;

    const immediateEvent: NormalizedProviderEvent = {
      provider: 'SIMULATION',
      providerEventId: `sim_evt_${input.merchantReference}_${outcome.toLowerCase()}`,
      eventType:
        outcome === 'SUCCEED' ? 'SIMULATION_PAYMENT_SUCCEEDED' : 'SIMULATION_PAYMENT_FAILED',
      outcome: outcome === 'SUCCEED' ? 'SUCCEEDED' : 'FAILED',
      providerRequestId,
      providerTransactionRef,
      merchantReference: input.merchantReference,
      amountMinor: input.amountMinor,
      currency: input.currency,
      providerTimestamp: new Date(),
      failureCode: outcome === 'FAIL' ? 'SIMULATED_DECLINE' : undefined,
      failureDescription:
        outcome === 'FAIL' ? 'Simulated payment declined for testing.' : undefined,
      sanitizedPayload: {
        simulated: true,
        merchantReference: input.merchantReference,
        providerRequestId,
        providerTransactionRef: providerTransactionRef ?? null,
        outcome,
        amountMinor: input.amountMinor.toString(),
        currency: input.currency,
      },
    };

    return {
      accepted: true,
      attemptStatus: 'INITIATED',
      providerRequestId,
      providerTransactionRef,
      sanitizedMeta: {
        simulated: true,
        outcome,
      },
      immediateEvent,
    };
  }

  async verifyPayment(input: ProviderVerifyInput): Promise<ProviderVerificationResult> {
    if (input.environment !== 'SIMULATION') {
      return {
        verified: false,
        outcome: 'REJECTED',
        reason: 'Simulation verification rejected outside SIMULATION environment.',
        corroboratedByQuery: false,
      };
    }

    if (input.eventOutcome === 'FAILED') {
      return {
        verified: true,
        outcome: 'FAILED',
        reason: 'Simulated payment failure verified.',
        corroboratedByQuery: false,
      };
    }

    if (input.eventOutcome === 'REVERSED') {
      return {
        verified: true,
        outcome: 'REVERSED',
        reason: 'Simulated payment reversal verified.',
        providerTransactionRef: input.providerTransactionRef ?? undefined,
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
        reason: 'Simulated event amount does not match PaymentAttempt expected amount.',
        corroboratedByQuery: false,
      };
    }

    if (input.eventCurrency && input.eventCurrency !== input.expectedCurrency) {
      return {
        verified: false,
        outcome: 'REJECTED',
        reason: 'Simulated event currency mismatch.',
        corroboratedByQuery: false,
      };
    }

    return {
      verified: true,
      outcome: 'SUCCEEDED',
      reason: 'Simulated payment evidence verified.',
      providerTransactionRef: input.providerTransactionRef ?? undefined,
      verifiedAmountMinor: input.eventAmountMinor,
      verifiedCurrency: input.expectedCurrency,
      corroboratedByQuery: true,
    };
  }

  async queryTransaction(input: ProviderQueryInput): Promise<ProviderQueryResult> {
    if (input.environment !== 'SIMULATION') {
      return { reachable: false, outcome: 'UNKNOWN' };
    }
    return {
      reachable: true,
      outcome: 'PENDING',
      resultCode: 'SIM_PENDING',
      resultDesc: 'Simulated transaction query pending.',
    };
  }

  async processProviderEvent(input: ProviderEventParseInput): Promise<NormalizedProviderEvent> {
    const body = (input.rawBody ?? {}) as Record<string, unknown>;
    const outcome =
      body.outcome === 'SUCCEEDED' || body.outcome === 'FAILED' || body.outcome === 'REVERSED'
        ? body.outcome
        : 'UNKNOWN';

    return {
      provider: 'SIMULATION',
      providerEventId:
        typeof body.providerEventId === 'string'
          ? body.providerEventId
          : `sim_evt_${crypto.randomUUID()}`,
      eventType:
        typeof body.eventType === 'string' ? body.eventType : `SIMULATION_${outcome}`,
      outcome,
      providerRequestId:
        typeof body.providerRequestId === 'string' ? body.providerRequestId : undefined,
      providerTransactionRef:
        typeof body.providerTransactionRef === 'string'
          ? body.providerTransactionRef
          : undefined,
      merchantReference:
        typeof body.merchantReference === 'string' ? body.merchantReference : undefined,
      amountMinor:
        typeof body.amountMinor === 'string' || typeof body.amountMinor === 'number'
          ? BigInt(body.amountMinor)
          : undefined,
      currency: typeof body.currency === 'string' ? body.currency : 'KES',
      providerTimestamp: new Date(),
      sanitizedPayload: {
        simulated: true,
        outcome,
        merchantReference: body.merchantReference ?? null,
        providerRequestId: body.providerRequestId ?? null,
        providerTransactionRef: body.providerTransactionRef ?? null,
      },
    };
  }

  async reconcileTransaction(input: ProviderReconcileInput): Promise<ProviderReconcileResult> {
    return {
      status: 'PENDING',
      summary: `Simulation reconciliation checked for ${input.merchantReference}.`,
    };
  }
}

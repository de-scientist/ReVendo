import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import type {
  CommercialReadinessStatus,
  PaymentEnvironment,
  PaymentMethodAvailability,
} from '@revendo/contracts';
import { APP_ENV } from '../config/app-config.module';
import type { AppEnv } from '../config/env';
import { MpesaDarajaSandboxProvider } from './adapters/mpesa-daraja-sandbox.provider';

@Injectable()
export class PaymentConfigService {
  constructor(
    @Inject(APP_ENV) private readonly env: AppEnv,
    private readonly darajaSandbox: MpesaDarajaSandboxProvider,
  ) {}

  getActiveEnvironment(): PaymentEnvironment {
    const raw = this.env.PAYMENT_ENVIRONMENT;
    if (raw === 'production') {
      if (
        this.env.NODE_ENV !== 'production' ||
        !this.env.PAYMENTS_LIVE_ENABLED ||
        !this.env.PAYMENT_PRODUCTION_AUTHORIZED
      ) {
        throw new ForbiddenException(
          'Production payments are disabled and not authorized in this environment.',
        );
      }
      return 'PRODUCTION';
    }
    if (raw === 'sandbox') {
      return 'SANDBOX';
    }
    return 'SIMULATION';
  }

  evaluateCommercialReadiness(checkoutGroup: {
    currency: string;
    merchandiseSubtotalMinor: bigint;
    deliveryTotalMinor: bigint | null;
    taxTotalMinor: bigint | null;
    paymentFeeMinor: bigint | null;
  }): CommercialReadinessStatus {
    const unresolvedDecisions: string[] = [];
    const notes: string[] = [];

    if (checkoutGroup.deliveryTotalMinor === null) {
      unresolvedDecisions.push('OD-01', 'OD-06');
      notes.push('Delivery fee and delivery commission remain unresolved (OD-01, OD-06).');
    }
    if (checkoutGroup.taxTotalMinor === null) {
      unresolvedDecisions.push('LEG-02', 'LEG-03');
      notes.push('VAT/eTIMS and withholding tax rules remain unresolved (LEG-02, LEG-03).');
    }
    if (checkoutGroup.paymentFeeMinor === null) {
      unresolvedDecisions.push('OD-02');
      notes.push('Payment processing fee absorption remains unresolved (OD-02); no fee is charged to buyer.');
    }
    unresolvedDecisions.push('OD-05');
    notes.push('Inventory reservation TTL uses provisional unapproved default (OD-05).');

    const merchandiseOnlyTestScenario =
      checkoutGroup.currency === 'KES' &&
      checkoutGroup.merchandiseSubtotalMinor > 0n;

    return {
      readyForSandboxTest: merchandiseOnlyTestScenario,
      readyForProduction: false,
      merchandiseOnlyTestScenario,
      unresolvedDecisions: [...new Set(unresolvedDecisions)],
      notes,
    };
  }

  getAvailableMethods(env: PaymentEnvironment): PaymentMethodAvailability[] {
    const simEnabled = env === 'SIMULATION' && this.env.PAYMENT_SIMULATION_ENABLED;
    const darajaConfigured = this.darajaSandbox.hasCredentials();

    return [
      {
        method: 'SIMULATION',
        label: 'Simulated Test Payment',
        enabled: simEnabled,
        environment: env,
        description:
          'Deterministic non-financial test payment for local verification and automated tests.',
        disabledReason: simEnabled
          ? null
          : 'Simulation payments are only enabled when PAYMENT_ENVIRONMENT=simulation.',
      },
      {
        method: 'MPESA_STK',
        label: 'M-Pesa STK Push (Sandbox)',
        enabled: env === 'SANDBOX' && darajaConfigured,
        environment: env,
        description:
          'Safaricom Daraja sandbox STK Push prompt. Requires sandbox credentials.',
        disabledReason:
          env !== 'SANDBOX'
            ? 'Switch PAYMENT_ENVIRONMENT=sandbox to enable Daraja sandbox STK Push.'
            : darajaConfigured
              ? null
              : 'Daraja sandbox credentials are not configured on the server.',
      },
      {
        method: 'MPESA_PAYBILL',
        label: 'M-Pesa Paybill (Reconciliation Intake)',
        enabled: env !== 'PRODUCTION',
        environment: env,
        description:
          'Generates a deterministic Paybill reference code for sandbox/manual C2B reconciliation.',
        disabledReason: env === 'PRODUCTION' ? 'Live Paybill is not authorized.' : null,
      },
      {
        method: 'BANK_TRANSFER',
        label: 'Bank Transfer (Manual Finance Verification)',
        enabled: env !== 'PRODUCTION',
        environment: env,
        description:
          'Submit your bank transfer reference for authorized JB Mercantile finance verification.',
        disabledReason:
          env === 'PRODUCTION' ? 'Live bank transfer verification is not authorized.' : null,
      },
    ];
  }
}

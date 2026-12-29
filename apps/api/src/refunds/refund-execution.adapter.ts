import crypto from 'node:crypto';
import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { PaymentEnvironment, RefundProvider } from '@prisma/client';
import { APP_ENV } from '../config/app-config.module';
import type { AppEnv } from '../config/env';

export type RefundSimulationMode =
  | 'SUCCEED'
  | 'FAIL'
  | 'DELAYED_PENDING'
  | 'UNKNOWN_STATUS';

export interface RefundExecutionInstruction {
  refundId: string;
  attemptId: string;
  merchantReference: string;
  amountMinor: bigint;
  currency: string;
  provider: RefundProvider;
  simulationMode?: RefundSimulationMode;
}

export interface RefundExecutionResult {
  outcome: 'SUCCEEDED' | 'FAILED' | 'PENDING_CONFIRMATION' | 'UNKNOWN';
  providerRequestId: string;
  providerTransactionRef: string | null;
  failureCode?: string;
  failureDescription?: string;
  sanitizedMeta: Record<string, unknown>;
}

@Injectable()
export class SimulationRefundAdapter {
  constructor(@Inject(APP_ENV) private readonly env: AppEnv) {}

  isLiveExecutionEnabled(): boolean {
    return false;
  }

  getActiveEnvironment(): PaymentEnvironment {
    return PaymentEnvironment.SIMULATION;
  }

  async executeRefundInstruction(
    instruction: RefundExecutionInstruction,
  ): Promise<RefundExecutionResult> {
    if (this.env.REFUNDS_LIVE_ENABLED) {
      throw new ForbiddenException('Live refund execution is disabled in Phase 6.7.');
    }

    if (instruction.provider !== RefundProvider.SIMULATION) {
      throw new ForbiddenException(
        `Provider ${instruction.provider} is disabled. Real-money refund execution is not enabled in Phase 6.7.`,
      );
    }

    const mode = instruction.simulationMode ?? 'SUCCEED';
    const providerRequestId = `SIM-REQ-${instruction.merchantReference}`;

    if (mode === 'FAIL') {
      return {
        outcome: 'FAILED',
        providerRequestId,
        providerTransactionRef: null,
        failureCode: 'SIMULATED_PROVIDER_DECLINE',
        failureDescription: 'Simulated provider rejected refund instruction.',
        sanitizedMeta: { simulated: true, mode },
      };
    }

    if (mode === 'DELAYED_PENDING') {
      return {
        outcome: 'PENDING_CONFIRMATION',
        providerRequestId,
        providerTransactionRef: null,
        sanitizedMeta: { simulated: true, mode, awaitingCallback: true },
      };
    }

    if (mode === 'UNKNOWN_STATUS') {
      return {
        outcome: 'UNKNOWN',
        providerRequestId,
        providerTransactionRef: null,
        failureCode: 'SIMULATED_UNKNOWN_OUTCOME',
        failureDescription: 'Provider returned ambiguous status; reconciliation required.',
        sanitizedMeta: { simulated: true, mode },
      };
    }

    const txRef = `SIM-RF-${crypto
      .createHash('sha256')
      .update(instruction.merchantReference)
      .digest('hex')
      .slice(0, 12)
      .toUpperCase()}`;

    return {
      outcome: 'SUCCEEDED',
      providerRequestId,
      providerTransactionRef: txRef,
      sanitizedMeta: {
        simulated: true,
        mode: 'SUCCEED',
        nonFinancial: true,
      },
    };
  }
}

import { ForbiddenException } from '@nestjs/common';
import {
  DisputeStatus,
  RefundProvider,
  RefundStatus,
  ReturnRequestStatus,
} from '@prisma/client';
import type { AppEnv } from '../config/env';
import { assertValidDisputeTransition } from '../disputes/disputes.state-machine';
import { SimulationRefundAdapter } from '../refunds/refund-execution.adapter';
import { assertValidRefundTransition } from '../refunds/refunds.state-machine';
import { assertValidReturnTransition } from './returns.state-machine';

describe('Phase 6.7 state machines and refund safety', () => {
  it('enforces valid and invalid ReturnRequest transitions', () => {
    expect(() =>
      assertValidReturnTransition(ReturnRequestStatus.SUBMITTED, ReturnRequestStatus.APPROVED),
    ).not.toThrow();
    expect(() =>
      assertValidReturnTransition(ReturnRequestStatus.SUBMITTED, ReturnRequestStatus.INSPECTED),
    ).toThrow();
    expect(() =>
      assertValidReturnTransition(ReturnRequestStatus.REJECTED, ReturnRequestStatus.APPROVED),
    ).toThrow();
  });

  it('enforces valid and invalid Refund transitions', () => {
    expect(() =>
      assertValidRefundTransition(RefundStatus.APPROVED, RefundStatus.AUTHORIZED),
    ).not.toThrow();
    expect(() =>
      assertValidRefundTransition(RefundStatus.REQUESTED, RefundStatus.SUCCEEDED),
    ).toThrow();
    expect(() =>
      assertValidRefundTransition(RefundStatus.SUCCEEDED, RefundStatus.FAILED),
    ).toThrow();
  });

  it('enforces valid and invalid Dispute transitions', () => {
    expect(() =>
      assertValidDisputeTransition(DisputeStatus.OPEN, DisputeStatus.ESCALATED),
    ).not.toThrow();
    expect(() =>
      assertValidDisputeTransition(DisputeStatus.RESOLVED, DisputeStatus.OPEN),
    ).toThrow();
  });

  it('blocks non-simulation refund providers and keeps live execution disabled', async () => {
    const adapter = new SimulationRefundAdapter({
      REFUNDS_LIVE_ENABLED: false,
    } as AppEnv);

    expect(adapter.isLiveExecutionEnabled()).toBe(false);

    await expect(
      adapter.executeRefundInstruction({
        refundId: 'rf_1',
        attemptId: 'att_1',
        merchantReference: 'SIM-1',
        amountMinor: 10000n,
        currency: 'KES',
        provider: RefundProvider.MPESA_DARAJA_DISABLED,
      }),
    ).rejects.toThrow(ForbiddenException);

    const simRes = await adapter.executeRefundInstruction({
      refundId: 'rf_1',
      attemptId: 'att_1',
      merchantReference: 'SIM-1',
      amountMinor: 10000n,
      currency: 'KES',
      provider: RefundProvider.SIMULATION,
      simulationMode: 'SUCCEED',
    });
    expect(simRes.outcome).toBe('SUCCEEDED');
    expect(simRes.sanitizedMeta.nonFinancial).toBe(true);
  });
});

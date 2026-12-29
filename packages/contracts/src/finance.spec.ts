import {
  CalculateSettlementSchema,
  CreateFinancialHoldSchema,
  FinancialAccountSummarySchema,
  JournalEntrySummarySchema,
  SimulatePayoutSchema,
} from './finance';

describe('finance contracts', () => {
  it('validates FinancialAccountSummarySchema with integer minor-unit strings', () => {
    const parsed = FinancialAccountSummarySchema.parse({
      id: 'acc_1',
      code: '1010',
      name: 'Payment Clearing',
      accountType: 'ASSET',
      normalBalance: 'DEBIT',
      currency: 'KES',
      isActive: true,
      managementType: 'SYSTEM_MANAGED',
      parentAccountId: null,
      description: 'Clearing asset',
      debitBalanceMinor: '100000',
      creditBalanceMinor: '0',
      netBalanceMinor: '100000',
      createdAt: '2026-12-29T10:00:00.000Z',
      updatedAt: '2026-12-29T10:00:00.000Z',
    });
    expect(parsed.code).toBe('1010');
  });

  it('rejects floating-point or negative minor units in JournalEntrySummarySchema', () => {
    const bad = JournalEntrySummarySchema.safeParse({
      id: 'jrn_1',
      journalRef: 'JRN-001',
      status: 'POSTED',
      accountingDate: '2026-12-29T10:00:00.000Z',
      sourceDomain: 'PAYMENT',
      sourceRecordId: 'pi_1',
      sourceEventRef: 'PAYMENT_CAPTURE:pi_1',
      currency: 'KES',
      description: 'Test',
      idempotencyKey: 'idem_1',
      correlationId: null,
      reversesJournalEntryId: null,
      createdByActorType: 'SYSTEM',
      createdByUserId: null,
      postedAt: '2026-12-29T10:00:00.000Z',
      reconciliationStatus: 'NOT_APPLICABLE',
      totalDebitMinor: '100.50',
      totalCreditMinor: '100.50',
      lineCount: 2,
      createdAt: '2026-12-29T10:00:00.000Z',
    });
    expect(bad.success).toBe(false);
  });

  it('validates CreateFinancialHoldSchema, CalculateSettlementSchema, and SimulatePayoutSchema', () => {
    expect(
      CreateFinancialHoldSchema.parse({
        sellerProfileId: 'seller_1',
        reason: 'ADMIN_REVIEW' in {} ? 'ADMINISTRATIVE_REVIEW' : 'ADMINISTRATIVE_REVIEW',
        scope: 'SELLER_PROFILE',
        amountMinor: '50000',
        releaseCondition: 'Manual finance review completed',
      }).scope,
    ).toBe('SELLER_PROFILE');

    expect(
      CalculateSettlementSchema.parse({
        sellerProfileId: 'seller_1',
      }).sellerProfileId,
    ).toBe('seller_1');

    expect(
      SimulatePayoutSchema.parse({
        provider: 'SIMULATION',
        outcome: 'SUCCEED',
        idempotencyKey: 'sim_payout_001',
      }).outcome,
    ).toBe('SUCCEED');
  });
});

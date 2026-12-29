import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import {
  FinancialSourceDomain,
  JournalEntryStatus,
  PayoutProvider,
  RefundCommissionTreatment,
  SettlementStatus,
} from '@prisma/client';
import { loadEnv } from '../config/env';
import { CommissionAccountingService } from './commission-accounting.service';
import { FinancialAuditService } from './financial-audit.service';
import { JournalEntryService } from './journal-entry.service';
import { SettlementService } from './settlement.service';

describe('Phase 6.8 Finance Unit Tests', () => {
  describe('Env fail-closed payout guard', () => {
    it('rejects PAYOUTS_LIVE_ENABLED=true in loadEnv', () => {
      expect(() =>
        loadEnv({
          NODE_ENV: 'test',
          DATABASE_URL: 'postgresql://revendo:revendo_local_only@localhost:5432/revendo',
          SESSION_SECRET: 'a-very-long-test-session-secret-at-least-32-chars',
          PAYOUTS_LIVE_ENABLED: 'true',
        }),
      ).toThrow(/PAYOUTS_LIVE_ENABLED/);
    });
  });

  describe('JournalEntryService validation invariants', () => {
    const mockAudit = { record: jest.fn() } as unknown as FinancialAuditService;
    const mockPrisma = {} as never;
    const service = new JournalEntryService(mockPrisma, mockAudit);
    const mockTx = {
      journalEntry: {
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      journalLine: { createMany: jest.fn() },
      $queryRaw: jest.fn(),
    } as never;

    it('rejects empty or single-line journal entries', async () => {
      await expect(
        service.postJournalEntry(mockTx, {
          sourceDomain: FinancialSourceDomain.PAYMENT,
          sourceRecordId: 'pi_1',
          sourceEventRef: 'EV_1',
          currency: 'KES',
          description: 'Empty',
          idempotencyKey: 'idem_empty',
          createdByActorType: 'SYSTEM',
          lines: [],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects unbalanced journal entries', async () => {
      await expect(
        service.postJournalEntry(mockTx, {
          sourceDomain: FinancialSourceDomain.PAYMENT,
          sourceRecordId: 'pi_1',
          sourceEventRef: 'EV_1',
          currency: 'KES',
          description: 'Unbalanced',
          idempotencyKey: 'idem_unbalanced',
          createdByActorType: 'SYSTEM',
          lines: [
            {
              accountId: 'acc_1',
              debitMinor: 10000n,
              creditMinor: 0n,
              currency: 'KES',
              description: 'Debit',
            },
            {
              accountId: 'acc_2',
              debitMinor: 0n,
              creditMinor: 9000n,
              currency: 'KES',
              description: 'Credit',
            },
          ],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects negative amounts and zero-value lines', async () => {
      await expect(
        service.postJournalEntry(mockTx, {
          sourceDomain: FinancialSourceDomain.PAYMENT,
          sourceRecordId: 'pi_1',
          sourceEventRef: 'EV_1',
          currency: 'KES',
          description: 'Negative',
          idempotencyKey: 'idem_neg',
          createdByActorType: 'SYSTEM',
          lines: [
            {
              accountId: 'acc_1',
              debitMinor: -100n,
              creditMinor: 0n,
              currency: 'KES',
              description: 'Neg',
            },
            {
              accountId: 'acc_2',
              debitMinor: 0n,
              creditMinor: -100n,
              currency: 'KES',
              description: 'Neg',
            },
          ],
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.postJournalEntry(mockTx, {
          sourceDomain: FinancialSourceDomain.PAYMENT,
          sourceRecordId: 'pi_1',
          sourceEventRef: 'EV_1',
          currency: 'KES',
          description: 'Zero',
          idempotencyKey: 'idem_zero',
          createdByActorType: 'SYSTEM',
          lines: [
            {
              accountId: 'acc_1',
              debitMinor: 0n,
              creditMinor: 0n,
              currency: 'KES',
              description: 'Zero',
            },
            {
              accountId: 'acc_2',
              debitMinor: 0n,
              creditMinor: 0n,
              currency: 'KES',
              description: 'Zero',
            },
          ],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects lines where both debit and credit are positive', async () => {
      await expect(
        service.postJournalEntry(mockTx, {
          sourceDomain: FinancialSourceDomain.PAYMENT,
          sourceRecordId: 'pi_1',
          sourceEventRef: 'EV_1',
          currency: 'KES',
          description: 'Both sides',
          idempotencyKey: 'idem_both',
          createdByActorType: 'SYSTEM',
          lines: [
            {
              accountId: 'acc_1',
              debitMinor: 500n,
              creditMinor: 500n,
              currency: 'KES',
              description: 'Both',
            },
            {
              accountId: 'acc_2',
              debitMinor: 0n,
              creditMinor: 0n,
              currency: 'KES',
              description: 'Zero',
            },
          ],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects currency mismatches', async () => {
      await expect(
        service.postJournalEntry(mockTx, {
          sourceDomain: FinancialSourceDomain.PAYMENT,
          sourceRecordId: 'pi_1',
          sourceEventRef: 'EV_1',
          currency: 'KES',
          description: 'Currency mismatch',
          idempotencyKey: 'idem_curr',
          createdByActorType: 'SYSTEM',
          lines: [
            {
              accountId: 'acc_1',
              debitMinor: 1000n,
              creditMinor: 0n,
              currency: 'USD',
              description: 'USD debit',
            },
            {
              accountId: 'acc_2',
              debitMinor: 0n,
              creditMinor: 1000n,
              currency: 'KES',
              description: 'KES credit',
            },
          ],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects idempotency key consumed by a different source event', async () => {
      const txWithIdem = {
        journalEntry: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'jrn_existing',
            journalRef: 'JRN-1',
            sourceDomain: FinancialSourceDomain.PAYMENT,
            sourceRecordId: 'pi_other',
            sourceEventRef: 'PAYMENT_CAPTURE:pi_other',
            lines: [],
          }),
        },
      } as never;

      await expect(
        service.postJournalEntry(txWithIdem, {
          sourceDomain: FinancialSourceDomain.PAYMENT,
          sourceRecordId: 'pi_1',
          sourceEventRef: 'PAYMENT_CAPTURE:pi_1',
          currency: 'KES',
          description: 'Collision',
          idempotencyKey: 'shared_key',
          createdByActorType: 'SYSTEM',
          lines: [
            {
              accountId: 'acc_1',
              debitMinor: 1000n,
              creditMinor: 0n,
              currency: 'KES',
              description: 'D',
            },
            {
              accountId: 'acc_2',
              debitMinor: 0n,
              creditMinor: 1000n,
              currency: 'KES',
              description: 'C',
            },
          ],
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('rejects cancelling a POSTED journal entry', async () => {
      const txPosted = {
        journalEntry: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'jrn_1',
            status: JournalEntryStatus.POSTED,
          }),
        },
      } as never;

      await expect(
        service.cancelDraftJournalEntry(txPosted, {
          journalEntryId: 'jrn_1',
          reason: 'Cannot cancel posted',
          actorRole: 'ADMIN',
        }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('CommissionAccountingService deterministic calculations', () => {
    const commissionService = new CommissionAccountingService();

    it('preserves commission when treatment is PENDING_POLICY_DECISION (OD-33)', () => {
      expect(
        commissionService.calculateRefundCommissionReversal({
          treatment: RefundCommissionTreatment.PENDING_POLICY_DECISION,
          refundMerchandiseMinor: 50000n,
          orderMerchandiseMinor: 100000n,
          orderCommissionMinor: 10000n,
        }),
      ).toBe(0n);
    });

    it('computes HALF_UP proportional commission reversal on partial refund', () => {
      expect(
        commissionService.calculateRefundCommissionReversal({
          treatment: RefundCommissionTreatment.COMMISSION_PROPORTIONAL_REVERSAL,
          refundMerchandiseMinor: 33333n,
          orderMerchandiseMinor: 100000n,
          orderCommissionMinor: 10000n,
        }),
      ).toBe(3333n);
    });

    it('computes full commission reversal on full refund', () => {
      expect(
        commissionService.calculateRefundCommissionReversal({
          treatment: RefundCommissionTreatment.COMMISSION_PROPORTIONAL_REVERSAL,
          refundMerchandiseMinor: 100000n,
          orderMerchandiseMinor: 100000n,
          orderCommissionMinor: 10000n,
        }),
      ).toBe(10000n);
    });
  });

  describe('SettlementService security & payout boundary', () => {
    const mockPrisma = {
      $transaction: jest.fn((fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          $queryRaw: jest.fn().mockResolvedValue([
            {
              id: 'stl_1',
              status: SettlementStatus.CALCULATED,
              createdByUserId: 'admin_1',
            },
          ]),
        }),
      ),
    } as never;

    const settlementService = new SettlementService(
      mockPrisma,
      {} as never,
      {} as never,
      {} as never,
      { record: jest.fn() } as never,
    );

    it('blocks non-simulation payout providers fail-closed', async () => {
      await expect(
        settlementService.simulatePayout('admin_2', 'stl_1', {
          provider: PayoutProvider.MPESA_B2C,
          outcome: 'SUCCEED',
          idempotencyKey: 'idem_mpesa_block',
        }),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        settlementService.simulatePayout('admin_2', 'stl_1', {
          provider: PayoutProvider.BANK_TRANSFER,
          outcome: 'SUCCEED',
          idempotencyKey: 'idem_bank_block',
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('enforces maker/checker separation on settlement approval', async () => {
      await expect(
        settlementService.approveSettlement('admin_1', 'stl_1', 'Self-approval attempt'),
      ).rejects.toThrow(ForbiddenException);
    });
  });
});

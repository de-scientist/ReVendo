import { Injectable, NotFoundException } from '@nestjs/common';
import {
  FinancialReconciliationStatus,
  FinancialReconciliationType,
  FinancialSourceDomain,
  JournalEntryStatus,
  PaymentIntentStatus,
  Prisma,
  RefundStatus,
} from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { generateFinanceRef } from './finance.constants';
import { FinancialAuditService } from './financial-audit.service';

@Injectable()
export class FinancialReconciliationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly financialAudit: FinancialAuditService,
  ) {}

  async listReconciliations(params: {
    page: number;
    pageSize: number;
    status?: FinancialReconciliationStatus;
    reconciliationType?: FinancialReconciliationType;
  }) {
    const where: Prisma.FinancialReconciliationRecordWhereInput = {
      ...(params.status ? { status: params.status } : {}),
      ...(params.reconciliationType
        ? { reconciliationType: params.reconciliationType }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.financialReconciliationRecord.findMany({
        where,
        orderBy: { detectedAt: 'desc' },
        skip: (params.page - 1) * params.pageSize,
        take: params.pageSize,
      }),
      this.prisma.financialReconciliationRecord.count({ where }),
    ]);

    return {
      data: rows.map((r) => this.toDto(r)),
      page: params.page,
      pageSize: params.pageSize,
      total,
    };
  }

  async getReconciliation(reconciliationId: string) {
    const record = await this.prisma.financialReconciliationRecord.findUnique({
      where: { id: reconciliationId },
    });
    if (!record) {
      throw new NotFoundException(
        `FinancialReconciliationRecord ${reconciliationId} not found`,
      );
    }
    return this.toDto(record);
  }

  /**
   * Resolves or escalates a reconciliation record while preserving original
   * expected/observed amounts and discrepancy metadata.
   */
  async resolveReconciliation(
    adminUserId: string,
    reconciliationId: string,
    input: {
      status: 'RESOLVED' | 'MANUAL_REVIEW_REQUIRED';
      resolutionNote: string;
    },
  ) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.financialReconciliationRecord.findUnique({
        where: { id: reconciliationId },
      });
      if (!existing) {
        throw new NotFoundException(
          `FinancialReconciliationRecord ${reconciliationId} not found`,
        );
      }

      const now = new Date();
      const updated = await tx.financialReconciliationRecord.update({
        where: { id: reconciliationId },
        data: {
          status: input.status as FinancialReconciliationStatus,
          resolvedByUserId: adminUserId,
          resolutionNote: input.resolutionNote.trim(),
          resolvedAt: input.status === 'RESOLVED' ? now : null,
        },
      });

      await this.financialAudit.record(tx, {
        actorId: adminUserId,
        actorRole: 'ADMIN',
        action: 'FINANCIAL_RECONCILIATION_UPDATED',
        entityType: 'FinancialReconciliationRecord',
        entityId: reconciliationId,
        beforeState: { status: existing.status },
        afterState: { status: updated.status },
        reason: input.resolutionNote.trim(),
      });

      return this.toDto(updated);
    });
  }

  /**
   * Verifies that all SUCCEEDED PaymentIntents and SUCCEEDED Refunds have
   * corresponding POSTED JournalEntries with matching amounts.
   */
  async detectLedgerDiscrepancies(adminUserId?: string) {
    const [paidIntents, succeededRefunds] = await Promise.all([
      this.prisma.paymentIntent.findMany({
        where: { status: PaymentIntentStatus.SUCCEEDED },
        select: { id: true, intentNumber: true, capturedAmountMinor: true, currency: true },
      }),
      this.prisma.refund.findMany({
        where: { status: RefundStatus.SUCCEEDED },
        select: { id: true, refundNumber: true, totalAmountMinor: true, currency: true },
      }),
    ]);

    const createdIds: string[] = [];

    for (const pi of paidIntents) {
      const entry = await this.prisma.journalEntry.findFirst({
        where: {
          sourceDomain: FinancialSourceDomain.PAYMENT,
          sourceRecordId: pi.id,
          status: JournalEntryStatus.POSTED,
        },
        include: { lines: { select: { debitMinor: true } } },
      });

      const postedDebit = entry
        ? entry.lines.reduce((acc, l) => acc + l.debitMinor, 0n)
        : 0n;

      if (!entry || postedDebit !== pi.capturedAmountMinor) {
        const existingOpen = await this.prisma.financialReconciliationRecord.findFirst({
          where: {
            reconciliationType: FinancialReconciliationType.PAYMENT_ALLOCATION_TO_LEDGER,
            sourceRecordId: pi.id,
            status: {
              in: [
                FinancialReconciliationStatus.PENDING,
                FinancialReconciliationStatus.MISMATCH,
                FinancialReconciliationStatus.MANUAL_REVIEW_REQUIRED,
              ],
            },
          },
        });
        if (!existingOpen) {
          const rec = await this.prisma.financialReconciliationRecord.create({
            data: {
              reconciliationRef: generateFinanceRef('REC'),
              reconciliationType: FinancialReconciliationType.PAYMENT_ALLOCATION_TO_LEDGER,
              sourceDomain: FinancialSourceDomain.PAYMENT,
              sourceRecordId: pi.id,
              expectedAmountMinor: pi.capturedAmountMinor,
              observedAmountMinor: postedDebit,
              currency: pi.currency,
              status: FinancialReconciliationStatus.MISMATCH,
              discrepancyCode: entry ? 'LEDGER_AMOUNT_MISMATCH' : 'MISSING_LEDGER_POSTING',
              discrepancySummary: `PaymentIntent ${pi.intentNumber} expected ${pi.capturedAmountMinor}, ledger has ${postedDebit}.`,
            },
          });
          createdIds.push(rec.id);
        }
      }
    }

    for (const rf of succeededRefunds) {
      const entry = await this.prisma.journalEntry.findFirst({
        where: {
          sourceDomain: FinancialSourceDomain.REFUND,
          sourceRecordId: rf.id,
          status: JournalEntryStatus.POSTED,
        },
        include: { lines: { select: { creditMinor: true } } },
      });

      const postedCredit = entry
        ? entry.lines.reduce((acc, l) => acc + l.creditMinor, 0n)
        : 0n;

      if (!entry || postedCredit !== rf.totalAmountMinor) {
        const existingOpen = await this.prisma.financialReconciliationRecord.findFirst({
          where: {
            reconciliationType: FinancialReconciliationType.REFUND_TO_LEDGER,
            sourceRecordId: rf.id,
            status: {
              in: [
                FinancialReconciliationStatus.PENDING,
                FinancialReconciliationStatus.MISMATCH,
                FinancialReconciliationStatus.MANUAL_REVIEW_REQUIRED,
              ],
            },
          },
        });
        if (!existingOpen) {
          const rec = await this.prisma.financialReconciliationRecord.create({
            data: {
              reconciliationRef: generateFinanceRef('REC'),
              reconciliationType: FinancialReconciliationType.REFUND_TO_LEDGER,
              sourceDomain: FinancialSourceDomain.REFUND,
              sourceRecordId: rf.id,
              expectedAmountMinor: rf.totalAmountMinor,
              observedAmountMinor: postedCredit,
              currency: rf.currency,
              status: FinancialReconciliationStatus.MISMATCH,
              discrepancyCode: entry ? 'LEDGER_AMOUNT_MISMATCH' : 'MISSING_LEDGER_POSTING',
              discrepancySummary: `Refund ${rf.refundNumber} expected ${rf.totalAmountMinor}, ledger has ${postedCredit}.`,
            },
          });
          createdIds.push(rec.id);
        }
      }
    }

    if (adminUserId) {
      await this.financialAudit.record(this.prisma, {
        actorId: adminUserId,
        actorRole: 'ADMIN',
        action: 'FINANCIAL_RECONCILIATION_SCAN_EXECUTED',
        entityType: 'FinancialReconciliationRecord',
        entityId: 'SCAN',
        afterState: { discrepanciesDetected: createdIds.length },
      });
    }

    return { discrepanciesDetected: createdIds.length, recordIds: createdIds };
  }

  private toDto(r: {
    id: string;
    reconciliationRef: string;
    reconciliationType: FinancialReconciliationType;
    sourceDomain: FinancialSourceDomain;
    sourceRecordId: string;
    expectedAmountMinor: bigint | null;
    observedAmountMinor: bigint | null;
    currency: string;
    status: FinancialReconciliationStatus;
    discrepancyCode: string | null;
    discrepancySummary: string;
    evidenceRef: string | null;
    detectedAt: Date;
    resolvedByUserId: string | null;
    resolutionNote: string | null;
    resolvedAt: Date | null;
    createdAt: Date;
  }) {
    return {
      id: r.id,
      reconciliationRef: r.reconciliationRef,
      reconciliationType: r.reconciliationType,
      sourceDomain: r.sourceDomain,
      sourceRecordId: r.sourceRecordId,
      expectedAmountMinor: r.expectedAmountMinor?.toString() ?? null,
      observedAmountMinor: r.observedAmountMinor?.toString() ?? null,
      currency: r.currency,
      status: r.status,
      discrepancyCode: r.discrepancyCode,
      discrepancySummary: r.discrepancySummary,
      evidenceRef: r.evidenceRef,
      detectedAt: r.detectedAt.toISOString(),
      resolvedByUserId: r.resolvedByUserId,
      resolutionNote: r.resolutionNote,
      resolvedAt: r.resolvedAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
    };
  }
}

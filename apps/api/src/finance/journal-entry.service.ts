import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  FinancialSourceDomain,
  JournalEntryStatus,
  JournalReconciliationStatus,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { FinanceDbClient, generateFinanceRef } from './finance.constants';
import { FinancialAuditService } from './financial-audit.service';

export interface PostJournalLineInput {
  accountId: string;
  debitMinor: bigint;
  creditMinor: bigint;
  currency: string;
  description: string;
  sellerProfileId?: string | null;
  checkoutGroupId?: string | null;
  vendorOrderId?: string | null;
  paymentAllocationId?: string | null;
  refundId?: string | null;
  settlementId?: string | null;
}

export interface PostJournalEntryInput {
  accountingDate?: Date;
  sourceDomain: FinancialSourceDomain;
  sourceRecordId: string;
  sourceEventRef: string;
  currency: string;
  description: string;
  idempotencyKey: string;
  correlationId?: string | null;
  reversesJournalEntryId?: string | null;
  createdByActorType: string;
  createdByUserId?: string | null;
  reconciliationStatus?: JournalReconciliationStatus;
  metadata?: Record<string, unknown> | null;
  lines: PostJournalLineInput[];
}

export interface PostJournalEntryResult {
  journalEntryId: string;
  journalRef: string;
  duplicate: boolean;
  totalDebitMinor: bigint;
  totalCreditMinor: bigint;
}

@Injectable()
export class JournalEntryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly financialAudit: FinancialAuditService,
  ) {}

  /**
   * Validates and atomically posts a balanced double-entry JournalEntry inside `tx`.
   * Never posts an unbalanced, empty, negative, or multi-currency entry.
   */
  async postJournalEntry(
    tx: Prisma.TransactionClient,
    input: PostJournalEntryInput,
  ): Promise<PostJournalEntryResult> {
    if (!input.lines || input.lines.length < 2) {
      throw new BadRequestException(
        'A journal entry must contain at least 2 lines (debit and credit).',
      );
    }

    let totalDebit = 0n;
    let totalCredit = 0n;

    for (let i = 0; i < input.lines.length; i++) {
      const line = input.lines[i]!;
      if (line.currency !== input.currency) {
        throw new BadRequestException(
          `Journal line ${i + 1} currency (${line.currency}) does not match entry currency (${input.currency}).`,
        );
      }
      if (line.debitMinor < 0n || line.creditMinor < 0n) {
        throw new BadRequestException(
          `Journal line ${i + 1} contains negative minor units.`,
        );
      }
      const isDebitOnly = line.debitMinor > 0n && line.creditMinor === 0n;
      const isCreditOnly = line.creditMinor > 0n && line.debitMinor === 0n;
      if (!isDebitOnly && !isCreditOnly) {
        throw new BadRequestException(
          `Journal line ${i + 1} must have exactly one positive monetary side (debit > 0 XOR credit > 0).`,
        );
      }
      totalDebit += line.debitMinor;
      totalCredit += line.creditMinor;
    }

    if (totalDebit <= 0n || totalDebit !== totalCredit) {
      throw new BadRequestException(
        `Unbalanced journal entry: debits (${totalDebit}) != credits (${totalCredit}).`,
      );
    }

    // Check idempotency key
    const existingByIdem = await tx.journalEntry.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
      include: { lines: true },
    });

    if (existingByIdem) {
      if (
        existingByIdem.sourceDomain === input.sourceDomain &&
        existingByIdem.sourceRecordId === input.sourceRecordId &&
        existingByIdem.sourceEventRef === input.sourceEventRef
      ) {
        const existingDebit = existingByIdem.lines.reduce(
          (acc, l) => acc + l.debitMinor,
          0n,
        );
        const existingCredit = existingByIdem.lines.reduce(
          (acc, l) => acc + l.creditMinor,
          0n,
        );
        return {
          journalEntryId: existingByIdem.id,
          journalRef: existingByIdem.journalRef,
          duplicate: true,
          totalDebitMinor: existingDebit,
          totalCreditMinor: existingCredit,
        };
      }
      throw new ConflictException(
        `Idempotency key "${input.idempotencyKey}" has already been consumed by another journal entry.`,
      );
    }

    // Lock referenced FinancialAccounts in deterministic ascending ID order
    const uniqueAccountIds = [...new Set(input.lines.map((l) => l.accountId))].sort();
    const accounts = await tx.$queryRaw<
      Array<{
        id: string;
        code: string;
        currency: string;
        isActive: boolean;
      }>
    >`
      SELECT "id", "code", "currency", "isActive"
      FROM "FinancialAccount"
      WHERE "id" = ANY(${uniqueAccountIds})
      ORDER BY "id" ASC
      FOR UPDATE
    `;

    const accountMap = new Map(accounts.map((a) => [a.id, a]));
    for (const accId of uniqueAccountIds) {
      const acc = accountMap.get(accId);
      if (!acc) {
        throw new BadRequestException(`Invalid FinancialAccount: ${accId}`);
      }
      if (!acc.isActive) {
        throw new BadRequestException(
          `Cannot post to inactive FinancialAccount ${acc.code} (${acc.id}).`,
        );
      }
      if (acc.currency !== input.currency) {
        throw new BadRequestException(
          `Account ${acc.code} currency (${acc.currency}) does not match journal currency (${input.currency}).`,
        );
      }
    }

    const now = new Date();
    const journalRef = generateFinanceRef('JRN');

    // Create in DRAFT, insert lines, then transition to POSTED (enforced by DB trigger too)
    const draft = await tx.journalEntry.create({
      data: {
        journalRef,
        status: JournalEntryStatus.DRAFT,
        accountingDate: input.accountingDate ?? now,
        sourceDomain: input.sourceDomain,
        sourceRecordId: input.sourceRecordId,
        sourceEventRef: input.sourceEventRef,
        currency: input.currency,
        description: input.description.slice(0, 500),
        idempotencyKey: input.idempotencyKey,
        correlationId: input.correlationId ?? null,
        reversesJournalEntryId: input.reversesJournalEntryId ?? null,
        createdByActorType: input.createdByActorType,
        createdByUserId: input.createdByUserId ?? null,
        reconciliationStatus:
          input.reconciliationStatus ?? JournalReconciliationStatus.NOT_APPLICABLE,
        metadata: input.metadata
          ? (input.metadata as Prisma.InputJsonValue)
          : Prisma.JsonNull,
      },
    });

    await tx.journalLine.createMany({
      data: input.lines.map((l, idx) => ({
        journalEntryId: draft.id,
        lineNumber: idx + 1,
        accountId: l.accountId,
        debitMinor: l.debitMinor,
        creditMinor: l.creditMinor,
        currency: l.currency,
        description: l.description.slice(0, 300),
        sellerProfileId: l.sellerProfileId ?? null,
        checkoutGroupId: l.checkoutGroupId ?? null,
        vendorOrderId: l.vendorOrderId ?? null,
        paymentAllocationId: l.paymentAllocationId ?? null,
        refundId: l.refundId ?? null,
        settlementId: l.settlementId ?? null,
      })),
    });

    await tx.journalEntry.update({
      where: { id: draft.id },
      data: {
        status: JournalEntryStatus.POSTED,
        postedAt: now,
      },
    });

    await this.financialAudit.record(tx, {
      actorId: input.createdByUserId ?? null,
      actorRole: input.createdByActorType,
      action: 'JOURNAL_ENTRY_POSTED',
      entityType: 'JournalEntry',
      entityId: draft.id,
      afterState: {
        journalRef,
        sourceDomain: input.sourceDomain,
        sourceRecordId: input.sourceRecordId,
        sourceEventRef: input.sourceEventRef,
        totalDebitMinor: totalDebit.toString(),
        totalCreditMinor: totalCredit.toString(),
        currency: input.currency,
      },
      correlationId: input.correlationId ?? null,
    });

    return {
      journalEntryId: draft.id,
      journalRef,
      duplicate: false,
      totalDebitMinor: totalDebit,
      totalCreditMinor: totalCredit,
    };
  }

  /**
   * Creates an immutable reversal JournalEntry that swaps all debit and credit lines
   * of an existing POSTED JournalEntry, preserving the original entry untouched.
   */
  async reverseJournalEntry(
    tx: Prisma.TransactionClient,
    params: {
      journalEntryId: string;
      reason: string;
      actorUserId?: string | null;
      actorRole: string;
      idempotencyKey: string;
      correlationId?: string | null;
    },
  ): Promise<PostJournalEntryResult> {
    const locked = await tx.$queryRaw<Array<{ id: string; status: string }>>`
      SELECT "id", "status"::text AS "status"
      FROM "JournalEntry"
      WHERE "id" = ${params.journalEntryId}
      FOR UPDATE
    `;

    const target = locked[0];
    if (!target) {
      throw new NotFoundException(`JournalEntry ${params.journalEntryId} not found`);
    }
    if (target.status !== JournalEntryStatus.POSTED) {
      throw new ConflictException(
        `Only POSTED journal entries can be reversed (current status=${target.status}).`,
      );
    }

    const original = await tx.journalEntry.findUniqueOrThrow({
      where: { id: params.journalEntryId },
      include: {
        lines: { orderBy: { lineNumber: 'asc' } },
        reversedByJournalEntry: { include: { lines: true } },
      },
    });

    if (original.reversedByJournalEntry) {
      if (original.reversedByJournalEntry.idempotencyKey === params.idempotencyKey) {
        const revTotal = original.reversedByJournalEntry.lines.reduce(
          (acc, l) => acc + l.debitMinor,
          0n,
        );
        return {
          journalEntryId: original.reversedByJournalEntry.id,
          journalRef: original.reversedByJournalEntry.journalRef,
          duplicate: true,
          totalDebitMinor: revTotal,
          totalCreditMinor: revTotal,
        };
      }
      throw new ConflictException(
        `JournalEntry ${original.journalRef} has already been reversed by ${original.reversedByJournalEntry.journalRef}.`,
      );
    }

    const result = await this.postJournalEntry(tx, {
      sourceDomain: FinancialSourceDomain.REVERSAL,
      sourceRecordId: original.id,
      sourceEventRef: `REVERSAL:${original.journalRef}`,
      currency: original.currency,
      description: `Reversal of ${original.journalRef}: ${params.reason}`.slice(0, 500),
      idempotencyKey: params.idempotencyKey,
      correlationId: params.correlationId ?? original.correlationId,
      reversesJournalEntryId: original.id,
      createdByActorType: params.actorRole,
      createdByUserId: params.actorUserId ?? null,
      metadata: {
        reversedJournalRef: original.journalRef,
        reason: params.reason,
      },
      lines: original.lines.map((l) => ({
        accountId: l.accountId,
        debitMinor: l.creditMinor,
        creditMinor: l.debitMinor,
        currency: l.currency,
        description: `Reversal: ${l.description}`.slice(0, 300),
        sellerProfileId: l.sellerProfileId,
        checkoutGroupId: l.checkoutGroupId,
        vendorOrderId: l.vendorOrderId,
        paymentAllocationId: l.paymentAllocationId,
        refundId: l.refundId,
        settlementId: l.settlementId,
      })),
    });

    await this.financialAudit.record(tx, {
      actorId: params.actorUserId ?? null,
      actorRole: params.actorRole,
      action: 'JOURNAL_ENTRY_REVERSED',
      entityType: 'JournalEntry',
      entityId: original.id,
      afterState: {
        reversalJournalEntryId: result.journalEntryId,
        reversalJournalRef: result.journalRef,
      },
      reason: params.reason,
      correlationId: params.correlationId ?? original.correlationId,
    });

    return result;
  }

  async cancelDraftJournalEntry(
    tx: FinanceDbClient,
    params: {
      journalEntryId: string;
      reason: string;
      actorUserId?: string | null;
      actorRole: string;
    },
  ) {
    const entry = await tx.journalEntry.findUnique({
      where: { id: params.journalEntryId },
    });
    if (!entry) {
      throw new NotFoundException(`JournalEntry ${params.journalEntryId} not found`);
    }
    if (entry.status === JournalEntryStatus.POSTED) {
      throw new ConflictException(
        'Posted journal entries are immutable and cannot be cancelled; use a reversal entry instead.',
      );
    }
    if (entry.status === JournalEntryStatus.CANCELLED) {
      return entry;
    }

    const updated = await tx.journalEntry.update({
      where: { id: entry.id },
      data: {
        status: JournalEntryStatus.CANCELLED,
        cancelledAt: new Date(),
        cancellationReason: params.reason.slice(0, 500),
      },
    });

    await this.financialAudit.record(tx, {
      actorId: params.actorUserId ?? null,
      actorRole: params.actorRole,
      action: 'JOURNAL_ENTRY_CANCELLED',
      entityType: 'JournalEntry',
      entityId: entry.id,
      beforeState: { status: entry.status },
      afterState: { status: JournalEntryStatus.CANCELLED },
      reason: params.reason,
    });

    return updated;
  }

  async listJournals(query: {
    page: number;
    pageSize: number;
    status?: JournalEntryStatus;
    sourceDomain?: FinancialSourceDomain;
    sourceRecordId?: string;
    accountId?: string;
    sellerProfileId?: string;
  }) {
    const where: Prisma.JournalEntryWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.sourceDomain ? { sourceDomain: query.sourceDomain } : {}),
      ...(query.sourceRecordId ? { sourceRecordId: query.sourceRecordId } : {}),
      ...(query.accountId || query.sellerProfileId
        ? {
            lines: {
              some: {
                ...(query.accountId ? { accountId: query.accountId } : {}),
                ...(query.sellerProfileId
                  ? { sellerProfileId: query.sellerProfileId }
                  : {}),
              },
            },
          }
        : {}),
    };

    const [entries, total] = await Promise.all([
      this.prisma.journalEntry.findMany({
        where,
        include: {
          lines: {
            select: { debitMinor: true, creditMinor: true },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.journalEntry.count({ where }),
    ]);

    return {
      data: entries.map((e) => {
        const totalDebit = e.lines.reduce((acc, l) => acc + l.debitMinor, 0n);
        const totalCredit = e.lines.reduce((acc, l) => acc + l.creditMinor, 0n);
        return {
          id: e.id,
          journalRef: e.journalRef,
          status: e.status,
          accountingDate: e.accountingDate.toISOString(),
          sourceDomain: e.sourceDomain,
          sourceRecordId: e.sourceRecordId,
          sourceEventRef: e.sourceEventRef,
          currency: e.currency,
          description: e.description,
          idempotencyKey: e.idempotencyKey,
          correlationId: e.correlationId,
          reversesJournalEntryId: e.reversesJournalEntryId,
          createdByActorType: e.createdByActorType,
          createdByUserId: e.createdByUserId,
          postedAt: e.postedAt?.toISOString() ?? null,
          reconciliationStatus: e.reconciliationStatus,
          totalDebitMinor: totalDebit.toString(),
          totalCreditMinor: totalCredit.toString(),
          lineCount: e.lines.length,
          createdAt: e.createdAt.toISOString(),
        };
      }),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  async getJournalDetail(journalId: string) {
    const entry = await this.prisma.journalEntry.findUnique({
      where: { id: journalId },
      include: {
        lines: {
          include: {
            account: {
              select: { code: true, name: true, accountType: true },
            },
          },
          orderBy: { lineNumber: 'asc' },
        },
      },
    });
    if (!entry) {
      throw new NotFoundException(`JournalEntry ${journalId} not found`);
    }

    const totalDebit = entry.lines.reduce((acc, l) => acc + l.debitMinor, 0n);
    const totalCredit = entry.lines.reduce((acc, l) => acc + l.creditMinor, 0n);

    return {
      id: entry.id,
      journalRef: entry.journalRef,
      status: entry.status,
      accountingDate: entry.accountingDate.toISOString(),
      sourceDomain: entry.sourceDomain,
      sourceRecordId: entry.sourceRecordId,
      sourceEventRef: entry.sourceEventRef,
      currency: entry.currency,
      description: entry.description,
      idempotencyKey: entry.idempotencyKey,
      correlationId: entry.correlationId,
      reversesJournalEntryId: entry.reversesJournalEntryId,
      createdByActorType: entry.createdByActorType,
      createdByUserId: entry.createdByUserId,
      postedAt: entry.postedAt?.toISOString() ?? null,
      cancelledAt: entry.cancelledAt?.toISOString() ?? null,
      cancellationReason: entry.cancellationReason,
      reconciliationStatus: entry.reconciliationStatus,
      metadata: (entry.metadata as Record<string, unknown> | null) ?? null,
      totalDebitMinor: totalDebit.toString(),
      totalCreditMinor: totalCredit.toString(),
      lineCount: entry.lines.length,
      createdAt: entry.createdAt.toISOString(),
      lines: entry.lines.map((l) => ({
        id: l.id,
        journalEntryId: l.journalEntryId,
        lineNumber: l.lineNumber,
        accountId: l.accountId,
        accountCode: l.account.code,
        accountName: l.account.name,
        accountType: l.account.accountType,
        debitMinor: l.debitMinor.toString(),
        creditMinor: l.creditMinor.toString(),
        currency: l.currency,
        description: l.description,
        sellerProfileId: l.sellerProfileId,
        checkoutGroupId: l.checkoutGroupId,
        vendorOrderId: l.vendorOrderId,
        paymentAllocationId: l.paymentAllocationId,
        refundId: l.refundId,
        settlementId: l.settlementId,
        createdAt: l.createdAt.toISOString(),
      })),
    };
  }
}

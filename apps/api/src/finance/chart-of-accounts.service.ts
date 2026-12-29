import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import {
  AccountManagementType,
  FinancialAccountType,
  JournalEntryStatus,
  NormalBalance,
} from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import {
  FinanceDbClient,
  INITIAL_CHART_OF_ACCOUNTS,
} from './finance.constants';
import { FinancialAuditService } from './financial-audit.service';

@Injectable()
export class ChartOfAccountsService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly financialAudit: FinancialAuditService,
  ) {}

  async onModuleInit(): Promise<void> {
    try {
      await this.ensureSystemAccounts(this.prisma);
    } catch {
      // Safe no-op during unit tests or before DB connection is active.
    }
  }

  /**
   * Idempotently ensures all baseline system-managed accounts exist.
   */
  async ensureSystemAccounts(db: FinanceDbClient = this.prisma): Promise<void> {
    await db.financialAccount.createMany({
      data: INITIAL_CHART_OF_ACCOUNTS.map((seed) => ({
        code: seed.code,
        name: seed.name,
        accountType: seed.accountType,
        normalBalance: seed.normalBalance,
        currency: seed.currency,
        isActive: true,
        managementType: seed.managementType,
        description: seed.description,
      })),
      skipDuplicates: true,
    });
  }

  async getAccountByCodeOrThrow(
    code: string,
    db: FinanceDbClient = this.prisma,
  ) {
    let account = await db.financialAccount.findUnique({ where: { code } });
    if (!account) {
      await this.ensureSystemAccounts(db);
      account = await db.financialAccount.findUnique({ where: { code } });
    }
    if (!account) {
      throw new NotFoundException(`FinancialAccount with code ${code} not found`);
    }
    return account;
  }

  async listAccounts(currency?: string) {
    await this.ensureSystemAccounts(this.prisma);
    const accounts = await this.prisma.financialAccount.findMany({
      where: currency ? { currency } : undefined,
      orderBy: { code: 'asc' },
    });

    const sums = await this.prisma.journalLine.groupBy({
      by: ['accountId'],
      where: {
        journalEntry: { status: JournalEntryStatus.POSTED },
      },
      _sum: {
        debitMinor: true,
        creditMinor: true,
      },
    });

    const sumMap = new Map(
      sums.map((s) => [
        s.accountId,
        {
          debit: s._sum.debitMinor ?? 0n,
          credit: s._sum.creditMinor ?? 0n,
        },
      ]),
    );

    return accounts.map((acc) => {
      const totals = sumMap.get(acc.id) ?? { debit: 0n, credit: 0n };
      const net =
        acc.normalBalance === NormalBalance.DEBIT
          ? totals.debit - totals.credit
          : totals.credit - totals.debit;

      return {
        id: acc.id,
        code: acc.code,
        name: acc.name,
        accountType: acc.accountType,
        normalBalance: acc.normalBalance,
        currency: acc.currency,
        isActive: acc.isActive,
        managementType: acc.managementType,
        parentAccountId: acc.parentAccountId,
        description: acc.description,
        debitBalanceMinor: totals.debit.toString(),
        creditBalanceMinor: totals.credit.toString(),
        netBalanceMinor: net.toString(),
        createdAt: acc.createdAt.toISOString(),
        updatedAt: acc.updatedAt.toISOString(),
      };
    });
  }

  async getAccountDetail(accountId: string) {
    const account = await this.prisma.financialAccount.findUnique({
      where: { id: accountId },
    });
    if (!account) {
      throw new NotFoundException(`FinancialAccount ${accountId} not found`);
    }

    const agg = await this.prisma.journalLine.aggregate({
      where: {
        accountId,
        journalEntry: { status: JournalEntryStatus.POSTED },
      },
      _sum: {
        debitMinor: true,
        creditMinor: true,
      },
    });

    const debit = agg._sum.debitMinor ?? 0n;
    const credit = agg._sum.creditMinor ?? 0n;
    const net =
      account.normalBalance === NormalBalance.DEBIT
        ? debit - credit
        : credit - debit;

    return {
      id: account.id,
      code: account.code,
      name: account.name,
      accountType: account.accountType,
      normalBalance: account.normalBalance,
      currency: account.currency,
      isActive: account.isActive,
      managementType: account.managementType,
      parentAccountId: account.parentAccountId,
      description: account.description,
      debitBalanceMinor: debit.toString(),
      creditBalanceMinor: credit.toString(),
      netBalanceMinor: net.toString(),
      createdAt: account.createdAt.toISOString(),
      updatedAt: account.updatedAt.toISOString(),
    };
  }

  async getAccountLedger(accountId: string, page = 1, pageSize = 20) {
    const account = await this.prisma.financialAccount.findUnique({
      where: { id: accountId },
    });
    if (!account) {
      throw new NotFoundException(`FinancialAccount ${accountId} not found`);
    }

    const where = {
      accountId,
      journalEntry: { status: JournalEntryStatus.POSTED },
    };

    const [lines, total] = await Promise.all([
      this.prisma.journalLine.findMany({
        where,
        include: {
          journalEntry: {
            select: {
              id: true,
              journalRef: true,
              sourceDomain: true,
              sourceRecordId: true,
              postedAt: true,
            },
          },
        },
        orderBy: [{ createdAt: 'desc' }, { lineNumber: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.journalLine.count({ where }),
    ]);

    return {
      account: await this.getAccountDetail(accountId),
      data: lines.map((l) => ({
        id: l.id,
        journalEntryId: l.journalEntryId,
        journalRef: l.journalEntry.journalRef,
        sourceDomain: l.journalEntry.sourceDomain,
        sourceRecordId: l.journalEntry.sourceRecordId,
        postedAt: l.journalEntry.postedAt?.toISOString() ?? null,
        lineNumber: l.lineNumber,
        accountId: l.accountId,
        accountCode: account.code,
        accountName: account.name,
        accountType: account.accountType,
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
      page,
      pageSize,
      total,
    };
  }

  async createAccount(
    actorUserId: string,
    input: {
      code: string;
      name: string;
      accountType: FinancialAccountType;
      normalBalance: NormalBalance;
      currency?: string;
      parentAccountId?: string;
      description?: string;
    },
  ) {
    const existing = await this.prisma.financialAccount.findUnique({
      where: { code: input.code.trim() },
    });
    if (existing) {
      throw new ConflictException(`Account code ${input.code} already exists`);
    }

    if (input.parentAccountId) {
      const parent = await this.prisma.financialAccount.findUnique({
        where: { id: input.parentAccountId },
      });
      if (!parent) {
        throw new BadRequestException('Parent account not found');
      }
    }

    const created = await this.prisma.financialAccount.create({
      data: {
        code: input.code.trim(),
        name: input.name.trim(),
        accountType: input.accountType,
        normalBalance: input.normalBalance,
        currency: input.currency ?? 'KES',
        isActive: true,
        managementType: AccountManagementType.MANUAL,
        parentAccountId: input.parentAccountId ?? null,
        description: input.description?.trim() ?? null,
        createdByUserId: actorUserId,
        updatedByUserId: actorUserId,
      },
    });

    await this.financialAudit.record(this.prisma, {
      actorId: actorUserId,
      actorRole: 'ADMIN',
      action: 'FINANCIAL_ACCOUNT_CREATED',
      entityType: 'FinancialAccount',
      entityId: created.id,
      afterState: {
        code: created.code,
        name: created.name,
        accountType: created.accountType,
        normalBalance: created.normalBalance,
        currency: created.currency,
      },
    });

    return created;
  }

  async deleteAccount(actorUserId: string, accountId: string): Promise<void> {
    const account = await this.prisma.financialAccount.findUnique({
      where: { id: accountId },
    });
    if (!account) {
      throw new NotFoundException(`FinancialAccount ${accountId} not found`);
    }
    if (account.managementType === AccountManagementType.SYSTEM_MANAGED) {
      throw new ConflictException('System-managed financial accounts cannot be deleted');
    }

    const lineCount = await this.prisma.journalLine.count({
      where: { accountId },
    });
    if (lineCount > 0) {
      throw new ConflictException(
        'Cannot delete FinancialAccount referenced by posted or draft journal lines',
      );
    }

    await this.prisma.financialAccount.delete({ where: { id: accountId } });
    await this.financialAudit.record(this.prisma, {
      actorId: actorUserId,
      actorRole: 'ADMIN',
      action: 'FINANCIAL_ACCOUNT_DELETED',
      entityType: 'FinancialAccount',
      entityId: accountId,
      beforeState: { code: account.code, name: account.name },
    });
  }
}

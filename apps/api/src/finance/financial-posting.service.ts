import { Injectable } from '@nestjs/common';
import {
  FinancialReconciliationStatus,
  FinancialReconciliationType,
  FinancialSourceDomain,
  JournalEntryStatus,
  Prisma,
} from '@prisma/client';
import { ChartOfAccountsService } from './chart-of-accounts.service';
import { CommissionAccountingService } from './commission-accounting.service';
import { generateFinanceRef, SYSTEM_ACCOUNT_CODES } from './finance.constants';
import { JournalEntryService, PostJournalLineInput } from './journal-entry.service';

@Injectable()
export class FinancialPostingService {
  constructor(
    private readonly coa: ChartOfAccountsService,
    private readonly journalEntryService: JournalEntryService,
    private readonly commissionAccounting: CommissionAccountingService,
  ) {}

  /**
   * Recognizes verified payment capture into the double-entry ledger inside `tx`.
   * Must ONLY be called after PaymentAllocationService has verified provider evidence
   * and created PaymentAllocation records.
   */
  async recordVerifiedPaymentCapture(
    tx: Prisma.TransactionClient,
    params: {
      paymentIntentId: string;
      checkoutGroupId: string;
      verifiedAmountMinor: bigint;
      currency: string;
      providerTransactionRef?: string | null;
      actorType: string;
      actorUserId?: string | null;
    },
  ) {
    const allocations = await tx.paymentAllocation.findMany({
      where: { paymentIntentId: params.paymentIntentId },
      include: {
        vendorOrder: {
          select: {
            id: true,
            vendorOrderNumber: true,
            sellerProfileId: true,
            merchandiseSubtotalMinor: true,
            currency: true,
          },
        },
      },
      orderBy: { id: 'asc' },
    });

    if (allocations.length === 0) {
      throw new Error(
        `Cannot post payment accounting for PaymentIntent ${params.paymentIntentId}: no PaymentAllocations found.`,
      );
    }

    const totalAllocated = allocations.reduce(
      (acc, a) => acc + a.allocatedAmountMinor,
      0n,
    );

    if (totalAllocated !== params.verifiedAmountMinor) {
      await tx.financialReconciliationRecord.create({
        data: {
          reconciliationRef: generateFinanceRef('REC'),
          reconciliationType: FinancialReconciliationType.PAYMENT_ALLOCATION_TO_LEDGER,
          sourceDomain: FinancialSourceDomain.PAYMENT,
          sourceRecordId: params.paymentIntentId,
          expectedAmountMinor: params.verifiedAmountMinor,
          observedAmountMinor: totalAllocated,
          currency: params.currency,
          status: FinancialReconciliationStatus.MANUAL_REVIEW_REQUIRED,
          discrepancyCode: 'ALLOCATION_SUM_MISMATCH',
          discrepancySummary: `PaymentAllocations sum (${totalAllocated}) != verified amount (${params.verifiedAmountMinor}).`,
          evidenceRef: params.providerTransactionRef ?? null,
        },
      });
      return null;
    }

    const clearingAcc = await this.coa.getAccountByCodeOrThrow(
      SYSTEM_ACCOUNT_CODES.PAYMENT_CLEARING,
      tx,
    );
    const commissionAcc = await this.coa.getAccountByCodeOrThrow(
      SYSTEM_ACCOUNT_CODES.MARKETPLACE_COMMISSION_REVENUE,
      tx,
    );
    const vendorPendingAcc = await this.coa.getAccountByCodeOrThrow(
      SYSTEM_ACCOUNT_CODES.VENDOR_PENDING_PAYABLES,
      tx,
    );
    const pendingClassificationAcc = await this.coa.getAccountByCodeOrThrow(
      SYSTEM_ACCOUNT_CODES.PAYMENT_PROVIDER_PAYABLES,
      tx,
    );

    const lines: PostJournalLineInput[] = [
      {
        accountId: clearingAcc.id,
        debitMinor: params.verifiedAmountMinor,
        creditMinor: 0n,
        currency: params.currency,
        description: `Verified payment capture for CheckoutGroup ${params.checkoutGroupId}`,
        checkoutGroupId: params.checkoutGroupId,
      },
    ];

    for (const alloc of allocations) {
      const vo = alloc.vendorOrder;
      const summary =
        await this.commissionAccounting.getOrderCommissionFromSnapshots(tx, vo.id);

      if (summary.commissionTotalMinor > 0n) {
        lines.push({
          accountId: commissionAcc.id,
          debitMinor: 0n,
          creditMinor: summary.commissionTotalMinor,
          currency: params.currency,
          description: `Marketplace commission for ${vo.vendorOrderNumber}`,
          sellerProfileId: vo.sellerProfileId,
          checkoutGroupId: params.checkoutGroupId,
          vendorOrderId: vo.id,
          paymentAllocationId: alloc.id,
        });
      }

      const vendorShare =
        summary.vendorProceedsTotalMinor <= alloc.allocatedAmountMinor
          ? summary.vendorProceedsTotalMinor
          : alloc.allocatedAmountMinor - summary.commissionTotalMinor;

      if (vendorShare > 0n) {
        lines.push({
          accountId: vendorPendingAcc.id,
          debitMinor: 0n,
          creditMinor: vendorShare,
          currency: params.currency,
          description: `Pending vendor payable for ${vo.vendorOrderNumber}`,
          sellerProfileId: vo.sellerProfileId,
          checkoutGroupId: params.checkoutGroupId,
          vendorOrderId: vo.id,
          paymentAllocationId: alloc.id,
        });
      }

      const remainder =
        alloc.allocatedAmountMinor - summary.commissionTotalMinor - vendorShare;
      if (remainder > 0n) {
        lines.push({
          accountId: pendingClassificationAcc.id,
          debitMinor: 0n,
          creditMinor: remainder,
          currency: params.currency,
          description: `Pending-classification funds (OD-31/OD-32) for ${vo.vendorOrderNumber}`,
          sellerProfileId: vo.sellerProfileId,
          checkoutGroupId: params.checkoutGroupId,
          vendorOrderId: vo.id,
          paymentAllocationId: alloc.id,
        });
      }
    }

    return this.journalEntryService.postJournalEntry(tx, {
      sourceDomain: FinancialSourceDomain.PAYMENT,
      sourceRecordId: params.paymentIntentId,
      sourceEventRef: `PAYMENT_CAPTURE:${params.paymentIntentId}`,
      currency: params.currency,
      description: `Verified payment capture & commission recognition (${params.providerTransactionRef ?? params.paymentIntentId})`,
      idempotencyKey: `PAYMENT_CAPTURE:${params.paymentIntentId}`,
      correlationId: params.checkoutGroupId,
      createdByActorType: params.actorType,
      createdByUserId: params.actorUserId ?? null,
      metadata: {
        checkoutGroupId: params.checkoutGroupId,
        providerTransactionRef: params.providerTransactionRef ?? null,
        allocationCount: allocations.length,
      },
      lines,
    });
  }

  /**
   * Reverses the payment capture journal entry when a previously SUCCEEDED payment
   * is reversed by the provider, and logs a FinancialReconciliationRecord.
   */
  async recordPaymentReversal(
    tx: Prisma.TransactionClient,
    params: {
      paymentIntentId: string;
      currency: string;
      expectedAmountMinor: bigint;
      observedAmountMinor?: bigint | null;
      providerTransactionRef?: string | null;
      actorUserId?: string | null;
      actorRole: string;
    },
  ): Promise<void> {
    const original = await tx.journalEntry.findFirst({
      where: {
        sourceDomain: FinancialSourceDomain.PAYMENT,
        sourceRecordId: params.paymentIntentId,
        status: JournalEntryStatus.POSTED,
      },
    });

    if (original) {
      await this.journalEntryService.reverseJournalEntry(tx, {
        journalEntryId: original.id,
        reason: `Provider payment reversal (${params.providerTransactionRef ?? params.paymentIntentId})`,
        actorUserId: params.actorUserId ?? null,
        actorRole: params.actorRole,
        idempotencyKey: `PAYMENT_REVERSAL:${params.paymentIntentId}`,
      });
    }

    await tx.financialReconciliationRecord.create({
      data: {
        reconciliationRef: generateFinanceRef('REC'),
        reconciliationType: FinancialReconciliationType.PAYMENT_PROVIDER_TO_RECORD,
        sourceDomain: FinancialSourceDomain.PAYMENT,
        sourceRecordId: params.paymentIntentId,
        expectedAmountMinor: params.expectedAmountMinor,
        observedAmountMinor: params.observedAmountMinor ?? null,
        currency: params.currency,
        status: FinancialReconciliationStatus.MANUAL_REVIEW_REQUIRED,
        discrepancyCode: 'PAYMENT_REVERSED_BY_PROVIDER',
        discrepancySummary: `PaymentIntent ${params.paymentIntentId} reversed by provider; ledger reversal posted and manual review required.`,
        evidenceRef: params.providerTransactionRef ?? null,
      },
    });
  }
}

import { Injectable } from '@nestjs/common';
import {
  FinancialHoldReason,
  FinancialHoldScope,
  FinancialHoldStatus,
  FinancialReconciliationStatus,
  FinancialReconciliationType,
  FinancialSourceDomain,
  Prisma,
  RefundCommissionTreatment,
  RefundStatus,
} from '@prisma/client';
import { ChartOfAccountsService } from './chart-of-accounts.service';
import { CommissionAccountingService } from './commission-accounting.service';
import { generateFinanceRef, SYSTEM_ACCOUNT_CODES } from './finance.constants';
import { FinancialAuditService } from './financial-audit.service';
import { JournalEntryService, PostJournalLineInput } from './journal-entry.service';

@Injectable()
export class RefundAccountingService {
  constructor(
    private readonly coa: ChartOfAccountsService,
    private readonly journalEntryService: JournalEntryService,
    private readonly commissionAccounting: CommissionAccountingService,
    private readonly financialAudit: FinancialAuditService,
  ) {}

  /**
   * Authorization is an operational gate, NOT a cash refund.
   * Records audit visibility and places a protective REFUND_AUTHORIZATION hold
   * on the VendorOrder so it cannot be settled while the refund is in flight.
   */
  async recordRefundAuthorized(
    tx: Prisma.TransactionClient,
    params: {
      refundId: string;
      vendorOrderId: string;
      sellerProfileId: string;
      authorizedAmountMinor: bigint;
      currency: string;
      actorUserId: string;
      authorizationRef: string;
    },
  ): Promise<void> {
    await this.financialAudit.record(tx, {
      actorId: params.actorUserId,
      actorRole: 'ADMIN',
      action: 'REFUND_AUTHORIZATION_ACCOUNTING_NOTED',
      entityType: 'Refund',
      entityId: params.refundId,
      afterState: {
        authorizationRef: params.authorizationRef,
        authorizedAmountMinor: params.authorizedAmountMinor.toString(),
        currency: params.currency,
        cashRefundPosted: false,
      },
      reason: 'Refund authorized; cash refund journal deferred until verified provider confirmation.',
    });

    const existingHold = await tx.financialHold.findFirst({
      where: {
        vendorOrderId: params.vendorOrderId,
        reason: FinancialHoldReason.REFUND_AUTHORIZATION,
        status: FinancialHoldStatus.ACTIVE,
      },
    });

    if (!existingHold) {
      await tx.financialHold.create({
        data: {
          holdRef: generateFinanceRef('HLD'),
          sellerProfileId: params.sellerProfileId,
          vendorOrderId: params.vendorOrderId,
          reason: FinancialHoldReason.REFUND_AUTHORIZATION,
          scope: FinancialHoldScope.VENDOR_ORDER,
          amountMinor: params.authorizedAmountMinor,
          currency: params.currency,
          status: FinancialHoldStatus.ACTIVE,
          releaseCondition: `Released upon verified completion or failure/cancellation of refund ${params.refundId}`,
          createdByActorType: 'SYSTEM',
          createdByUserId: params.actorUserId,
        },
      });
    }
  }

  /**
   * Posts balanced double-entry accounting ONLY when a refund has reached verified SUCCEEDED status.
   */
  async recordVerifiedRefundSucceeded(
    tx: Prisma.TransactionClient,
    params: {
      refundId: string;
      actorUserId?: string | null;
      actorRole: string;
      providerTransactionRef?: string | null;
    },
  ): Promise<void> {
    const refund = await tx.refund.findUniqueOrThrow({
      where: { id: params.refundId },
      include: {
        vendorOrder: {
          select: {
            id: true,
            vendorOrderNumber: true,
            merchandiseSubtotalMinor: true,
            commissionTotalMinor: true,
            currency: true,
          },
        },
      },
    });

    if (refund.status !== RefundStatus.SUCCEEDED) {
      return;
    }

    if (refund.totalAmountMinor <= 0n) {
      return;
    }

    // Release active REFUND_AUTHORIZATION hold on this VendorOrder if no other active refunds remain
    const otherActiveRefunds = await tx.refund.count({
      where: {
        vendorOrderId: refund.vendorOrderId,
        id: { not: refund.id },
        status: {
          in: [
            RefundStatus.AUTHORIZED,
            RefundStatus.PROCESSING,
            RefundStatus.RECONCILIATION_REQUIRED,
          ],
        },
      },
    });

    if (otherActiveRefunds === 0) {
      await tx.financialHold.updateMany({
        where: {
          vendorOrderId: refund.vendorOrderId,
          reason: FinancialHoldReason.REFUND_AUTHORIZATION,
          status: FinancialHoldStatus.ACTIVE,
        },
        data: {
          status: FinancialHoldStatus.RELEASED,
          releasedByUserId: params.actorUserId ?? null,
          releaseNote: `Refund ${refund.refundNumber} succeeded and posted to ledger.`,
          releasedAt: new Date(),
        },
      });
    }

    const clearingAcc = await this.coa.getAccountByCodeOrThrow(
      SYSTEM_ACCOUNT_CODES.PAYMENT_CLEARING,
      tx,
    );
    const vendorPendingAcc = await this.coa.getAccountByCodeOrThrow(
      SYSTEM_ACCOUNT_CODES.VENDOR_PENDING_PAYABLES,
      tx,
    );
    const commissionRevAcc = await this.coa.getAccountByCodeOrThrow(
      SYSTEM_ACCOUNT_CODES.MARKETPLACE_COMMISSION_REVENUE,
      tx,
    );
    const refundReceivableAcc = await this.coa.getAccountByCodeOrThrow(
      SYSTEM_ACCOUNT_CODES.REFUND_RECEIVABLE,
      tx,
    );

    const commissionSummary =
      await this.commissionAccounting.getOrderCommissionFromSnapshots(
        tx,
        refund.vendorOrderId,
      );

    const commissionImpact =
      this.commissionAccounting.calculateRefundCommissionReversal({
        treatment: refund.commissionTreatment,
        refundMerchandiseMinor: refund.merchandiseAmountMinor,
        orderMerchandiseMinor: commissionSummary.baseAmountMinor,
        orderCommissionMinor: commissionSummary.commissionTotalMinor,
        explicitImpactMinor: refund.commissionImpactMinor,
      });

    const lines: PostJournalLineInput[] = [];

    if (refund.commissionTreatment === RefundCommissionTreatment.PENDING_POLICY_DECISION) {
      // Compute vendor's proportional share of the refunded merchandise so we never
      // silently reverse marketplace commission before OD-33 is approved.
      const orderGross = commissionSummary.baseAmountMinor;
      const vendorShareOfOrder = commissionSummary.vendorProceedsTotalMinor;
      const vendorDeduction =
        orderGross > 0n
          ? (refund.merchandiseAmountMinor * vendorShareOfOrder + orderGross / 2n) /
            orderGross
          : refund.merchandiseAmountMinor;
      const clampedVendorDeduction =
        vendorDeduction > refund.totalAmountMinor
          ? refund.totalAmountMinor
          : vendorDeduction;
      const pendingPolicyPortion = refund.totalAmountMinor - clampedVendorDeduction;

      if (clampedVendorDeduction > 0n) {
        lines.push({
          accountId: vendorPendingAcc.id,
          debitMinor: clampedVendorDeduction,
          creditMinor: 0n,
          currency: refund.currency,
          description: `Vendor payable deduction for refund ${refund.refundNumber}`,
          sellerProfileId: refund.sellerProfileId,
          checkoutGroupId: refund.checkoutGroupId,
          vendorOrderId: refund.vendorOrderId,
          paymentAllocationId: refund.paymentAllocationId,
          refundId: refund.id,
        });
      }

      if (pendingPolicyPortion > 0n) {
        lines.push({
          accountId: refundReceivableAcc.id,
          debitMinor: pendingPolicyPortion,
          creditMinor: 0n,
          currency: refund.currency,
          description: `Pending OD-33 commission/delivery policy portion for refund ${refund.refundNumber}`,
          sellerProfileId: refund.sellerProfileId,
          checkoutGroupId: refund.checkoutGroupId,
          vendorOrderId: refund.vendorOrderId,
          paymentAllocationId: refund.paymentAllocationId,
          refundId: refund.id,
        });
      }
    } else {
      if (commissionImpact > 0n) {
        lines.push({
          accountId: commissionRevAcc.id,
          debitMinor: commissionImpact,
          creditMinor: 0n,
          currency: refund.currency,
          description: `Commission reversal for refund ${refund.refundNumber}`,
          sellerProfileId: refund.sellerProfileId,
          checkoutGroupId: refund.checkoutGroupId,
          vendorOrderId: refund.vendorOrderId,
          paymentAllocationId: refund.paymentAllocationId,
          refundId: refund.id,
        });
      }
      const vendorDebit = refund.totalAmountMinor - commissionImpact;
      if (vendorDebit > 0n) {
        lines.push({
          accountId: vendorPendingAcc.id,
          debitMinor: vendorDebit,
          creditMinor: 0n,
          currency: refund.currency,
          description: `Vendor payable reduction for refund ${refund.refundNumber}`,
          sellerProfileId: refund.sellerProfileId,
          checkoutGroupId: refund.checkoutGroupId,
          vendorOrderId: refund.vendorOrderId,
          paymentAllocationId: refund.paymentAllocationId,
          refundId: refund.id,
        });
      }
    }

    lines.push({
      accountId: clearingAcc.id,
      debitMinor: 0n,
      creditMinor: refund.totalAmountMinor,
      currency: refund.currency,
      description: `Confirmed refund disbursement ${refund.refundNumber}`,
      sellerProfileId: refund.sellerProfileId,
      checkoutGroupId: refund.checkoutGroupId,
      vendorOrderId: refund.vendorOrderId,
      paymentAllocationId: refund.paymentAllocationId,
      refundId: refund.id,
    });

    await this.journalEntryService.postJournalEntry(tx, {
      sourceDomain: FinancialSourceDomain.REFUND,
      sourceRecordId: refund.id,
      sourceEventRef: `REFUND_CONFIRMED:${refund.refundNumber}`,
      currency: refund.currency,
      description: `Verified refund ${refund.refundNumber} for ${refund.vendorOrder.vendorOrderNumber}`,
      idempotencyKey: `REFUND_CONFIRMED:${refund.id}`,
      createdByActorType: params.actorRole,
      createdByUserId: params.actorUserId ?? null,
      metadata: {
        refundNumber: refund.refundNumber,
        commissionTreatment: refund.commissionTreatment,
        providerTransactionRef: params.providerTransactionRef ?? null,
      },
      lines,
    });
  }

  async recordRefundDiscrepancy(
    tx: Prisma.TransactionClient,
    params: {
      refundId: string;
      expectedAmountMinor: bigint;
      observedAmountMinor: bigint;
      currency: string;
      discrepancyCode: string;
      summary: string;
      evidenceRef?: string | null;
    },
  ): Promise<void> {
    await tx.financialReconciliationRecord.create({
      data: {
        reconciliationRef: generateFinanceRef('REC'),
        reconciliationType: FinancialReconciliationType.REFUND_PROVIDER_TO_RECORD,
        sourceDomain: FinancialSourceDomain.REFUND,
        sourceRecordId: params.refundId,
        expectedAmountMinor: params.expectedAmountMinor,
        observedAmountMinor: params.observedAmountMinor,
        currency: params.currency,
        status: FinancialReconciliationStatus.MANUAL_REVIEW_REQUIRED,
        discrepancyCode: params.discrepancyCode,
        discrepancySummary: params.summary.slice(0, 500),
        evidenceRef: params.evidenceRef ?? null,
      },
    });
  }
}

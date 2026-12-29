import { Injectable, NotFoundException } from '@nestjs/common';
import {
  FinancialHoldScope,
  FinancialHoldStatus,
  FinancialReconciliationStatus,
  FinancialSourceDomain,
  JournalEntryStatus,
  PaymentReconciliationStatus,
  SettlementStatus,
} from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { ChartOfAccountsService } from './chart-of-accounts.service';
import { SYSTEM_ACCOUNT_CODES } from './finance.constants';

@Injectable()
export class VendorPayableService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly coa: ChartOfAccountsService,
  ) {}

  /**
   * Projects a vendor's financial balance strictly from posted JournalLines,
   * active FinancialHolds, and VendorSettlements. Never reads a mutable balance column.
   */
  async getVendorBalanceSummary(sellerProfileId: string) {
    const seller = await this.prisma.sellerProfile.findUnique({
      where: { id: sellerProfileId },
      include: {
        shop: { select: { id: true, name: true } },
      },
    });
    if (!seller) {
      throw new NotFoundException(`SellerProfile ${sellerProfileId} not found`);
    }

    const [
      pendingPayableAcc,
      clearedPayableAcc,
      commissionAcc,
      postedLines,
      activeHolds,
      activeSettlements,
      paidSettlements,
      openFinReconciliations,
      openPayReconciliations,
    ] = await Promise.all([
      this.coa.getAccountByCodeOrThrow(SYSTEM_ACCOUNT_CODES.VENDOR_PENDING_PAYABLES),
      this.coa.getAccountByCodeOrThrow(SYSTEM_ACCOUNT_CODES.VENDOR_PAYABLES),
      this.coa.getAccountByCodeOrThrow(SYSTEM_ACCOUNT_CODES.MARKETPLACE_COMMISSION_REVENUE),
      this.prisma.journalLine.findMany({
        where: {
          sellerProfileId,
          journalEntry: { status: JournalEntryStatus.POSTED },
        },
        include: {
          journalEntry: {
            select: { sourceDomain: true },
          },
        },
      }),
      this.prisma.financialHold.findMany({
        where: {
          sellerProfileId,
          status: FinancialHoldStatus.ACTIVE,
        },
      }),
      this.prisma.vendorSettlement.findMany({
        where: {
          sellerProfileId,
          status: {
            in: [
              SettlementStatus.CALCULATED,
              SettlementStatus.PENDING_APPROVAL,
              SettlementStatus.APPROVED,
              SettlementStatus.READY_FOR_EXECUTION,
            ],
          },
        },
        select: { netPayableMinor: true },
      }),
      this.prisma.vendorSettlement.findMany({
        where: {
          sellerProfileId,
          status: SettlementStatus.PAID,
        },
        select: { netPayableMinor: true },
      }),
      this.prisma.financialReconciliationRecord.count({
        where: {
          status: {
            in: [
              FinancialReconciliationStatus.PENDING,
              FinancialReconciliationStatus.MISMATCH,
              FinancialReconciliationStatus.RECONCILIATION_REQUIRED,
              FinancialReconciliationStatus.MANUAL_REVIEW_REQUIRED,
            ],
          },
        },
      }),
      this.prisma.paymentReconciliationRecord.count({
        where: {
          status: PaymentReconciliationStatus.OPEN,
          checkoutGroup: {
            vendorOrders: { some: { sellerProfileId } },
          },
        },
      }),
    ]);

    let totalEarnedPayableMinor = 0n;
    let currentPayableBalanceMinor = 0n;
    let commissionDeductedMinor = 0n;
    let refundDeductionsMinor = 0n;
    let adjustmentsMinor = 0n;

    for (const line of postedLines) {
      if (
        line.accountId === pendingPayableAcc.id ||
        line.accountId === clearedPayableAcc.id
      ) {
        const netCredit = line.creditMinor - line.debitMinor;
        currentPayableBalanceMinor += netCredit;

        if (
          line.journalEntry.sourceDomain === FinancialSourceDomain.PAYMENT ||
          line.journalEntry.sourceDomain === FinancialSourceDomain.VENDOR_PAYABLE
        ) {
          totalEarnedPayableMinor += line.creditMinor;
        } else if (line.journalEntry.sourceDomain === FinancialSourceDomain.REFUND) {
          refundDeductionsMinor += line.debitMinor - line.creditMinor;
        } else if (line.journalEntry.sourceDomain === FinancialSourceDomain.ADJUSTMENT) {
          adjustmentsMinor += netCredit;
        }
      } else if (line.accountId === commissionAcc.id) {
        commissionDeductedMinor += line.creditMinor - line.debitMinor;
      }
    }

    const settledPaidMinor = paidSettlements.reduce(
      (acc, s) => acc + s.netPayableMinor,
      0n,
    );
    const reservedInActiveSettlementsMinor = activeSettlements.reduce(
      (acc, s) => acc + s.netPayableMinor,
      0n,
    );

    const hasFullSellerHold = activeHolds.some(
      (h) => h.scope === FinancialHoldScope.SELLER_PROFILE && h.amountMinor === null,
    );
    const rawSpecificHoldSum = activeHolds.reduce(
      (acc, h) => acc + (h.amountMinor ?? 0n),
      0n,
    );

    const nonNegativeBalance =
      currentPayableBalanceMinor > 0n ? currentPayableBalanceMinor : 0n;
    const heldPayableMinor = hasFullSellerHold
      ? nonNegativeBalance
      : rawSpecificHoldSum > nonNegativeBalance
        ? nonNegativeBalance
        : rawSpecificHoldSum;

    // Eligible for settlement = current payable balance minus held & reserved in active settlements
    const rawEligible =
      nonNegativeBalance - heldPayableMinor - reservedInActiveSettlementsMinor;
    const eligibleForSettlementMinor = rawEligible > 0n ? rawEligible : 0n;

    const rawPending =
      nonNegativeBalance - eligibleForSettlementMinor - heldPayableMinor;
    const pendingPayableMinor = rawPending > 0n ? rawPending : 0n;

    return {
      sellerProfileId: seller.id,
      shopId: seller.shop?.id ?? null,
      shopName: seller.shop?.name ?? seller.shopName,
      currency: 'KES' as const,
      totalEarnedPayableMinor: totalEarnedPayableMinor.toString(),
      pendingPayableMinor: pendingPayableMinor.toString(),
      heldPayableMinor: heldPayableMinor.toString(),
      eligibleForSettlementMinor: eligibleForSettlementMinor.toString(),
      settledPaidMinor: settledPaidMinor.toString(),
      reservedInActiveSettlementsMinor: reservedInActiveSettlementsMinor.toString(),
      refundDeductionsMinor: (refundDeductionsMinor > 0n ? refundDeductionsMinor : 0n).toString(),
      commissionDeductedMinor: (commissionDeductedMinor > 0n ? commissionDeductedMinor : 0n).toString(),
      adjustmentsMinor: adjustmentsMinor.toString(),
      outstandingDiscrepancyCount: openFinReconciliations + openPayReconciliations,
      activeHoldCount: activeHolds.length,
      asOf: new Date().toISOString(),
    };
  }
}

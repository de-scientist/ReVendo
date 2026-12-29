import { Injectable } from '@nestjs/common';
import {
  DisputeStatus,
  FinancialHoldScope,
  FinancialHoldStatus,
  FinancialSourceDomain,
  JournalEntryStatus,
  PaymentAllocationStatus,
  PaymentIntentStatus,
  PaymentReconciliationStatus,
  Prisma,
  RefundStatus,
  ReturnRequestStatus,
  SellerStatus,
  SettlementStatus,
  VendorOrderStatus,
} from '@prisma/client';

export interface EligibleOrderCandidate {
  vendorOrderId: string;
  vendorOrderNumber: string;
  paymentAllocationId: string;
  journalEntryId: string;
  grossAmountMinor: bigint;
  commissionMinor: bigint;
  refundDeductionMinor: bigint;
  netEligibleMinor: bigint;
  currency: string;
}

export interface SettlementEligibilityEvaluation {
  eligibleOrders: EligibleOrderCandidate[];
  ineligibleOrders: Array<{ vendorOrderId: string; reason: string }>;
  sellerBlockedReason: string | null;
  sellerHoldAmountMinor: bigint;
  configuredHoldHours: number;
}

@Injectable()
export class SettlementEligibilityService {
  /**
   * Evaluates settlement eligibility for a SellerProfile inside an active DB transaction.
   * Uses configurable hold hours (never hardcodes an unapproved 3-day policy).
   */
  async evaluateEligibility(
    tx: Prisma.TransactionClient,
    params: {
      sellerProfileId: string;
      periodStart?: Date;
      periodEnd?: Date;
      holdHoursOverride?: number;
      now?: Date;
    },
  ): Promise<SettlementEligibilityEvaluation> {
    const now = params.now ?? new Date();

    const seller = await tx.sellerProfile.findUniqueOrThrow({
      where: { id: params.sellerProfileId },
      select: { id: true, status: true },
    });

    // Determine configurable hold hours (unapproved default = 0 unless explicitly configured)
    let configuredHoldHours = params.holdHoursOverride ?? 0;
    if (params.holdHoursOverride === undefined) {
      const setting = await tx.systemSetting.findUnique({
        where: { key: 'SETTLEMENT_MIN_HOLD_HOURS' },
      });
      const parsed = setting ? Number(setting.value) : 0;
      if (Number.isFinite(parsed) && parsed >= 0) {
        configuredHoldHours = Math.floor(parsed);
      }
    }

    if (seller.status !== SellerStatus.APPROVED) {
      return {
        eligibleOrders: [],
        ineligibleOrders: [],
        sellerBlockedReason: `SellerProfile is ${seller.status}, not APPROVED.`,
        sellerHoldAmountMinor: 0n,
        configuredHoldHours,
      };
    }

    const sellerHolds = await tx.financialHold.findMany({
      where: {
        sellerProfileId: params.sellerProfileId,
        scope: FinancialHoldScope.SELLER_PROFILE,
        status: FinancialHoldStatus.ACTIVE,
      },
    });

    const hasFullSellerHold = sellerHolds.some((h) => h.amountMinor === null);
    if (hasFullSellerHold) {
      return {
        eligibleOrders: [],
        ineligibleOrders: [],
        sellerBlockedReason: 'SellerProfile has an active full-balance FinancialHold.',
        sellerHoldAmountMinor: 0n,
        configuredHoldHours,
      };
    }

    const sellerHoldAmountMinor = sellerHolds.reduce(
      (acc, h) => acc + (h.amountMinor ?? 0n),
      0n,
    );

    const orders = await tx.vendorOrder.findMany({
      where: {
        sellerProfileId: params.sellerProfileId,
        ...(params.periodStart || params.periodEnd
          ? {
              createdAt: {
                ...(params.periodStart ? { gte: params.periodStart } : {}),
                ...(params.periodEnd ? { lte: params.periodEnd } : {}),
              },
            }
          : {}),
      },
      include: {
        fulfillment: {
          select: { status: true, buyerConfirmedAt: true, completedAt: true },
        },
        paymentAllocations: {
          where: { status: PaymentAllocationStatus.ALLOCATED },
          include: {
            paymentIntent: {
              select: { id: true, status: true, checkoutGroupId: true },
            },
          },
        },
        disputes: {
          where: {
            status: { notIn: [DisputeStatus.RESOLVED, DisputeStatus.CLOSED] },
          },
          select: { id: true, status: true },
        },
        returnRequests: {
          where: {
            status: {
              in: [
                ReturnRequestStatus.SUBMITTED,
                ReturnRequestStatus.UNDER_REVIEW,
                ReturnRequestStatus.INFO_REQUESTED,
                ReturnRequestStatus.APPROVED,
                ReturnRequestStatus.AWAITING_DISPATCH,
                ReturnRequestStatus.IN_TRANSIT,
                ReturnRequestStatus.RECEIVED,
                ReturnRequestStatus.INSPECTION_PENDING,
                ReturnRequestStatus.INSPECTED,
              ],
            },
          },
          select: { id: true, status: true },
        },
        refunds: {
          select: { id: true, status: true, totalAmountMinor: true },
        },
        financialHolds: {
          where: { status: FinancialHoldStatus.ACTIVE },
          select: { id: true, reason: true, amountMinor: true },
        },
        settlementItems: {
          where: {
            settlement: {
              status: {
                notIn: [SettlementStatus.REJECTED, SettlementStatus.CANCELLED],
              },
            },
          },
          select: { id: true, settlementId: true },
        },
      },
      orderBy: { id: 'asc' },
    });

    const eligibleOrders: EligibleOrderCandidate[] = [];
    const ineligibleOrders: Array<{ vendorOrderId: string; reason: string }> = [];

    for (const vo of orders) {
      if (vo.settlementItems.length > 0) {
        ineligibleOrders.push({
          vendorOrderId: vo.id,
          reason: 'Already claimed by an active or paid settlement.',
        });
        continue;
      }

      if (vo.status !== VendorOrderStatus.COMPLETED) {
        ineligibleOrders.push({
          vendorOrderId: vo.id,
          reason: `VendorOrder status is ${vo.status} (must be COMPLETED).`,
        });
        continue;
      }

      const alloc = vo.paymentAllocations[0];
      if (!alloc || alloc.paymentIntent.status !== PaymentIntentStatus.SUCCEEDED) {
        ineligibleOrders.push({
          vendorOrderId: vo.id,
          reason: 'Payment is not verified and SUCCEEDED.',
        });
        continue;
      }

      const openReconciliation = await tx.paymentReconciliationRecord.findFirst({
        where: {
          paymentIntentId: alloc.paymentIntent.id,
          status: PaymentReconciliationStatus.OPEN,
        },
        select: { id: true },
      });
      if (openReconciliation) {
        ineligibleOrders.push({
          vendorOrderId: vo.id,
          reason: 'Payment has an open reconciliation discrepancy.',
        });
        continue;
      }

      if (configuredHoldHours > 0) {
        const anchor = vo.fulfillment?.buyerConfirmedAt ?? vo.fulfillment?.completedAt;
        if (!anchor) {
          ineligibleOrders.push({
            vendorOrderId: vo.id,
            reason: 'Missing buyer confirmation / completion timestamp for hold window.',
          });
          continue;
        }
        const releaseTime = new Date(
          anchor.getTime() + configuredHoldHours * 3600 * 1000,
        );
        if (now < releaseTime) {
          ineligibleOrders.push({
            vendorOrderId: vo.id,
            reason: `Settlement hold window (${configuredHoldHours}h) has not elapsed.`,
          });
          continue;
        }
      }

      if (vo.disputes.length > 0) {
        ineligibleOrders.push({
          vendorOrderId: vo.id,
          reason: 'Open dispute on VendorOrder.',
        });
        continue;
      }

      if (vo.returnRequests.length > 0) {
        ineligibleOrders.push({
          vendorOrderId: vo.id,
          reason: 'Active return request on VendorOrder.',
        });
        continue;
      }

      const activeRefunds = vo.refunds.filter((r) =>
        (
          [
            RefundStatus.REQUESTED,
            RefundStatus.APPROVED,
            RefundStatus.AUTHORIZED,
            RefundStatus.PROCESSING,
            RefundStatus.RECONCILIATION_REQUIRED,
          ] as RefundStatus[]
        ).includes(r.status),
      );
      if (activeRefunds.length > 0) {
        ineligibleOrders.push({
          vendorOrderId: vo.id,
          reason: 'Active or pending refund obligation on VendorOrder.',
        });
        continue;
      }

      if (vo.financialHolds.length > 0) {
        ineligibleOrders.push({
          vendorOrderId: vo.id,
          reason: `Active FinancialHold (${vo.financialHolds[0]!.reason}).`,
        });
        continue;
      }

      const postedJournal = await tx.journalEntry.findFirst({
        where: {
          sourceDomain: FinancialSourceDomain.PAYMENT,
          sourceRecordId: alloc.paymentIntent.id,
          status: JournalEntryStatus.POSTED,
        },
        select: { id: true },
      });
      if (!postedJournal) {
        ineligibleOrders.push({
          vendorOrderId: vo.id,
          reason: 'Missing posted payment journal entry in ledger.',
        });
        continue;
      }

      const succeededRefundsMinor = vo.refunds
        .filter((r) => r.status === RefundStatus.SUCCEEDED)
        .reduce((acc, r) => acc + r.totalAmountMinor, 0n);

      const netEligible = vo.vendorProceedsTotalMinor - succeededRefundsMinor;
      if (netEligible <= 0n) {
        ineligibleOrders.push({
          vendorOrderId: vo.id,
          reason: 'Net eligible proceeds <= 0 after refund deductions.',
        });
        continue;
      }

      eligibleOrders.push({
        vendorOrderId: vo.id,
        vendorOrderNumber: vo.vendorOrderNumber,
        paymentAllocationId: alloc.id,
        journalEntryId: postedJournal.id,
        grossAmountMinor: vo.merchandiseSubtotalMinor,
        commissionMinor: vo.commissionTotalMinor,
        refundDeductionMinor: succeededRefundsMinor,
        netEligibleMinor: netEligible,
        currency: vo.currency,
      });
    }

    return {
      eligibleOrders,
      ineligibleOrders,
      sellerBlockedReason: null,
      sellerHoldAmountMinor,
      configuredHoldHours,
    };
  }
}

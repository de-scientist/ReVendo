import { Injectable } from '@nestjs/common';
import { Prisma, RefundCommissionTreatment } from '@prisma/client';

export interface OrderSnapshotCommissionSummary {
  vendorOrderId: string;
  currency: string;
  baseAmountMinor: bigint;
  commissionTotalMinor: bigint;
  vendorProceedsTotalMinor: bigint;
  snapshotCount: number;
}

@Injectable()
export class CommissionAccountingService {
  /**
   * Computes authoritative commission and vendor proceeds strictly from
   * immutable OrderCommissionSnapshot records (never recalculates from live rules).
   */
  async getOrderCommissionFromSnapshots(
    tx: Prisma.TransactionClient,
    vendorOrderId: string,
  ): Promise<OrderSnapshotCommissionSummary> {
    const snapshots = await tx.orderCommissionSnapshot.findMany({
      where: { vendorOrderId },
      orderBy: { id: 'asc' },
    });

    if (snapshots.length === 0) {
      const vo = await tx.vendorOrder.findUniqueOrThrow({
        where: { id: vendorOrderId },
        select: {
          id: true,
          currency: true,
          merchandiseSubtotalMinor: true,
          commissionTotalMinor: true,
          vendorProceedsTotalMinor: true,
        },
      });
      return {
        vendorOrderId: vo.id,
        currency: vo.currency,
        baseAmountMinor: vo.merchandiseSubtotalMinor,
        commissionTotalMinor: vo.commissionTotalMinor,
        vendorProceedsTotalMinor: vo.vendorProceedsTotalMinor,
        snapshotCount: 0,
      };
    }

    let baseAmountMinor = 0n;
    let commissionTotalMinor = 0n;
    let vendorProceedsTotalMinor = 0n;
    const currency = snapshots[0]!.currency;

    for (const snap of snapshots) {
      if (snap.currency !== currency) {
        throw new Error(
          `Inconsistent currency in OrderCommissionSnapshot for VendorOrder ${vendorOrderId}`,
        );
      }
      if (snap.commissionMinor + snap.vendorProceedsMinor !== snap.baseAmountMinor) {
        throw new Error(
          `OrderCommissionSnapshot ${snap.id} invariant failed: commission + proceeds != base`,
        );
      }
      baseAmountMinor += snap.baseAmountMinor;
      commissionTotalMinor += snap.commissionMinor;
      vendorProceedsTotalMinor += snap.vendorProceedsMinor;
    }

    return {
      vendorOrderId,
      currency,
      baseAmountMinor,
      commissionTotalMinor,
      vendorProceedsTotalMinor,
      snapshotCount: snapshots.length,
    };
  }

  /**
   * Deterministic HALF_UP proportional commission impact for partial/full refunds.
   * When policy is PENDING_POLICY_DECISION (OD-33), returns 0n so no unapproved
   * commission reversal is invented.
   */
  calculateRefundCommissionReversal(params: {
    treatment: RefundCommissionTreatment;
    refundMerchandiseMinor: bigint;
    orderMerchandiseMinor: bigint;
    orderCommissionMinor: bigint;
    explicitImpactMinor?: bigint | null;
  }): bigint {
    if (params.treatment === RefundCommissionTreatment.PENDING_POLICY_DECISION) {
      return 0n;
    }
    if (params.treatment === RefundCommissionTreatment.COMMISSION_RETAINED) {
      return 0n;
    }
    if (
      params.explicitImpactMinor !== undefined &&
      params.explicitImpactMinor !== null &&
      params.explicitImpactMinor >= 0n
    ) {
      return params.explicitImpactMinor > params.orderCommissionMinor
        ? params.orderCommissionMinor
        : params.explicitImpactMinor;
    }
    if (params.orderMerchandiseMinor <= 0n || params.orderCommissionMinor <= 0n) {
      return 0n;
    }
    if (params.refundMerchandiseMinor >= params.orderMerchandiseMinor) {
      return params.orderCommissionMinor;
    }
    const halfDenominator = params.orderMerchandiseMinor / 2n;
    const proportional =
      (params.refundMerchandiseMinor * params.orderCommissionMinor + halfDenominator) /
      params.orderMerchandiseMinor;
    return proportional > params.orderCommissionMinor
      ? params.orderCommissionMinor
      : proportional;
  }
}

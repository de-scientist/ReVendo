import { Injectable } from '@nestjs/common';
import {
  DisputeStatus,
  FinancialHoldStatus,
  FinancialReconciliationStatus,
  FulfillmentExceptionStatus,
  JobExecutionStatus,
  MediaModerationStatus,
  OperationalAlertStatus,
  OutboxEventStatus,
  PaymentIntentStatus,
  PaymentReconciliationStatus,
  PayoutInstructionStatus,
  ProductOfferStatus,
  RefundStatus,
  ReturnRequestStatus,
  SellerStatus,
  SettlementStatus,
  ShopStatus,
  UserRole,
  UserStatus,
  VendorApplicationStatus,
  VendorOrderStatus,
} from '@prisma/client';
import type {
  AdminActionCenterItem,
  AdminDashboardFinancialMetrics,
  AdminDashboardSummary,
  PublicUser,
} from '@revendo/contracts';
import { PrismaService } from '../database/prisma.service';

@Injectable()
export class AdminDashboardService {
  constructor(private readonly prisma: PrismaService) {}

  private canReadFinance(user: PublicUser): boolean {
    if (user.adminPermissionScope !== 'SCOPED') return true;
    return (user.adminPermissions ?? []).includes('ADMIN_FINANCE_READ');
  }

  async getDashboardSummary(user: PublicUser): Promise<AdminDashboardSummary> {
    const [
      totalBuyers,
      approvedVendors,
      suspendedVendors,
      pendingVendorApplications,
      activeShops,
      suspendedShops,
      publishedOffers,
      pendingOffers,
      draftOffers,
      pendingMedia,
      activeOrders,
      ordersAwaitingVendorAction,
      openFulfillmentExceptions,
      openReturns,
      openDisputes,
      unreadOperationalAlerts,
      failedJobs,
      deadLetterOutboxEvents,
    ] = await Promise.all([
      this.prisma.user.count({ where: { role: UserRole.USER, status: UserStatus.ACTIVE } }),
      this.prisma.sellerProfile.count({ where: { status: SellerStatus.APPROVED } }),
      this.prisma.sellerProfile.count({ where: { status: SellerStatus.SUSPENDED } }),
      this.prisma.vendorApplication.count({
        where: { status: VendorApplicationStatus.PENDING_REVIEW },
      }),
      this.prisma.shop.count({ where: { status: ShopStatus.ACTIVE } }),
      this.prisma.shop.count({ where: { status: ShopStatus.SUSPENDED } }),
      this.prisma.productOffer.count({ where: { status: ProductOfferStatus.ACTIVE } }),
      this.prisma.productOffer.count({ where: { status: ProductOfferStatus.PENDING_REVIEW } }),
      this.prisma.productOffer.count({ where: { status: ProductOfferStatus.DRAFT } }),
      this.prisma.mediaAsset.count({
        where: { moderationStatus: MediaModerationStatus.PENDING_REVIEW },
      }),
      this.prisma.vendorOrder.count({
        where: {
          status: {
            in: [
              VendorOrderStatus.AWAITING_PAYMENT,
              VendorOrderStatus.PAYMENT_PENDING,
              VendorOrderStatus.PAID,
              VendorOrderStatus.PROCESSING,
              VendorOrderStatus.DISPUTED,
            ],
          },
        },
      }),
      this.prisma.vendorOrder.count({
        where: {
          status: { in: [VendorOrderStatus.PAID, VendorOrderStatus.PROCESSING] },
        },
      }),
      this.prisma.fulfillmentException.count({
        where: {
          status: {
            in: [FulfillmentExceptionStatus.OPEN, FulfillmentExceptionStatus.IN_REVIEW],
          },
        },
      }),
      this.prisma.returnRequest.count({
        where: {
          status: {
            in: [
              ReturnRequestStatus.SUBMITTED,
              ReturnRequestStatus.UNDER_REVIEW,
              ReturnRequestStatus.INFO_REQUESTED,
              ReturnRequestStatus.AWAITING_DISPATCH,
              ReturnRequestStatus.IN_TRANSIT,
              ReturnRequestStatus.RECEIVED,
              ReturnRequestStatus.INSPECTION_PENDING,
            ],
          },
        },
      }),
      this.prisma.dispute.count({
        where: {
          status: {
            in: [
              DisputeStatus.OPEN,
              DisputeStatus.UNDER_REVIEW,
              DisputeStatus.EVIDENCE_REQUESTED,
              DisputeStatus.INVESTIGATION,
              DisputeStatus.ESCALATED,
            ],
          },
        },
      }),
      this.prisma.operationalAlert.count({
        where: { status: OperationalAlertStatus.OPEN },
      }),
      this.prisma.jobExecution.count({
        where: { status: { in: [JobExecutionStatus.FAILED, JobExecutionStatus.DEAD_LETTER] } },
      }),
      this.prisma.outboxEvent.count({
        where: { status: OutboxEventStatus.DEAD_LETTER },
      }),
    ]);

    let finance: AdminDashboardFinancialMetrics | null = null;

    if (this.canReadFinance(user)) {
      const [
        gmvAgg,
        capturedAgg,
        refundAgg,
        payableAgg,
        settledAgg,
        outstandingPayoutAgg,
        outstandingPaymentReconciliations,
        outstandingRefundReconciliations,
        outstandingLedgerReconciliations,
        activeFinancialHolds,
        pendingSettlementBatches,
      ] = await Promise.all([
        this.prisma.vendorOrder.aggregate({
          where: {
            status: {
              in: [VendorOrderStatus.PAID, VendorOrderStatus.PROCESSING, VendorOrderStatus.COMPLETED],
            },
          },
          _sum: {
            merchandiseSubtotalMinor: true,
            commissionTotalMinor: true,
            vendorProceedsTotalMinor: true,
          },
        }),
        this.prisma.paymentIntent.aggregate({
          where: { status: PaymentIntentStatus.SUCCEEDED },
          _sum: { amountMinor: true },
          _count: { _all: true },
        }),
        this.prisma.refund.aggregate({
          where: {
            status: {
              in: [RefundStatus.AUTHORIZED, RefundStatus.PROCESSING, RefundStatus.SUCCEEDED],
            },
          },
          _sum: { totalAmountMinor: true },
          _count: true,
        }),
        this.prisma.vendorOrder.aggregate({
          where: {
            status: {
              in: [VendorOrderStatus.PAID, VendorOrderStatus.PROCESSING, VendorOrderStatus.COMPLETED],
            },
          },
          _sum: { vendorProceedsTotalMinor: true },
        }),
        this.prisma.vendorSettlement.aggregate({
          where: { status: SettlementStatus.PAID },
          _sum: { netPayableMinor: true },
        }),
        this.prisma.payoutInstruction.aggregate({
          where: {
            status: {
              in: [
                PayoutInstructionStatus.CREATED,
                PayoutInstructionStatus.SUBMITTED,
                PayoutInstructionStatus.REQUIRES_RECONCILIATION,
              ],
            },
          },
          _sum: { amountMinor: true },
        }),
        this.prisma.paymentReconciliationRecord.count({
          where: { status: { not: PaymentReconciliationStatus.RESOLVED } },
        }),
        this.prisma.refundReconciliationRecord.count({
          where: { resolvedAt: null },
        }),
        this.prisma.financialReconciliationRecord.count({
          where: {
            status: {
              in: [
                FinancialReconciliationStatus.MISMATCH,
                FinancialReconciliationStatus.RECONCILIATION_REQUIRED,
                FinancialReconciliationStatus.MANUAL_REVIEW_REQUIRED,
              ],
            },
          },
        }),
        this.prisma.financialHold.count({
          where: { status: FinancialHoldStatus.ACTIVE },
        }),
        this.prisma.vendorSettlement.count({
          where: {
            status: {
              in: [SettlementStatus.CALCULATED, SettlementStatus.PENDING_APPROVAL],
            },
          },
        }),
      ]);

      finance = {
        currency: 'KES',
        grossMerchandiseValueMinor: (gmvAgg._sum.merchandiseSubtotalMinor ?? 0n).toString(),
        capturedPaymentsMinor: (capturedAgg._sum.amountMinor ?? 0n).toString(),
        capturedPaymentsCount: capturedAgg._count._all,
        authorizedOrExecutedRefundsMinor: (refundAgg._sum.totalAmountMinor ?? 0n).toString(),
        refundCount: refundAgg._count,
        marketplaceCommissionMinor: (gmvAgg._sum.commissionTotalMinor ?? 0n).toString(),
        vendorPayableMinor: (payableAgg._sum.vendorProceedsTotalMinor ?? 0n).toString(),
        settledAmountMinor: (settledAgg._sum.netPayableMinor ?? 0n).toString(),
        outstandingPayoutInstructionsMinor: (
          outstandingPayoutAgg._sum.amountMinor ?? 0n
        ).toString(),
        outstandingPaymentReconciliations,
        outstandingRefundReconciliations,
        outstandingLedgerReconciliations,
        activeFinancialHolds,
        pendingSettlementBatches,
        liveOperationsEnabled: {
          paymentsLive: process.env.PAYMENTS_LIVE_ENABLED === 'true',
          refundsLive: process.env.REFUNDS_LIVE_ENABLED === 'true',
          payoutsLive: process.env.PAYOUTS_LIVE_ENABLED === 'true',
        },
      };
    }

    const actionCenter: AdminActionCenterItem[] = [
      {
        key: 'vendor_applications',
        label: 'Vendor applications awaiting review',
        count: pendingVendorApplications,
        href: '/admin/vendors/applications?status=PENDING_REVIEW',
        severity: pendingVendorApplications > 0 ? 'warning' : 'info',
      },
      {
        key: 'pending_offers',
        label: 'Offers awaiting moderation',
        count: pendingOffers,
        href: '/admin/offers?status=PENDING_REVIEW',
        severity: pendingOffers > 0 ? 'warning' : 'info',
      },
      {
        key: 'suspended_shops',
        label: 'Suspended shops under review',
        count: suspendedShops,
        href: '/admin/shops?status=SUSPENDED',
        severity: suspendedShops > 0 ? 'warning' : 'info',
      },
      {
        key: 'fulfillment_exceptions',
        label: 'Open fulfillment exceptions',
        count: openFulfillmentExceptions,
        href: '/admin/fulfillments',
        severity: openFulfillmentExceptions > 0 ? 'danger' : 'info',
      },
      {
        key: 'open_disputes',
        label: 'Open buyer/vendor disputes',
        count: openDisputes,
        href: '/admin/returns',
        severity: openDisputes > 0 ? 'danger' : 'info',
      },
      {
        key: 'open_returns',
        label: 'Active return requests',
        count: openReturns,
        href: '/admin/returns',
        severity: openReturns > 0 ? 'warning' : 'info',
      },
      ...(finance
        ? [
            {
              key: 'payment_reconciliations',
              label: 'Payment reconciliation mismatches',
              count: finance.outstandingPaymentReconciliations,
              href: '/admin/payments',
              severity: (finance.outstandingPaymentReconciliations > 0 ? 'danger' : 'info') as
                | 'danger'
                | 'info',
            },
            {
              key: 'refund_reconciliations',
              label: 'Refund reconciliation mismatches',
              count: finance.outstandingRefundReconciliations,
              href: '/admin/returns',
              severity: (finance.outstandingRefundReconciliations > 0 ? 'danger' : 'info') as
                | 'danger'
                | 'info',
            },
            {
              key: 'financial_holds',
              label: 'Active financial holds',
              count: finance.activeFinancialHolds,
              href: '/admin/finance',
              severity: (finance.activeFinancialHolds > 0 ? 'warning' : 'info') as
                | 'warning'
                | 'info',
            },
          ]
        : []),
      {
        key: 'failed_jobs',
        label: 'Failed / dead-letter background jobs',
        count: failedJobs + deadLetterOutboxEvents,
        href: '/admin/operations',
        severity: failedJobs + deadLetterOutboxEvents > 0 ? 'danger' : 'info',
      },
      {
        key: 'operational_alerts',
        label: 'Open operational alerts',
        count: unreadOperationalAlerts,
        href: '/admin/operations',
        severity: unreadOperationalAlerts > 0 ? 'warning' : 'info',
      },
    ];

    return {
      platform: {
        totalBuyers,
        approvedVendors,
        suspendedVendors,
        pendingVendorApplications,
        activeShops,
        suspendedShops,
        publishedOffers,
        pendingOffers,
        draftOffers,
        pendingMedia,
        activeOrders,
        ordersAwaitingVendorAction,
        openFulfillmentExceptions,
        openReturns,
        openDisputes,
        unreadOperationalAlerts,
        failedJobs,
        deadLetterOutboxEvents,
      },
      finance,
      actionCenter,
      generatedAt: new Date().toISOString(),
    };
  }
}

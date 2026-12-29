import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import {
  OperationalAlertSeverity,
  OperationalAlertStatus,
  PaymentIntentStatus,
  PaymentReconciliationStatus,
  PayoutInstructionStatus,
  RefundStatus,
  SettlementStatus,
} from '@prisma/client';
import type { Job } from 'bullmq';
import { getCorrelationId } from '../common/logging/correlation.context';
import { logStructured } from '../common/logging/structured-logger';
import { APP_ENV } from '../config/app-config.module';
import { type AppEnv, resolveWorkersEnabled } from '../config/env';
import { PrismaService } from '../database/prisma.service';
import { FinancialReconciliationService } from '../finance/financial-reconciliation.service';
import { JobExecutionService } from '../jobs/job-execution.service';
import { NotificationsService } from '../notifications/notifications.service';
import { sanitizeRedisError } from '../queue/queue.constants';
import { QueueService } from '../queue/queue.service';

export type ReconciliationRunType =
  | 'PAYMENT'
  | 'REFUND'
  | 'SETTLEMENT';

export interface ReconciliationExecutionResult {
  runId: string;
  runType: ReconciliationRunType;
  status: 'COMPLETED' | 'FAILED';
  processedCount: number;
  discrepancyCount: number;
  alertCount: number;
}

@Injectable()
export class ReconciliationOrchestratorService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ReconciliationOrchestratorService.name);
  private timers: Array<ReturnType<typeof setInterval>> = [];

  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_ENV) private readonly env: AppEnv,
    private readonly queueService: QueueService,
    private readonly jobExecutionService: JobExecutionService,
    private readonly financialReconciliation: FinancialReconciliationService,
    private readonly notificationsService: NotificationsService,
  ) {}

  onModuleInit(): void {
    this.queueService.registerWorker('payment-reconciliation', async (job: Job) => {
      return this.jobExecutionService.executeIdempotently(
        {
          jobKey: job.id ?? `payment-recon-${Date.now()}`,
          queueName: 'payment-reconciliation',
          jobName: job.name,
          correlationId: (job.data as { correlationId?: string })?.correlationId ?? null,
        },
        async () => {
          const res = await this.runPaymentReconciliation('SCHEDULE');
          return { ...res };
        },
      );
    });

    this.queueService.registerWorker('refund-reconciliation', async (job: Job) => {
      return this.jobExecutionService.executeIdempotently(
        {
          jobKey: job.id ?? `refund-recon-${Date.now()}`,
          queueName: 'refund-reconciliation',
          jobName: job.name,
          correlationId: (job.data as { correlationId?: string })?.correlationId ?? null,
        },
        async () => {
          const res = await this.runRefundReconciliation('SCHEDULE');
          return { ...res };
        },
      );
    });

    this.queueService.registerWorker('settlement-reconciliation', async (job: Job) => {
      return this.jobExecutionService.executeIdempotently(
        {
          jobKey: job.id ?? `settlement-recon-${Date.now()}`,
          queueName: 'settlement-reconciliation',
          jobName: job.name,
          correlationId: (job.data as { correlationId?: string })?.correlationId ?? null,
        },
        async () => {
          const res = await this.runSettlementReconciliation('SCHEDULE');
          return { ...res };
        },
      );
    });

    if (resolveWorkersEnabled(this.env)) {
      this.startSchedules();
    }
  }

  private startSchedules(): void {
    const enqueueScheduled = (queueName: 'payment-reconciliation' | 'refund-reconciliation' | 'settlement-reconciliation', intervalMs: number) => {
      const bucket = () => Math.floor(Date.now() / intervalMs);
      const timer = setInterval(() => {
        void this.queueService.enqueue(
          queueName,
          `scheduled.${queueName}`,
          { triggeredAt: new Date().toISOString() },
          { jobId: `sched-${queueName}-${bucket()}` },
        );
      }, intervalMs);
      timer.unref?.();
      this.timers.push(timer);
    };

    enqueueScheduled('payment-reconciliation', this.env.RECONCILIATION_PAYMENT_INTERVAL_MS);
    enqueueScheduled('refund-reconciliation', this.env.RECONCILIATION_REFUND_INTERVAL_MS);
    enqueueScheduled('settlement-reconciliation', this.env.RECONCILIATION_SETTLEMENT_INTERVAL_MS);
  }

  async runPaymentReconciliation(
    triggeredBy: 'SCHEDULE' | 'ADMIN_MANUAL' = 'SCHEDULE',
    actorUserId?: string,
  ): Promise<ReconciliationExecutionResult> {
    const correlationId = getCorrelationId() ?? null;
    const run = await this.prisma.reconciliationRun.create({
      data: {
        runType: 'PAYMENT',
        status: 'RUNNING',
        triggeredBy,
        actorUserId: actorUserId ?? null,
        correlationId,
      },
    });

    try {
      const [openRecords, staleIntents, ledgerScan] = await Promise.all([
        this.prisma.paymentReconciliationRecord.findMany({
          where: { status: PaymentReconciliationStatus.OPEN },
          take: 50,
          select: { id: true, issueType: true, paymentIntentId: true },
        }),
        this.prisma.paymentIntent.findMany({
          where: {
            status: {
              in: [
                PaymentIntentStatus.PENDING,
                PaymentIntentStatus.REQUIRES_RECONCILIATION,
              ],
            },
          },
          take: 50,
          select: { id: true, intentNumber: true, status: true },
        }),
        this.financialReconciliation.detectLedgerDiscrepancies(actorUserId),
      ]);

      let alertCount = 0;
      for (const rec of openRecords) {
        await this.prisma.operationalAlert.upsert({
          where: { alertKey: `payment-recon:${rec.id}` },
          create: {
            alertKey: `payment-recon:${rec.id}`,
            category: 'RECONCILIATION',
            severity: OperationalAlertSeverity.WARNING,
            status: OperationalAlertStatus.OPEN,
            title: `Open payment reconciliation: ${rec.issueType}`,
            summary: `PaymentReconciliationRecord ${rec.id} requires review.`,
            entityType: 'PaymentReconciliationRecord',
            entityId: rec.id,
          },
          update: {},
        });
        alertCount++;
      }

      if (ledgerScan.discrepanciesDetected > 0) {
        await this.notificationsService.notifyAdmins({
          type: 'ADMIN_PAYMENT_RECONCILIATION_DISCREPANCY',
          title: `Payment ledger discrepancy detected (${ledgerScan.discrepanciesDetected})`,
          body: `Scheduled payment reconciliation detected ${ledgerScan.discrepanciesDetected} ledger posting discrepancies.`,
          entityType: 'FinancialReconciliationRecord',
          entityId: ledgerScan.recordIds[0] ?? 'SCAN',
          dedupeKey: `admin-pay-recon:${run.id}`,
        });
      }

      const discrepancyCount = openRecords.length + ledgerScan.discrepanciesDetected;
      const processedCount = staleIntents.length + openRecords.length;

      await this.prisma.reconciliationRun.update({
        where: { id: run.id },
        data: {
          status: 'COMPLETED',
          processedCount,
          discrepancyCount,
          alertCount,
          completedAt: new Date(),
        },
      });

      logStructured(this.logger, 'info', {
        event: 'reconciliation.payment.completed',
        module: 'ReconciliationOrchestratorService',
        correlationId,
        processedCount,
        discrepancyCount,
        alertCount,
      });

      return {
        runId: run.id,
        runType: 'PAYMENT',
        status: 'COMPLETED',
        processedCount,
        discrepancyCount,
        alertCount,
      };
    } catch (err) {
      const safeError = sanitizeRedisError(err).slice(0, 1000);
      await this.prisma.reconciliationRun.update({
        where: { id: run.id },
        data: {
          status: 'FAILED',
          errorMessage: safeError,
          completedAt: new Date(),
        },
      });
      throw err;
    }
  }

  async runRefundReconciliation(
    triggeredBy: 'SCHEDULE' | 'ADMIN_MANUAL' = 'SCHEDULE',
    actorUserId?: string,
  ): Promise<ReconciliationExecutionResult> {
    const correlationId = getCorrelationId() ?? null;
    const run = await this.prisma.reconciliationRun.create({
      data: {
        runType: 'REFUND',
        status: 'RUNNING',
        triggeredBy,
        actorUserId: actorUserId ?? null,
        correlationId,
      },
    });

    try {
      const [openRefundRecons, unresolvedRefunds] = await Promise.all([
        this.prisma.refundReconciliationRecord.findMany({
          where: { status: PaymentReconciliationStatus.OPEN },
          take: 50,
          select: { id: true, issueType: true, refundId: true },
        }),
        this.prisma.refund.findMany({
          where: {
            status: {
              in: [
                RefundStatus.PROCESSING,
                RefundStatus.FAILED,
                RefundStatus.RECONCILIATION_REQUIRED,
              ],
            },
          },
          take: 50,
          select: { id: true, refundNumber: true, status: true },
        }),
      ]);

      let alertCount = 0;
      for (const rec of openRefundRecons) {
        await this.prisma.operationalAlert.upsert({
          where: { alertKey: `refund-recon:${rec.id}` },
          create: {
            alertKey: `refund-recon:${rec.id}`,
            category: 'RECONCILIATION',
            severity: OperationalAlertSeverity.WARNING,
            status: OperationalAlertStatus.OPEN,
            title: `Open refund reconciliation: ${rec.issueType}`,
            summary: `RefundReconciliationRecord ${rec.id} for Refund ${rec.refundId} requires review.`,
            entityType: 'RefundReconciliationRecord',
            entityId: rec.id,
          },
          update: {},
        });
        alertCount++;
      }

      if (openRefundRecons.length > 0) {
        await this.notificationsService.notifyAdmins({
          type: 'ADMIN_REFUND_RECONCILIATION_DISCREPANCY',
          title: `Refund reconciliation discrepancies (${openRefundRecons.length})`,
          body: `Refund reconciliation found ${openRefundRecons.length} open discrepancy record(s) requiring review.`,
          entityType: 'RefundReconciliationRecord',
          entityId: openRefundRecons[0]?.id ?? 'SCAN',
          dedupeKey: `admin-refund-recon:${run.id}`,
        });
      }

      const discrepancyCount = openRefundRecons.length;
      const processedCount = openRefundRecons.length + unresolvedRefunds.length;

      await this.prisma.reconciliationRun.update({
        where: { id: run.id },
        data: {
          status: 'COMPLETED',
          processedCount,
          discrepancyCount,
          alertCount,
          completedAt: new Date(),
        },
      });

      return {
        runId: run.id,
        runType: 'REFUND',
        status: 'COMPLETED',
        processedCount,
        discrepancyCount,
        alertCount,
      };
    } catch (err) {
      const safeError = sanitizeRedisError(err).slice(0, 1000);
      await this.prisma.reconciliationRun.update({
        where: { id: run.id },
        data: {
          status: 'FAILED',
          errorMessage: safeError,
          completedAt: new Date(),
        },
      });
      throw err;
    }
  }

  async runSettlementReconciliation(
    triggeredBy: 'SCHEDULE' | 'ADMIN_MANUAL' = 'SCHEDULE',
    actorUserId?: string,
  ): Promise<ReconciliationExecutionResult> {
    const correlationId = getCorrelationId() ?? null;
    const run = await this.prisma.reconciliationRun.create({
      data: {
        runType: 'SETTLEMENT',
        status: 'RUNNING',
        triggeredBy,
        actorUserId: actorUserId ?? null,
        correlationId,
      },
    });

    try {
      const [approvedSettlements, failedPayouts] = await Promise.all([
        this.prisma.vendorSettlement.findMany({
          where: { status: SettlementStatus.APPROVED },
          take: 50,
          include: {
            payoutInstructions: {
              select: { id: true, status: true, isSimulated: true },
            },
          },
        }),
        this.prisma.payoutInstruction.findMany({
          where: { status: PayoutInstructionStatus.FAILED },
          take: 50,
          select: { id: true, instructionRef: true, settlementId: true },
        }),
      ]);

      let discrepancyCount = 0;
      let alertCount = 0;

      for (const failed of failedPayouts) {
        discrepancyCount++;
        await this.prisma.operationalAlert.upsert({
          where: { alertKey: `settlement-payout-failed:${failed.id}` },
          create: {
            alertKey: `settlement-payout-failed:${failed.id}`,
            category: 'RECONCILIATION',
            severity: OperationalAlertSeverity.WARNING,
            status: OperationalAlertStatus.OPEN,
            title: `Failed payout instruction: ${failed.instructionRef}`,
            summary: `PayoutInstruction ${failed.instructionRef} for settlement ${failed.settlementId} is in FAILED state.`,
            entityType: 'PayoutInstruction',
            entityId: failed.id,
          },
          update: {},
        });
        alertCount++;
      }

      if (discrepancyCount > 0) {
        await this.notificationsService.notifyAdmins({
          type: 'ADMIN_SETTLEMENT_RECONCILIATION_DISCREPANCY',
          title: `Settlement reconciliation discrepancies (${discrepancyCount})`,
          body: `Settlement reconciliation detected ${discrepancyCount} payout instruction discrepancy(ies).`,
          entityType: 'PayoutInstruction',
          entityId: failedPayouts[0]?.id ?? 'SCAN',
          dedupeKey: `admin-settlement-recon:${run.id}`,
        });
      }

      const processedCount = approvedSettlements.length + failedPayouts.length;

      await this.prisma.reconciliationRun.update({
        where: { id: run.id },
        data: {
          status: 'COMPLETED',
          processedCount,
          discrepancyCount,
          alertCount,
          completedAt: new Date(),
        },
      });

      return {
        runId: run.id,
        runType: 'SETTLEMENT',
        status: 'COMPLETED',
        processedCount,
        discrepancyCount,
        alertCount,
      };
    } catch (err) {
      const safeError = sanitizeRedisError(err).slice(0, 1000);
      await this.prisma.reconciliationRun.update({
        where: { id: run.id },
        data: {
          status: 'FAILED',
          errorMessage: safeError,
          completedAt: new Date(),
        },
      });
      throw err;
    }
  }

  onModuleDestroy(): void {
    for (const timer of this.timers) {
      clearInterval(timer);
    }
    this.timers = [];
  }
}

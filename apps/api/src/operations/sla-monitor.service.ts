import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import {
  DisputeStatus,
  FulfillmentStatus,
  OperationalAlertSeverity,
  OperationalAlertStatus,
  ReturnRequestStatus,
} from '@prisma/client';
import type { SlaPolicySummary } from '@revendo/contracts';
import type { Job } from 'bullmq';
import { getCorrelationId } from '../common/logging/correlation.context';
import { logStructured } from '../common/logging/structured-logger';
import { APP_ENV } from '../config/app-config.module';
import type { AppEnv } from '../config/env';
import { PrismaService } from '../database/prisma.service';
import { JobExecutionService } from '../jobs/job-execution.service';
import { QueueService } from '../queue/queue.service';

export interface SlaMonitorRunResult {
  runId: string;
  runType: 'FULFILLMENT_SLA' | 'RETURN_SLA' | 'DISPUTE_SLA';
  status: 'COMPLETED' | 'UNCONFIGURED';
  policyState: 'CONFIGURED' | 'UNCONFIGURED';
  scannedCount: number;
  alertCount: number;
}

@Injectable()
export class SlaMonitorService implements OnModuleInit {
  private readonly logger = new Logger(SlaMonitorService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_ENV) private readonly env: AppEnv,
    private readonly queueService: QueueService,
    private readonly jobExecutionService: JobExecutionService,
  ) {}

  onModuleInit(): void {
    this.queueService.registerWorker('fulfillment-monitoring', async (job: Job) => {
      return this.jobExecutionService.executeIdempotently(
        {
          jobKey: job.id ?? `fulfillment-sla-${Date.now()}`,
          queueName: 'fulfillment-monitoring',
          jobName: job.name,
          correlationId: (job.data as { correlationId?: string })?.correlationId ?? null,
        },
        async () => {
          const res = await this.runFulfillmentMonitoring('SCHEDULE');
          return { ...res };
        },
      );
    });

    this.queueService.registerWorker('return-monitoring', async (job: Job) => {
      return this.jobExecutionService.executeIdempotently(
        {
          jobKey: job.id ?? `return-sla-${Date.now()}`,
          queueName: 'return-monitoring',
          jobName: job.name,
          correlationId: (job.data as { correlationId?: string })?.correlationId ?? null,
        },
        async () => {
          const res = await this.runReturnMonitoring('SCHEDULE');
          return { ...res };
        },
      );
    });

    this.queueService.registerWorker('dispute-monitoring', async (job: Job) => {
      return this.jobExecutionService.executeIdempotently(
        {
          jobKey: job.id ?? `dispute-sla-${Date.now()}`,
          queueName: 'dispute-monitoring',
          jobName: job.name,
          correlationId: (job.data as { correlationId?: string })?.correlationId ?? null,
        },
        async () => {
          const res = await this.runDisputeMonitoring('SCHEDULE');
          return { ...res };
        },
      );
    });
  }

  getSlaPolicies(): SlaPolicySummary[] {
    return [
      {
        key: 'SLA_FULFILLMENT_PREP_HOURS',
        domain: 'FULFILLMENT',
        meaning: 'Maximum hours for vendor to prepare an order before alerting',
        owner: 'JB Mercantile Operations (Owner Decision Pending)',
        state: this.env.SLA_FULFILLMENT_PREP_HOURS ? 'CONFIGURED' : 'UNCONFIGURED',
        thresholdHours: this.env.SLA_FULFILLMENT_PREP_HOURS ?? null,
        requiresOwnerDecision: true,
      },
      {
        key: 'SLA_FULFILLMENT_DELIVERY_HOURS',
        domain: 'FULFILLMENT',
        meaning: 'Maximum hours in transit/ready-for-pickup before alerting',
        owner: 'JB Mercantile Operations (Owner Decision Pending)',
        state: this.env.SLA_FULFILLMENT_DELIVERY_HOURS ? 'CONFIGURED' : 'UNCONFIGURED',
        thresholdHours: this.env.SLA_FULFILLMENT_DELIVERY_HOURS ?? null,
        requiresOwnerDecision: true,
      },
      {
        key: 'SLA_RETURN_INSPECTION_HOURS',
        domain: 'RETURN',
        meaning: 'Maximum hours for return request review/inspection before alerting',
        owner: 'JB Mercantile Returns & Quality (Owner Decision Pending)',
        state: this.env.SLA_RETURN_INSPECTION_HOURS ? 'CONFIGURED' : 'UNCONFIGURED',
        thresholdHours: this.env.SLA_RETURN_INSPECTION_HOURS ?? null,
        requiresOwnerDecision: true,
      },
      {
        key: 'SLA_DISPUTE_RESPONSE_HOURS',
        domain: 'DISPUTE',
        meaning: 'Maximum hours for open dispute response before alerting',
        owner: 'JB Mercantile Compliance & Disputes (Owner Decision Pending)',
        state: this.env.SLA_DISPUTE_RESPONSE_HOURS ? 'CONFIGURED' : 'UNCONFIGURED',
        thresholdHours: this.env.SLA_DISPUTE_RESPONSE_HOURS ?? null,
        requiresOwnerDecision: true,
      },
    ];
  }

  async runFulfillmentMonitoring(
    triggeredBy: 'SCHEDULE' | 'ADMIN_MANUAL' = 'SCHEDULE',
    actorUserId?: string,
  ): Promise<SlaMonitorRunResult> {
    const prepHours = this.env.SLA_FULFILLMENT_PREP_HOURS;
    const deliveryHours = this.env.SLA_FULFILLMENT_DELIVERY_HOURS;
    const correlationId = getCorrelationId() ?? null;

    if (!prepHours && !deliveryHours) {
      const run = await this.prisma.reconciliationRun.create({
        data: {
          runType: 'FULFILLMENT_SLA',
          status: 'UNCONFIGURED',
          triggeredBy,
          actorUserId: actorUserId ?? null,
          correlationId,
          summary: { policyState: 'UNCONFIGURED', reason: 'Fulfillment SLA thresholds not configured' },
          completedAt: new Date(),
        },
      });
      return {
        runId: run.id,
        runType: 'FULFILLMENT_SLA',
        status: 'UNCONFIGURED',
        policyState: 'UNCONFIGURED',
        scannedCount: 0,
        alertCount: 0,
      };
    }

    const now = new Date();
    const candidates = await this.prisma.fulfillment.findMany({
      where: {
        status: {
          in: [
            FulfillmentStatus.PENDING,
            FulfillmentStatus.PREPARING,
            FulfillmentStatus.READY_FOR_HANDOVER,
            FulfillmentStatus.IN_TRANSIT,
            FulfillmentStatus.OUT_FOR_DELIVERY,
            FulfillmentStatus.READY_FOR_PICKUP,
            FulfillmentStatus.EXCEPTION,
          ],
        },
      },
      take: 100,
      orderBy: { updatedAt: 'asc' },
      select: { id: true, vendorOrderId: true, status: true, updatedAt: true },
    });

    let alertCount = 0;
    for (const f of candidates) {
      const isPrepPhase =
        f.status === FulfillmentStatus.PENDING ||
        f.status === FulfillmentStatus.PREPARING ||
        f.status === FulfillmentStatus.READY_FOR_HANDOVER;
      const thresholdHours = isPrepPhase ? prepHours : deliveryHours;
      if (!thresholdHours && f.status !== FulfillmentStatus.EXCEPTION) continue;

      const overdue =
        f.status === FulfillmentStatus.EXCEPTION ||
        (thresholdHours !== undefined &&
          now.getTime() - f.updatedAt.getTime() > thresholdHours * 3_600_000);

      if (overdue) {
        await this.prisma.operationalAlert.upsert({
          where: { alertKey: `fulfillment-sla:${f.id}:${f.status}` },
          create: {
            alertKey: `fulfillment-sla:${f.id}:${f.status}`,
            category: 'FULFILLMENT_SLA',
            severity:
              f.status === FulfillmentStatus.EXCEPTION
                ? OperationalAlertSeverity.CRITICAL
                : OperationalAlertSeverity.WARNING,
            status: OperationalAlertStatus.OPEN,
            title: `Fulfillment ${f.status} requires attention`,
            summary: `Fulfillment ${f.id} (VendorOrder ${f.vendorOrderId}) has been in ${f.status} since ${f.updatedAt.toISOString()}.`,
            entityType: 'Fulfillment',
            entityId: f.id,
          },
          update: {
            summary: `Fulfillment ${f.id} (VendorOrder ${f.vendorOrderId}) has been in ${f.status} since ${f.updatedAt.toISOString()}.`,
          },
        });
        alertCount++;
      }
    }

    const run = await this.prisma.reconciliationRun.create({
      data: {
        runType: 'FULFILLMENT_SLA',
        status: 'COMPLETED',
        triggeredBy,
        actorUserId: actorUserId ?? null,
        correlationId,
        processedCount: candidates.length,
        alertCount,
        completedAt: new Date(),
      },
    });

    logStructured(this.logger, 'info', {
      event: 'sla.fulfillment.completed',
      module: 'SlaMonitorService',
      correlationId,
      scannedCount: candidates.length,
      alertCount,
    });

    return {
      runId: run.id,
      runType: 'FULFILLMENT_SLA',
      status: 'COMPLETED',
      policyState: 'CONFIGURED',
      scannedCount: candidates.length,
      alertCount,
    };
  }

  async runReturnMonitoring(
    triggeredBy: 'SCHEDULE' | 'ADMIN_MANUAL' = 'SCHEDULE',
    actorUserId?: string,
  ): Promise<SlaMonitorRunResult> {
    const thresholdHours = this.env.SLA_RETURN_INSPECTION_HOURS;
    const correlationId = getCorrelationId() ?? null;

    if (!thresholdHours) {
      const run = await this.prisma.reconciliationRun.create({
        data: {
          runType: 'RETURN_SLA',
          status: 'UNCONFIGURED',
          triggeredBy,
          actorUserId: actorUserId ?? null,
          correlationId,
          summary: { policyState: 'UNCONFIGURED', reason: 'SLA_RETURN_INSPECTION_HOURS not configured' },
          completedAt: new Date(),
        },
      });
      return {
        runId: run.id,
        runType: 'RETURN_SLA',
        status: 'UNCONFIGURED',
        policyState: 'UNCONFIGURED',
        scannedCount: 0,
        alertCount: 0,
      };
    }

    const cutoff = new Date(Date.now() - thresholdHours * 3_600_000);
    const stalled = await this.prisma.returnRequest.findMany({
      where: {
        status: {
          in: [
            ReturnRequestStatus.SUBMITTED,
            ReturnRequestStatus.UNDER_REVIEW,
            ReturnRequestStatus.RECEIVED,
          ],
        },
        updatedAt: { lt: cutoff },
      },
      take: 100,
      select: { id: true, returnNumber: true, status: true, updatedAt: true },
    });

    for (const r of stalled) {
      await this.prisma.operationalAlert.upsert({
        where: { alertKey: `return-sla:${r.id}:${r.status}` },
        create: {
          alertKey: `return-sla:${r.id}:${r.status}`,
          category: 'RETURN_SLA',
          severity: OperationalAlertSeverity.WARNING,
          status: OperationalAlertStatus.OPEN,
          title: `Return ${r.returnNumber} exceeds ${thresholdHours}h SLA`,
          summary: `ReturnRequest ${r.returnNumber} has remained in ${r.status} since ${r.updatedAt.toISOString()}.`,
          entityType: 'ReturnRequest',
          entityId: r.id,
        },
        update: {},
      });
    }

    const run = await this.prisma.reconciliationRun.create({
      data: {
        runType: 'RETURN_SLA',
        status: 'COMPLETED',
        triggeredBy,
        actorUserId: actorUserId ?? null,
        correlationId,
        processedCount: stalled.length,
        alertCount: stalled.length,
        completedAt: new Date(),
      },
    });

    return {
      runId: run.id,
      runType: 'RETURN_SLA',
      status: 'COMPLETED',
      policyState: 'CONFIGURED',
      scannedCount: stalled.length,
      alertCount: stalled.length,
    };
  }

  async runDisputeMonitoring(
    triggeredBy: 'SCHEDULE' | 'ADMIN_MANUAL' = 'SCHEDULE',
    actorUserId?: string,
  ): Promise<SlaMonitorRunResult> {
    const thresholdHours = this.env.SLA_DISPUTE_RESPONSE_HOURS;
    const correlationId = getCorrelationId() ?? null;

    if (!thresholdHours) {
      const run = await this.prisma.reconciliationRun.create({
        data: {
          runType: 'DISPUTE_SLA',
          status: 'UNCONFIGURED',
          triggeredBy,
          actorUserId: actorUserId ?? null,
          correlationId,
          summary: { policyState: 'UNCONFIGURED', reason: 'SLA_DISPUTE_RESPONSE_HOURS not configured' },
          completedAt: new Date(),
        },
      });
      return {
        runId: run.id,
        runType: 'DISPUTE_SLA',
        status: 'UNCONFIGURED',
        policyState: 'UNCONFIGURED',
        scannedCount: 0,
        alertCount: 0,
      };
    }

    const cutoff = new Date(Date.now() - thresholdHours * 3_600_000);
    const stalled = await this.prisma.dispute.findMany({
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
        updatedAt: { lt: cutoff },
      },
      take: 100,
      select: { id: true, disputeNumber: true, status: true, updatedAt: true },
    });

    for (const d of stalled) {
      await this.prisma.operationalAlert.upsert({
        where: { alertKey: `dispute-sla:${d.id}:${d.status}` },
        create: {
          alertKey: `dispute-sla:${d.id}:${d.status}`,
          category: 'DISPUTE_SLA',
          severity: OperationalAlertSeverity.WARNING,
          status: OperationalAlertStatus.OPEN,
          title: `Dispute ${d.disputeNumber} exceeds ${thresholdHours}h SLA`,
          summary: `Dispute ${d.disputeNumber} has remained in ${d.status} since ${d.updatedAt.toISOString()}.`,
          entityType: 'Dispute',
          entityId: d.id,
        },
        update: {},
      });
    }

    const run = await this.prisma.reconciliationRun.create({
      data: {
        runType: 'DISPUTE_SLA',
        status: 'COMPLETED',
        triggeredBy,
        actorUserId: actorUserId ?? null,
        correlationId,
        processedCount: stalled.length,
        alertCount: stalled.length,
        completedAt: new Date(),
      },
    });

    return {
      runId: run.id,
      runType: 'DISPUTE_SLA',
      status: 'COMPLETED',
      policyState: 'CONFIGURED',
      scannedCount: stalled.length,
      alertCount: stalled.length,
    };
  }
}

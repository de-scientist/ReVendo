import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  JobExecutionStatus,
  OperationalAlertSeverity,
  OperationalAlertStatus,
  OutboxEventStatus,
  Prisma,
} from '@prisma/client';
import {
  type AdminOperationalAlertItem,
  type AdminOperationalAlertListResponse,
  type OperationalHealthResponse,
  PaginationInputSchema,
  type QueueName,
} from '@revendo/contracts';
import { PrismaService } from '../database/prisma.service';
import { JobExecutionService } from '../jobs/job-execution.service';
import { OutboxService } from '../outbox/outbox.service';
import { QueueService } from '../queue/queue.service';
import { RedisService } from '../queue/redis.service';
import { ReconciliationOrchestratorService } from './reconciliation-orchestrator.service';
import { SlaMonitorService } from './sla-monitor.service';

@Injectable()
export class OperationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redisService: RedisService,
    private readonly queueService: QueueService,
    private readonly outboxService: OutboxService,
    private readonly jobExecutionService: JobExecutionService,
    private readonly reconciliationOrchestrator: ReconciliationOrchestratorService,
    private readonly slaMonitor: SlaMonitorService,
  ) {}

  async getOperationalHealth(): Promise<OperationalHealthResponse> {
    let postgresStatus: 'ok' | 'error' = 'error';
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      postgresStatus = 'ok';
    } catch {
      postgresStatus = 'error';
    }

    const [redisPing, queues, outbox, recentRuns, openAlertsCount] = await Promise.all([
      this.redisService.ping(),
      this.queueService.getQueueMetrics(),
      this.outboxService.getMetrics(),
      this.prisma.reconciliationRun.findMany({
        orderBy: { startedAt: 'desc' },
        take: 10,
      }),
      this.prisma.operationalAlert.count({
        where: { status: OperationalAlertStatus.OPEN },
      }),
    ]);

    const workersStatus: 'active' | 'inactive' | 'degraded' =
      redisPing.status !== 'ok'
        ? 'degraded'
        : this.queueService.hasActiveWorkers()
          ? 'active'
          : 'inactive';

    return {
      timestamp: new Date().toISOString(),
      dependencies: {
        postgres: postgresStatus,
        redis: redisPing.status,
        workers: workersStatus,
      },
      queues,
      outbox,
      recentReconciliations: recentRuns.map((r) => ({
        id: r.id,
        runType: r.runType,
        status: r.status,
        triggeredBy: r.triggeredBy,
        processedCount: r.processedCount,
        discrepancyCount: r.discrepancyCount,
        alertCount: r.alertCount,
        errorMessage: r.errorMessage,
        startedAt: r.startedAt.toISOString(),
        completedAt: r.completedAt?.toISOString() ?? null,
      })),
      openAlertsCount,
      slaPolicies: this.slaMonitor.getSlaPolicies(),
    };
  }

  async listOutboxEvents(queryInput: unknown) {
    const parsed = PaginationInputSchema.safeParse(queryInput ?? {});
    if (!parsed.success) {
      throw new BadRequestException('Invalid pagination query');
    }
    const raw = (queryInput ?? {}) as Record<string, unknown>;
    const status =
      typeof raw.status === 'string' && raw.status.trim()
        ? (raw.status.trim() as OutboxEventStatus)
        : undefined;
    const queueName =
      typeof raw.queueName === 'string' && raw.queueName.trim()
        ? raw.queueName.trim()
        : undefined;

    return this.outboxService.listEvents({
      ...parsed.data,
      status,
      queueName,
    });
  }

  async requeueOutboxEvent(
    eventId: string,
    adminUserId: string,
    requestMeta?: { ip?: string; userAgent?: string },
  ) {
    return this.outboxService.requeueEvent(eventId, adminUserId, requestMeta);
  }

  async listJobExecutions(queryInput: unknown) {
    const parsed = PaginationInputSchema.safeParse(queryInput ?? {});
    if (!parsed.success) {
      throw new BadRequestException('Invalid pagination query');
    }
    const raw = (queryInput ?? {}) as Record<string, unknown>;
    const status =
      typeof raw.status === 'string' && raw.status.trim()
        ? (raw.status.trim() as JobExecutionStatus)
        : undefined;
    const queueName =
      typeof raw.queueName === 'string' && raw.queueName.trim()
        ? raw.queueName.trim()
        : undefined;

    return this.jobExecutionService.listJobExecutions({
      ...parsed.data,
      status,
      queueName,
    });
  }

  async retryJobExecution(
    jobId: string,
    adminUserId: string,
    requestMeta?: { ip?: string; userAgent?: string },
  ) {
    const updated = await this.jobExecutionService.markForRetry(jobId, adminUserId, requestMeta);
    const outbox = updated.outboxEventId
      ? await this.prisma.outboxEvent.findUnique({
          where: { id: updated.outboxEventId },
        })
      : null;

    if (outbox && (outbox.status === 'FAILED' || outbox.status === 'DEAD_LETTER')) {
      await this.outboxService.requeueEvent(outbox.id, adminUserId, requestMeta);
      return updated;
    }

    const queue = this.queueService.getQueue(updated.queueName as QueueName);
    if (queue) {
      const bullJob = await queue.getJob(updated.jobKey).catch(() => null);
      if (bullJob && (await bullJob.isFailed())) {
        await bullJob.retry('failed');
        return updated;
      }
      if (outbox) {
        await this.queueService.enqueue(
          updated.queueName as QueueName,
          outbox.eventType,
          {
            outboxEventId: outbox.id,
            eventType: outbox.eventType,
            aggregateType: outbox.aggregateType,
            aggregateId: outbox.aggregateId,
            correlationId: outbox.correlationId,
            payload: outbox.payload,
          },
          {
            jobId: updated.jobKey,
            correlationId: outbox.correlationId,
          },
        );
      }
    }
    return updated;
  }

  async listAlerts(queryInput: unknown): Promise<AdminOperationalAlertListResponse> {
    const parsed = PaginationInputSchema.safeParse(queryInput ?? {});
    if (!parsed.success) {
      throw new BadRequestException('Invalid pagination query');
    }
    const raw = (queryInput ?? {}) as Record<string, unknown>;
    const status =
      typeof raw.status === 'string' && raw.status.trim()
        ? (raw.status.trim() as OperationalAlertStatus)
        : undefined;
    const severity =
      typeof raw.severity === 'string' && raw.severity.trim()
        ? (raw.severity.trim() as OperationalAlertSeverity)
        : undefined;
    const category =
      typeof raw.category === 'string' && raw.category.trim()
        ? raw.category.trim()
        : undefined;

    const where: Prisma.OperationalAlertWhereInput = {
      ...(status ? { status } : {}),
      ...(severity ? { severity } : {}),
      ...(category ? { category } : {}),
    };

    const [total, rows] = await Promise.all([
      this.prisma.operationalAlert.count({ where }),
      this.prisma.operationalAlert.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (parsed.data.page - 1) * parsed.data.pageSize,
        take: parsed.data.pageSize,
      }),
    ]);

    return {
      data: rows.map((r) => this.toAlertDto(r)),
      page: parsed.data.page,
      pageSize: parsed.data.pageSize,
      total,
    };
  }

  async acknowledgeAlert(
    alertId: string,
    adminUserId: string,
    requestMeta?: { ip?: string; userAgent?: string },
  ): Promise<AdminOperationalAlertItem> {
    const existing = await this.prisma.operationalAlert.findUnique({ where: { id: alertId } });
    if (!existing) {
      throw new NotFoundException(`OperationalAlert ${alertId} not found`);
    }

    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.operationalAlert.update({
        where: { id: alertId },
        data: {
          status: OperationalAlertStatus.ACKNOWLEDGED,
          acknowledgedByUserId: adminUserId,
          acknowledgedAt: now,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: adminUserId,
          action: 'ADMIN_OPERATIONAL_ALERT_ACKNOWLEDGED',
          entityType: 'OperationalAlert',
          entityId: alertId,
          before: { status: existing.status },
          after: { status: row.status },
          ip: requestMeta?.ip ?? null,
          userAgent: requestMeta?.userAgent ?? null,
        },
      });

      return row;
    });

    return this.toAlertDto(updated);
  }

  async triggerReconciliation(
    runType: string,
    adminUserId: string,
    requestMeta?: { ip?: string; userAgent?: string },
  ) {
    let result: unknown;
    switch (runType) {
      case 'PAYMENT':
        result = await this.reconciliationOrchestrator.runPaymentReconciliation('ADMIN_MANUAL', adminUserId);
        break;
      case 'REFUND':
        result = await this.reconciliationOrchestrator.runRefundReconciliation('ADMIN_MANUAL', adminUserId);
        break;
      case 'SETTLEMENT':
        result = await this.reconciliationOrchestrator.runSettlementReconciliation('ADMIN_MANUAL', adminUserId);
        break;
      case 'FULFILLMENT_SLA':
        result = await this.slaMonitor.runFulfillmentMonitoring('ADMIN_MANUAL', adminUserId);
        break;
      case 'RETURN_SLA':
        result = await this.slaMonitor.runReturnMonitoring('ADMIN_MANUAL', adminUserId);
        break;
      case 'DISPUTE_SLA':
        result = await this.slaMonitor.runDisputeMonitoring('ADMIN_MANUAL', adminUserId);
        break;
      default:
        throw new BadRequestException(`Unsupported reconciliation runType: ${runType}`);
    }

    await this.prisma.auditLog.create({
      data: {
        actorId: adminUserId,
        action: 'ADMIN_RECONCILIATION_TRIGGERED',
        entityType: 'ReconciliationRun',
        entityId: runType,
        after: { runType },
        ip: requestMeta?.ip ?? null,
        userAgent: requestMeta?.userAgent ?? null,
      },
    });

    return result;
  }

  private toAlertDto(row: {
    id: string;
    alertKey: string;
    category: string;
    severity: OperationalAlertSeverity;
    status: OperationalAlertStatus;
    title: string;
    summary: string;
    entityType: string | null;
    entityId: string | null;
    acknowledgedByUserId: string | null;
    acknowledgedAt: Date | null;
    resolvedAt: Date | null;
    createdAt: Date;
  }): AdminOperationalAlertItem {
    return {
      id: row.id,
      alertKey: row.alertKey,
      category: row.category,
      severity: row.severity,
      status: row.status,
      title: row.title,
      summary: row.summary,
      entityType: row.entityType,
      entityId: row.entityId,
      acknowledgedByUserId: row.acknowledgedByUserId,
      acknowledgedAt: row.acknowledgedAt?.toISOString() ?? null,
      resolvedAt: row.resolvedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
    };
  }
}

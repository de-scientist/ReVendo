import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  JobExecutionStatus,
  OperationalAlertSeverity,
  OperationalAlertStatus,
  Prisma,
} from '@prisma/client';
import type {
  AdminJobExecutionItem,
  AdminJobExecutionListResponse,
} from '@revendo/contracts';
import { runWithCorrelation } from '../common/logging/correlation.context';
import { logStructured } from '../common/logging/structured-logger';
import { APP_ENV } from '../config/app-config.module';
import type { AppEnv } from '../config/env';
import { PrismaService } from '../database/prisma.service';
import { sanitizeRedisError } from '../queue/queue.constants';

export interface IdempotentJobInput {
  jobKey: string;
  queueName: string;
  jobName: string;
  outboxEventId?: string | null;
  correlationId?: string | null;
  maxAttempts?: number;
}

export interface IdempotentJobResult<T> {
  executed: boolean;
  skippedDuplicate: boolean;
  status: JobExecutionStatus;
  result?: T;
}

@Injectable()
export class JobExecutionService {
  private readonly logger = new Logger(JobExecutionService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  /**
   * Executes a background job handler idempotently using PostgreSQL JobExecution state.
   * Prevents duplicate business effects even when BullMQ or outbox delivers at-least-once.
   */
  async executeIdempotently<T extends Record<string, unknown> | void>(
    input: IdempotentJobInput,
    handler: () => Promise<T>,
  ): Promise<IdempotentJobResult<T>> {
    const startedAtMs = Date.now();
    const correlationId = input.correlationId ?? randomUUID();
    const maxAttempts = input.maxAttempts ?? this.env.QUEUE_JOB_MAX_ATTEMPTS;
    const now = new Date();
    const staleLockCutoff = new Date(now.getTime() - this.env.QUEUE_JOB_TIMEOUT_MS * 2);

    const claim = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.jobExecution.findUnique({
        where: { jobKey: input.jobKey },
      });

      if (existing) {
        if (existing.status === JobExecutionStatus.COMPLETED) {
          return { action: 'SKIP_COMPLETED' as const, record: existing };
        }
        if (
          existing.status === JobExecutionStatus.PROCESSING &&
          existing.startedAt &&
          existing.startedAt > staleLockCutoff
        ) {
          return { action: 'SKIP_IN_FLIGHT' as const, record: existing };
        }

        const updated = await tx.jobExecution.update({
          where: { id: existing.id },
          data: {
            status: JobExecutionStatus.PROCESSING,
            attemptCount: existing.attemptCount + 1,
            startedAt: now,
            correlationId,
          },
        });
        return { action: 'EXECUTE' as const, record: updated };
      }

      try {
        const created = await tx.jobExecution.create({
          data: {
            jobKey: input.jobKey,
            queueName: input.queueName,
            jobName: input.jobName,
            outboxEventId: input.outboxEventId ?? null,
            correlationId,
            status: JobExecutionStatus.PROCESSING,
            attemptCount: 1,
            startedAt: now,
          },
        });
        return { action: 'EXECUTE' as const, record: created };
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          const raced = await tx.jobExecution.findUnique({
            where: { jobKey: input.jobKey },
          });
          if (raced?.status === JobExecutionStatus.COMPLETED) {
            return { action: 'SKIP_COMPLETED' as const, record: raced };
          }
          return { action: 'SKIP_IN_FLIGHT' as const, record: raced! };
        }
        throw err;
      }
    });

    if (claim.action === 'SKIP_COMPLETED') {
      logStructured(this.logger, 'info', {
        event: 'job.duplicate_skipped',
        module: 'JobExecutionService',
        jobId: input.jobKey,
        queueName: input.queueName,
        eventType: input.jobName,
        outboxEventId: input.outboxEventId ?? null,
        correlationId,
        outcome: 'skipped_duplicate',
      });
      return {
        executed: false,
        skippedDuplicate: true,
        status: JobExecutionStatus.COMPLETED,
      };
    }

    if (claim.action === 'SKIP_IN_FLIGHT') {
      throw new ConflictException(`Job ${input.jobKey} is already in flight`);
    }

    try {
      const result = await runWithCorrelation(
        { correlationId, requestId: claim.record.id },
        () => handler(),
      );

      await this.prisma.jobExecution.update({
        where: { id: claim.record.id },
        data: {
          status: JobExecutionStatus.COMPLETED,
          completedAt: new Date(),
          lastError: null,
          resultSummary:
            result && typeof result === 'object'
              ? (result as Prisma.InputJsonValue)
              : Prisma.JsonNull,
        },
      });

      logStructured(this.logger, 'info', {
        event: 'job.executed',
        module: 'JobExecutionService',
        jobId: input.jobKey,
        queueName: input.queueName,
        eventType: input.jobName,
        outboxEventId: input.outboxEventId ?? null,
        correlationId,
        outcome: 'completed',
        durationMs: Date.now() - startedAtMs,
      });

      return {
        executed: true,
        skippedDuplicate: false,
        status: JobExecutionStatus.COMPLETED,
        result,
      };
    } catch (err) {
      const safeError = sanitizeRedisError(err).slice(0, 1000);
      const exhausted = claim.record.attemptCount >= maxAttempts;
      const nextStatus = exhausted
        ? JobExecutionStatus.DEAD_LETTER
        : JobExecutionStatus.FAILED;

      await this.prisma.$transaction(async (tx) => {
        await tx.jobExecution.update({
          where: { id: claim.record.id },
          data: {
            status: nextStatus,
            failedAt: new Date(),
            lastError: safeError,
          },
        });

        if (exhausted) {
          await tx.operationalAlert.upsert({
            where: { alertKey: `job-dlq:${input.jobKey}` },
            create: {
              alertKey: `job-dlq:${input.jobKey}`,
              category: 'QUEUE',
              severity: OperationalAlertSeverity.CRITICAL,
              status: OperationalAlertStatus.OPEN,
              title: `Background job exhausted retries: ${input.jobName}`,
              summary: `Job ${input.jobKey} on queue ${input.queueName} failed after ${claim.record.attemptCount} attempts: ${safeError}`,
              entityType: 'JobExecution',
              entityId: claim.record.id,
              metadata: {
                queueName: input.queueName,
                jobName: input.jobName,
                jobKey: input.jobKey,
                correlationId,
              },
            },
            update: {
              status: OperationalAlertStatus.OPEN,
              summary: `Job ${input.jobKey} on queue ${input.queueName} failed after ${claim.record.attemptCount} attempts: ${safeError}`,
            },
          });
        }
      });

      logStructured(this.logger, 'error', {
        event: 'job.failed',
        module: 'JobExecutionService',
        jobId: input.jobKey,
        queueName: input.queueName,
        eventType: input.jobName,
        outboxEventId: input.outboxEventId ?? null,
        correlationId,
        outcome: nextStatus.toLowerCase(),
        durationMs: Date.now() - startedAtMs,
        errorClass: err instanceof Error ? err.name : 'UnknownError',
        errorMessage: safeError,
      });

      throw err;
    }
  }

  async listJobExecutions(params: {
    page: number;
    pageSize: number;
    status?: JobExecutionStatus;
    queueName?: string;
  }): Promise<AdminJobExecutionListResponse> {
    const where: Prisma.JobExecutionWhereInput = {
      ...(params.status ? { status: params.status } : {}),
      ...(params.queueName ? { queueName: params.queueName } : {}),
    };

    const [total, rows] = await Promise.all([
      this.prisma.jobExecution.count({ where }),
      this.prisma.jobExecution.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (params.page - 1) * params.pageSize,
        take: params.pageSize,
      }),
    ]);

    return {
      data: rows.map((r) => this.toDto(r)),
      page: params.page,
      pageSize: params.pageSize,
      total,
    };
  }

  async getJobExecution(id: string): Promise<AdminJobExecutionItem> {
    const row = await this.prisma.jobExecution.findUnique({ where: { id } });
    if (!row) {
      throw new NotFoundException(`JobExecution ${id} not found`);
    }
    return this.toDto(row);
  }

  async markForRetry(
    id: string,
    adminUserId: string,
    requestMeta?: { ip?: string; userAgent?: string },
  ): Promise<AdminJobExecutionItem> {
    const existing = await this.prisma.jobExecution.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException(`JobExecution ${id} not found`);
    }
    if (
      existing.status !== JobExecutionStatus.FAILED &&
      existing.status !== JobExecutionStatus.DEAD_LETTER
    ) {
      throw new ConflictException(
        `Only FAILED or DEAD_LETTER jobs can be retried (current status: ${existing.status})`,
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.jobExecution.update({
        where: { id },
        data: {
          status: JobExecutionStatus.PENDING,
          lastError: null,
          failedAt: null,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: adminUserId,
          action: 'ADMIN_JOB_EXECUTION_RETRY_REQUESTED',
          entityType: 'JobExecution',
          entityId: id,
          before: { status: existing.status, attemptCount: existing.attemptCount },
          after: { status: row.status },
          ip: requestMeta?.ip ?? null,
          userAgent: requestMeta?.userAgent ?? null,
        },
      });

      return row;
    });

    return this.toDto(updated);
  }

  toDto(row: {
    id: string;
    jobKey: string;
    queueName: string;
    jobName: string;
    outboxEventId: string | null;
    correlationId: string | null;
    status: JobExecutionStatus;
    attemptCount: number;
    startedAt: Date | null;
    completedAt: Date | null;
    failedAt: Date | null;
    lastError: string | null;
    createdAt: Date;
  }): AdminJobExecutionItem {
    return {
      id: row.id,
      jobKey: row.jobKey,
      queueName: row.queueName,
      jobName: row.jobName,
      outboxEventId: row.outboxEventId,
      correlationId: row.correlationId,
      status: row.status,
      attemptCount: row.attemptCount,
      startedAt: row.startedAt?.toISOString() ?? null,
      completedAt: row.completedAt?.toISOString() ?? null,
      failedAt: row.failedAt?.toISOString() ?? null,
      lastError: row.lastError,
      createdAt: row.createdAt.toISOString(),
    };
  }
}

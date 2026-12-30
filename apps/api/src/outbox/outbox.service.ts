import { ConflictException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  OperationalAlertSeverity,
  OperationalAlertStatus,
  OutboxEventStatus,
  Prisma,
} from '@prisma/client';
import type {
  AdminOutboxEventItem,
  AdminOutboxListResponse,
  OutboxMetricsSummary,
  QueueName,
} from '@revendo/contracts';
import { getCorrelationId } from '../common/logging/correlation.context';
import { logStructured } from '../common/logging/structured-logger';
import { APP_ENV } from '../config/app-config.module';
import type { AppEnv } from '../config/env';
import { PrismaService } from '../database/prisma.service';
import { sanitizeRedisError } from '../queue/queue.constants';

export interface RecordOutboxEventInput {
  eventType: string;
  aggregateType: string;
  aggregateId: string;
  queueName: QueueName;
  payload: Record<string, unknown>;
  correlationId?: string | null;
  dedupeKey?: string;
  maxAttempts?: number;
  availableAt?: Date;
}

export interface ClaimedOutboxEvent {
  id: string;
  eventType: string;
  aggregateType: string;
  aggregateId: string;
  queueName: string;
  payload: Prisma.JsonValue;
  correlationId: string | null;
  attemptCount: number;
  maxAttempts: number;
}

@Injectable()
export class OutboxService {
  private readonly logger = new Logger(OutboxService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  /**
   * Inserts an OutboxEvent inside an existing PostgreSQL transaction.
   * If dedupeKey already exists, returns the existing event idempotently.
   */
  async recordEvent(
    tx: Prisma.TransactionClient,
    input: RecordOutboxEventInput,
  ): Promise<{ id: string; deduplicated: boolean }> {
    const correlationId = input.correlationId ?? getCorrelationId() ?? null;
    try {
      const created = await tx.outboxEvent.create({
        data: {
          eventType: input.eventType,
          aggregateType: input.aggregateType,
          aggregateId: input.aggregateId,
          queueName: input.queueName,
          payload: input.payload as Prisma.InputJsonValue,
          correlationId,
          dedupeKey: input.dedupeKey ?? null,
          status: OutboxEventStatus.PENDING,
          maxAttempts: input.maxAttempts ?? this.env.OUTBOX_MAX_ATTEMPTS,
          availableAt: input.availableAt ?? new Date(),
        },
        select: { id: true },
      });
      return { id: created.id, deduplicated: false };
    } catch (err) {
      if (
        input.dedupeKey &&
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        const existing = await tx.outboxEvent.findUnique({
          where: { dedupeKey: input.dedupeKey },
          select: { id: true },
        });
        if (existing) {
          return { id: existing.id, deduplicated: true };
        }
      }
      throw err;
    }
  }

  /**
   * Safely claims a batch of eligible PENDING/FAILED events or expired PROCESSING leases
   * using PostgreSQL FOR UPDATE SKIP LOCKED. Releases the DB lock immediately.
   */
  async claimBatch(
    workerId: string,
    batchSize = this.env.OUTBOX_BATCH_SIZE,
    leaseSeconds = this.env.OUTBOX_LEASE_SECONDS,
  ): Promise<ClaimedOutboxEvent[]> {
    const now = new Date();
    const leaseExpiresAt = new Date(now.getTime() + leaseSeconds * 1000);

    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<ClaimedOutboxEvent[]>`
        WITH candidate AS (
          SELECT "id"
          FROM "OutboxEvent"
          WHERE (
            ("status" IN ('PENDING'::"OutboxEventStatus", 'FAILED'::"OutboxEventStatus") AND "availableAt" <= ${now})
            OR
            ("status" = 'PROCESSING'::"OutboxEventStatus" AND "leaseExpiresAt" IS NOT NULL AND "leaseExpiresAt" < ${now})
          )
          ORDER BY "availableAt" ASC, "createdAt" ASC
          LIMIT ${batchSize}
          FOR UPDATE SKIP LOCKED
        )
        UPDATE "OutboxEvent" AS o
        SET
          "status" = 'PROCESSING'::"OutboxEventStatus",
          "claimedBy" = ${workerId},
          "leaseExpiresAt" = ${leaseExpiresAt},
          "lastAttemptAt" = ${now},
          "attemptCount" = o."attemptCount" + 1,
          "updatedAt" = ${now}
        FROM candidate
        WHERE o."id" = candidate."id"
        RETURNING
          o."id",
          o."eventType",
          o."aggregateType",
          o."aggregateId",
          o."queueName",
          o."payload",
          o."correlationId",
          o."attemptCount",
          o."maxAttempts"
      `;
      return rows;
    });
  }

  async markPublished(eventId: string, claimedBy?: string): Promise<boolean> {
    const now = new Date();
    const res = await this.prisma.outboxEvent.updateMany({
      where: {
        id: eventId,
        status: OutboxEventStatus.PROCESSING,
        ...(claimedBy ? { claimedBy } : {}),
      },
      data: {
        status: OutboxEventStatus.PUBLISHED,
        publishedAt: now,
        leaseExpiresAt: null,
        lastError: null,
      },
    });
    return res.count > 0;
  }

  async markFailedOrDeadLetter(
    event: Pick<ClaimedOutboxEvent, 'id' | 'eventType' | 'aggregateType' | 'aggregateId' | 'attemptCount' | 'maxAttempts' | 'correlationId'>,
    rawError: unknown,
    claimedBy?: string,
  ): Promise<'FAILED' | 'DEAD_LETTER' | 'STALE'> {
    const safeError = sanitizeRedisError(rawError).slice(0, 1000);
    const exhausted = event.attemptCount >= event.maxAttempts;
    const now = new Date();

    if (exhausted) {
      const updated = await this.prisma.$transaction(async (tx) => {
        const res = await tx.outboxEvent.updateMany({
          where: {
            id: event.id,
            status: OutboxEventStatus.PROCESSING,
            ...(claimedBy ? { claimedBy } : {}),
          },
          data: {
            status: OutboxEventStatus.DEAD_LETTER,
            leaseExpiresAt: null,
            lastError: safeError,
          },
        });
        if (res.count === 0) {
          return false;
        }

        await tx.operationalAlert.upsert({
          where: { alertKey: `outbox-dlq:${event.id}` },
          create: {
            alertKey: `outbox-dlq:${event.id}`,
            category: 'OUTBOX',
            severity: OperationalAlertSeverity.CRITICAL,
            status: OperationalAlertStatus.OPEN,
            title: `Outbox event moved to dead-letter: ${event.eventType}`,
            summary: `OutboxEvent ${event.id} (${event.aggregateType}:${event.aggregateId}) exhausted ${event.maxAttempts} attempts. Last error: ${safeError}`,
            entityType: 'OutboxEvent',
            entityId: event.id,
            metadata: {
              eventType: event.eventType,
              aggregateType: event.aggregateType,
              aggregateId: event.aggregateId,
              correlationId: event.correlationId,
            },
          },
          update: {
            status: OperationalAlertStatus.OPEN,
            summary: `OutboxEvent ${event.id} (${event.aggregateType}:${event.aggregateId}) exhausted ${event.maxAttempts} attempts. Last error: ${safeError}`,
          },
        });
        return true;
      });

      if (!updated) {
        return 'STALE';
      }

      logStructured(this.logger, 'error', {
        event: 'outbox.dead_letter',
        module: 'OutboxService',
        outboxEventId: event.id,
        eventType: event.eventType,
        aggregateType: event.aggregateType,
        aggregateId: event.aggregateId,
        correlationId: event.correlationId,
        outcome: 'dead_letter',
        errorMessage: safeError,
      });

      return 'DEAD_LETTER';
    }

    const backoffMs = Math.min(2 ** Math.max(0, event.attemptCount - 1) * 2000, 300_000);
    const availableAt = new Date(now.getTime() + backoffMs);

    const res = await this.prisma.outboxEvent.updateMany({
      where: {
        id: event.id,
        status: OutboxEventStatus.PROCESSING,
        ...(claimedBy ? { claimedBy } : {}),
      },
      data: {
        status: OutboxEventStatus.FAILED,
        availableAt,
        leaseExpiresAt: null,
        lastError: safeError,
      },
    });

    return res.count > 0 ? 'FAILED' : 'STALE';
  }

  async requeueEvent(
    eventId: string,
    adminUserId: string,
    requestMeta?: { ip?: string; userAgent?: string },
  ): Promise<AdminOutboxEventItem> {
    const existing = await this.prisma.outboxEvent.findUnique({ where: { id: eventId } });
    if (!existing) {
      throw new NotFoundException(`OutboxEvent ${eventId} not found`);
    }
    if (
      existing.status !== OutboxEventStatus.DEAD_LETTER &&
      existing.status !== OutboxEventStatus.FAILED
    ) {
      throw new ConflictException(
        `Only FAILED or DEAD_LETTER outbox events can be requeued (current status: ${existing.status})`,
      );
    }

    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.outboxEvent.update({
        where: { id: eventId },
        data: {
          status: OutboxEventStatus.PENDING,
          availableAt: now,
          leaseExpiresAt: null,
          claimedBy: null,
          lastError: null,
          maxAttempts: Math.max(existing.maxAttempts, existing.attemptCount + 3),
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: adminUserId,
          action: 'ADMIN_OUTBOX_EVENT_REQUEUED',
          entityType: 'OutboxEvent',
          entityId: eventId,
          before: { status: existing.status, attemptCount: existing.attemptCount },
          after: { status: row.status, maxAttempts: row.maxAttempts },
          ip: requestMeta?.ip ?? null,
          userAgent: requestMeta?.userAgent ?? null,
        },
      });

      return row;
    });

    return this.toDto(updated);
  }

  async getMetrics(): Promise<OutboxMetricsSummary> {
    const now = new Date();
    const [pendingCount, processingCount, publishedCount, failedCount, deadLetterCount, expiredLeaseCount, oldestPending] =
      await Promise.all([
        this.prisma.outboxEvent.count({ where: { status: OutboxEventStatus.PENDING } }),
        this.prisma.outboxEvent.count({ where: { status: OutboxEventStatus.PROCESSING } }),
        this.prisma.outboxEvent.count({ where: { status: OutboxEventStatus.PUBLISHED } }),
        this.prisma.outboxEvent.count({ where: { status: OutboxEventStatus.FAILED } }),
        this.prisma.outboxEvent.count({ where: { status: OutboxEventStatus.DEAD_LETTER } }),
        this.prisma.outboxEvent.count({
          where: {
            status: OutboxEventStatus.PROCESSING,
            leaseExpiresAt: { lt: now },
          },
        }),
        this.prisma.outboxEvent.findFirst({
          where: { status: { in: [OutboxEventStatus.PENDING, OutboxEventStatus.FAILED] } },
          orderBy: { createdAt: 'asc' },
          select: { createdAt: true },
        }),
      ]);

    const oldestPendingAgeSeconds = oldestPending
      ? Math.max(0, Math.floor((now.getTime() - oldestPending.createdAt.getTime()) / 1000))
      : null;

    return {
      pendingCount,
      processingCount,
      publishedCount,
      failedCount,
      deadLetterCount,
      oldestPendingAgeSeconds,
      expiredLeaseCount,
    };
  }

  async listEvents(params: {
    page: number;
    pageSize: number;
    status?: OutboxEventStatus;
    queueName?: string;
  }): Promise<AdminOutboxListResponse> {
    const where: Prisma.OutboxEventWhereInput = {
      ...(params.status ? { status: params.status } : {}),
      ...(params.queueName ? { queueName: params.queueName } : {}),
    };

    const [total, rows] = await Promise.all([
      this.prisma.outboxEvent.count({ where }),
      this.prisma.outboxEvent.findMany({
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

  toDto(row: {
    id: string;
    eventType: string;
    aggregateType: string;
    aggregateId: string;
    queueName: string;
    correlationId: string | null;
    status: OutboxEventStatus;
    attemptCount: number;
    maxAttempts: number;
    availableAt: Date;
    leaseExpiresAt: Date | null;
    publishedAt: Date | null;
    lastAttemptAt: Date | null;
    lastError: string | null;
    createdAt: Date;
  }): AdminOutboxEventItem {
    return {
      id: row.id,
      eventType: row.eventType,
      aggregateType: row.aggregateType,
      aggregateId: row.aggregateId,
      queueName: row.queueName,
      correlationId: row.correlationId,
      status: row.status,
      attemptCount: row.attemptCount,
      maxAttempts: row.maxAttempts,
      availableAt: row.availableAt.toISOString(),
      leaseExpiresAt: row.leaseExpiresAt?.toISOString() ?? null,
      publishedAt: row.publishedAt?.toISOString() ?? null,
      lastAttemptAt: row.lastAttemptAt?.toISOString() ?? null,
      lastError: row.lastError,
      createdAt: row.createdAt.toISOString(),
    };
  }
}

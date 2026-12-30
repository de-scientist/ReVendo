import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { QueueName } from '@revendo/contracts';
import { logStructured } from '../common/logging/structured-logger';
import { APP_ENV } from '../config/app-config.module';
import { type AppEnv, resolveWorkersEnabled } from '../config/env';
import { QUEUE_NAMES } from '../queue/queue.constants';
import { QueueService } from '../queue/queue.service';
import { OutboxService } from './outbox.service';

export interface OutboxDispatchSummary {
  claimed: number;
  published: number;
  failed: number;
  deadLettered: number;
}

@Injectable()
export class OutboxDispatcherService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OutboxDispatcherService.name);
  private readonly dispatcherId = `dispatcher-${process.pid}-${randomUUID().slice(0, 8)}`;
  private timer: ReturnType<typeof setInterval> | null = null;
  private isDispatching = false;

  constructor(
    @Inject(APP_ENV) private readonly env: AppEnv,
    private readonly outboxService: OutboxService,
    private readonly queueService: QueueService,
  ) {}

  onModuleInit(): void {
    if (!resolveWorkersEnabled(this.env)) {
      return;
    }

    this.timer = setInterval(() => {
      void this.dispatchPendingBatch();
    }, this.env.OUTBOX_POLL_INTERVAL_MS);
    this.timer.unref?.();

    logStructured(this.logger, 'info', {
      event: 'outbox.dispatcher.started',
      module: 'OutboxDispatcherService',
      dispatcherId: this.dispatcherId,
      pollIntervalMs: this.env.OUTBOX_POLL_INTERVAL_MS,
    });
  }

  async dispatchPendingBatch(): Promise<OutboxDispatchSummary> {
    if (this.isDispatching) {
      return { claimed: 0, published: 0, failed: 0, deadLettered: 0 };
    }
    this.isDispatching = true;

    let claimed = 0;
    let published = 0;
    let failed = 0;
    let deadLettered = 0;

    try {
      const events = await this.outboxService.claimBatch(this.dispatcherId);
      claimed = events.length;

      for (const event of events) {
        const startedAt = Date.now();
        const isKnownQueue = (QUEUE_NAMES as readonly string[]).includes(event.queueName);
        if (!isKnownQueue) {
          const outcome = await this.outboxService.markFailedOrDeadLetter(
            event,
            new Error(`Unknown queueName: ${event.queueName}`),
            this.dispatcherId,
          );
          if (outcome === 'DEAD_LETTER') deadLettered++;
          else if (outcome === 'FAILED') failed++;
          continue;
        }

        const result = await this.queueService.enqueue(
          event.queueName as QueueName,
          event.eventType,
          {
            outboxEventId: event.id,
            eventType: event.eventType,
            aggregateType: event.aggregateType,
            aggregateId: event.aggregateId,
            correlationId: event.correlationId,
            payload: event.payload,
          },
          {
            jobId: `outbox-${event.id}`,
            correlationId: event.correlationId,
          },
        );

        if (result.enqueued) {
          const marked = await this.outboxService.markPublished(event.id, this.dispatcherId);
          if (marked) {
            published++;
            logStructured(this.logger, 'info', {
              event: 'outbox.event.published',
              module: 'OutboxDispatcherService',
              outboxEventId: event.id,
              jobId: result.jobId,
              queueName: event.queueName,
              eventType: event.eventType,
              aggregateType: event.aggregateType,
              aggregateId: event.aggregateId,
              correlationId: event.correlationId,
              outcome: 'published',
              durationMs: Date.now() - startedAt,
            });
          } else {
            logStructured(this.logger, 'warn', {
              event: 'outbox.event.stale_claim_ignored',
              module: 'OutboxDispatcherService',
              outboxEventId: event.id,
              dispatcherId: this.dispatcherId,
            });
          }
        } else {
          const outcome = await this.outboxService.markFailedOrDeadLetter(
            event,
            result.reason ?? 'Queue enqueue failed',
            this.dispatcherId,
          );
          if (outcome === 'DEAD_LETTER') deadLettered++;
          else if (outcome === 'FAILED') failed++;
          logStructured(this.logger, 'warn', {
            event: 'outbox.event.dispatch_failed',
            module: 'OutboxDispatcherService',
            outboxEventId: event.id,
            queueName: event.queueName,
            eventType: event.eventType,
            correlationId: event.correlationId,
            outcome: outcome.toLowerCase(),
            durationMs: Date.now() - startedAt,
            errorMessage: result.reason ?? 'Queue enqueue failed',
          });
        }
      }
    } finally {
      this.isDispatching = false;
    }

    return { claimed, published, failed, deadLettered };
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}

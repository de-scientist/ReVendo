import { Injectable, OnModuleInit } from '@nestjs/common';
import type { Job } from 'bullmq';
import { JobExecutionService } from '../jobs/job-execution.service';
import { QueueService } from '../queue/queue.service';
import {
  type CreateNotificationInput,
  NotificationsService,
} from './notifications.service';

interface NotificationOutboxJobData {
  outboxEventId?: string;
  correlationId?: string | null;
  payload?: CreateNotificationInput;
}

@Injectable()
export class NotificationsWorker implements OnModuleInit {
  constructor(
    private readonly queueService: QueueService,
    private readonly jobExecutionService: JobExecutionService,
    private readonly notificationsService: NotificationsService,
  ) {}

  onModuleInit(): void {
    this.queueService.registerWorker<NotificationOutboxJobData>(
      'notifications',
      async (job: Job<NotificationOutboxJobData>) => this.processJob(job),
    );
  }

  async processJob(job: Job<NotificationOutboxJobData>): Promise<Record<string, unknown>> {
    const data = job.data;
    const payload = data.payload;
    if (!payload || !payload.recipientUserId || !payload.dedupeKey) {
      throw new Error('Invalid notification job payload: missing recipientUserId or dedupeKey');
    }

    const jobKey = job.id ?? `notif-${payload.dedupeKey}`;
    const result = await this.jobExecutionService.executeIdempotently(
      {
        jobKey,
        queueName: 'notifications',
        jobName: job.name,
        outboxEventId: data.outboxEventId ?? null,
        correlationId: data.correlationId ?? payload.correlationId ?? null,
      },
      async () => {
        const created = await this.notificationsService.createNotificationIdempotent({
          ...payload,
          correlationId: data.correlationId ?? payload.correlationId ?? null,
        });
        return {
          notificationId: created.notification.id,
          deduplicated: created.deduplicated,
        };
      },
    );

    return {
      executed: result.executed,
      skippedDuplicate: result.skippedDuplicate,
      ...(result.result ?? {}),
    };
  }
}

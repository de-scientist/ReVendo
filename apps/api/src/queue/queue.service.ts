import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { QueueMetricsItem } from '@revendo/contracts';
import { type ConnectionOptions, type Job, type JobsOptions, type Processor, Queue, Worker } from 'bullmq';
import { logStructured } from '../common/logging/structured-logger';
import { APP_ENV } from '../config/app-config.module';
import { type AppEnv, resolveRedisConfig, resolveRedisRequired, resolveWorkersEnabled } from '../config/env';
import {
  buildDefaultJobOptions,
  QUEUE_NAMES,
  type QueueName,
  sanitizeRedisError,
} from './queue.constants';
import { RedisService } from './redis.service';

export interface EnqueueResult {
  enqueued: boolean;
  jobId: string | null;
  reason?: string;
}

@Injectable()
export class QueueService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(QueueService.name);
  private readonly queues = new Map<QueueName, Queue>();
  private readonly workers = new Map<QueueName, Worker>();
  private initialized = false;

  constructor(
    @Inject(APP_ENV) private readonly env: AppEnv,
    private readonly redisService: RedisService,
  ) {}

  async onModuleInit(): Promise<void> {
    const connOpts = this.redisService.getConnectionOptions({ allowInfiniteRetry: true });
    if (!connOpts) {
      this.initialized = false;
      return;
    }

    const shouldInit =
      this.env.NODE_ENV !== 'test' ||
      resolveRedisRequired(this.env) ||
      resolveWorkersEnabled(this.env);
    if (!shouldInit) {
      this.initialized = false;
      return;
    }

    const prefix = resolveRedisConfig(this.env).keyPrefix;
    const defaultJobOptions = buildDefaultJobOptions(this.env);

    for (const queueName of QUEUE_NAMES) {
      const queue = new Queue(queueName, {
        connection: connOpts as unknown as ConnectionOptions,
        prefix,
        defaultJobOptions,
      });
      queue.on('error', (err) => {
        logStructured(this.logger, 'warn', {
          event: 'queue.error',
          module: 'QueueService',
          queueName,
          errorMessage: sanitizeRedisError(err),
        });
      });
      this.queues.set(queueName, queue);
    }

    this.initialized = true;
    logStructured(this.logger, 'info', {
      event: 'queues.initialized',
      module: 'QueueService',
      queueCount: this.queues.size,
      workersEnabled: resolveWorkersEnabled(this.env),
    });
  }

  isInitialized(): boolean {
    return this.initialized;
  }

  hasActiveWorkers(): boolean {
    for (const worker of this.workers.values()) {
      if (worker.isRunning()) {
        return true;
      }
    }
    return false;
  }

  getQueue(queueName: QueueName): Queue | undefined {
    return this.queues.get(queueName);
  }

  async enqueue<T extends Record<string, unknown>>(
    queueName: QueueName,
    jobName: string,
    data: T,
    options?: { jobId?: string; delayMs?: number; correlationId?: string | null },
  ): Promise<EnqueueResult> {
    const ping = await this.redisService.ping();
    if (ping.status !== 'ok') {
      return {
        enqueued: false,
        jobId: options?.jobId ?? null,
        reason: ping.error ?? `Redis status is ${ping.status}`,
      };
    }

    const queue = this.queues.get(queueName);
    if (!queue) {
      return {
        enqueued: false,
        jobId: options?.jobId ?? null,
        reason: `Queue ${queueName} is not initialized`,
      };
    }

    const jobOptions: JobsOptions = {
      ...buildDefaultJobOptions(this.env),
      ...(options?.jobId ? { jobId: options.jobId } : {}),
      ...(options?.delayMs && options.delayMs > 0 ? { delay: options.delayMs } : {}),
    };

    try {
      const job = await queue.add(jobName, data, jobOptions);
      return {
        enqueued: true,
        jobId: job.id ?? options?.jobId ?? null,
      };
    } catch (err) {
      return {
        enqueued: false,
        jobId: options?.jobId ?? null,
        reason: sanitizeRedisError(err),
      };
    }
  }

  registerWorker<T = Record<string, unknown>, R = unknown>(
    queueName: QueueName,
    processor: Processor<T, R>,
  ): Worker<T, R> | null {
    if (!resolveWorkersEnabled(this.env)) {
      return null;
    }
    const connOpts = this.redisService.getConnectionOptions({ allowInfiniteRetry: true });
    if (!connOpts) {
      return null;
    }
    if (this.workers.has(queueName)) {
      return this.workers.get(queueName) as Worker<T, R>;
    }

    const prefix = resolveRedisConfig(this.env).keyPrefix;
    const worker = new Worker<T, R>(queueName, processor, {
      connection: connOpts as unknown as ConnectionOptions,
      prefix,
      concurrency: this.env.WORKER_CONCURRENCY,
      lockDuration: this.env.QUEUE_JOB_TIMEOUT_MS,
    });

    worker.on('completed', (job: Job) => {
      logStructured(this.logger, 'info', {
        event: 'worker.job.completed',
        module: 'QueueService',
        queueName,
        jobId: job.id ?? null,
        eventType: job.name,
        outcome: 'completed',
      });
    });

    worker.on('failed', (job: Job | undefined, err: Error) => {
      logStructured(this.logger, 'error', {
        event: 'worker.job.failed',
        module: 'QueueService',
        queueName,
        jobId: job?.id ?? null,
        eventType: job?.name ?? null,
        outcome: 'failed',
        errorClass: err.name,
        errorMessage: sanitizeRedisError(err),
      });
    });

    worker.on('error', (err: Error) => {
      logStructured(this.logger, 'warn', {
        event: 'worker.error',
        module: 'QueueService',
        queueName,
        errorMessage: sanitizeRedisError(err),
      });
    });

    this.workers.set(queueName, worker as Worker);
    return worker;
  }

  async getQueueMetrics(): Promise<QueueMetricsItem[]> {
    const ping = await this.redisService.ping();
    if (ping.status !== 'ok' || !this.initialized) {
      return QUEUE_NAMES.map((queueName) => ({
        queueName,
        status: this.initialized ? 'UNAVAILABLE' : 'NOT_INITIALIZED',
        waiting: 0,
        active: 0,
        completed: 0,
        failed: 0,
        delayed: 0,
        workerActive: false,
      }));
    }

    const results: QueueMetricsItem[] = [];
    for (const queueName of QUEUE_NAMES) {
      const queue = this.queues.get(queueName);
      const worker = this.workers.get(queueName);
      if (!queue) {
        results.push({
          queueName,
          status: 'NOT_INITIALIZED',
          waiting: 0,
          active: 0,
          completed: 0,
          failed: 0,
          delayed: 0,
          workerActive: false,
        });
        continue;
      }

      try {
        const counts = await queue.getJobCounts(
          'waiting',
          'active',
          'completed',
          'failed',
          'delayed',
        );
        results.push({
          queueName,
          status: 'READY',
          waiting: counts.waiting ?? 0,
          active: counts.active ?? 0,
          completed: counts.completed ?? 0,
          failed: counts.failed ?? 0,
          delayed: counts.delayed ?? 0,
          workerActive: Boolean(worker?.isRunning()),
        });
      } catch {
        results.push({
          queueName,
          status: 'UNAVAILABLE',
          waiting: 0,
          active: 0,
          completed: 0,
          failed: 0,
          delayed: 0,
          workerActive: false,
        });
      }
    }

    return results;
  }

  async onModuleDestroy(): Promise<void> {
    for (const worker of this.workers.values()) {
      await worker.close().catch(() => undefined);
    }
    this.workers.clear();

    for (const queue of this.queues.values()) {
      await queue.close().catch(() => undefined);
    }
    this.queues.clear();
    this.initialized = false;
  }
}

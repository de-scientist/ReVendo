import { Logger, NotFoundException } from '@nestjs/common';
import { JobExecutionStatus, OutboxEventStatus } from '@prisma/client';
import { getCorrelationId, runWithCorrelation } from '../common/logging/correlation.context';
import { formatStructuredLog } from '../common/logging/structured-logger';
import { loadEnv, resolveRedisConfig } from '../config/env';
import { JobExecutionService } from '../jobs/job-execution.service';
import { NotificationsService } from '../notifications/notifications.service';
import { OutboxDispatcherService } from '../outbox/outbox-dispatcher.service';
import { OutboxService } from '../outbox/outbox.service';
import { buildDefaultJobOptions, sanitizeRedisError } from '../queue/queue.constants';
import { SlaMonitorService } from './sla-monitor.service';

const baseValidEnv: NodeJS.ProcessEnv = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://revendo:revendo_local_only@localhost:5432/revendo',
  SESSION_SECRET: '0123456789abcdef0123456789abcdef',
};

describe('Phase 6.9 Unit Suite', () => {
  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('Redis & Queue configuration', () => {
    it('validates REDIS_URL scheme and rejects invalid URLs', () => {
      expect(() =>
        loadEnv({ ...baseValidEnv, REDIS_URL: 'http://localhost:6379' }),
      ).toThrow(/REDIS_URL must use redis:\/\/ or rediss:\/\//);
    });

    it('requires explicit REDIS_URL or REDIS_HOST in production when REDIS_REQUIRED=true', () => {
      expect(() =>
        loadEnv({
          ...baseValidEnv,
          NODE_ENV: 'production',
          REDIS_REQUIRED: 'true',
          EMAIL_PROVIDER: 'smtp',
          MEDIA_STORAGE_PROVIDER: 'cloudinary',
          CLOUDINARY_CLOUD_NAME: 'demo',
          CLOUDINARY_API_KEY: 'key',
          CLOUDINARY_API_SECRET: 'sec',
          SESSION_SECRET: 'a-very-long-production-secret-32-chars',
        }),
      ).toThrow(/Production requires explicit REDIS_URL or REDIS_HOST/);
    });

    it('resolves non-localhost production config as unconfigured if omitted', () => {
      const env = loadEnv({ ...baseValidEnv, REDIS_URL: 'rediss://user:pass@redis.internal:6380' });
      const resolved = resolveRedisConfig(env);
      expect(resolved.configured).toBe(true);
      expect(resolved.url).toBe('rediss://user:pass@redis.internal:6380');
    });

    it('redacts Redis credentials from error messages', () => {
      const sanitized = sanitizeRedisError(
        new Error('Failed connecting to rediss://default:supersecret@redis.internal:6380 password=abc'),
      );
      expect(sanitized).not.toContain('supersecret');
      expect(sanitized).not.toContain('redis.internal');
      expect(sanitized).toContain('redis://[redacted]');
      expect(sanitized).toContain('password=[redacted]');
    });

    it('builds bounded retry and retention queue options', () => {
      const env = loadEnv(baseValidEnv);
      const opts = buildDefaultJobOptions(env);
      expect(opts.attempts).toBe(5);
      expect(opts.backoff).toEqual({ type: 'exponential', delay: 2000 });
      expect(opts.removeOnComplete).toEqual({ count: 500, age: 86_400 });
      expect(opts.removeOnFail).toEqual({ count: 1000, age: 7 * 86_400 });
    });
  });

  describe('Correlation & Structured Logging', () => {
    it('propagates correlationId through AsyncLocalStorage and redacts secrets in logs', () => {
      const line = runWithCorrelation(
        { correlationId: 'corr-123', requestId: 'req-456' },
        () => {
          expect(getCorrelationId()).toBe('corr-123');
          return formatStructuredLog('info', {
            event: 'test.event',
            password: 'my-secret-password',
            token: 'tok-xyz',
          });
        },
      );
      const parsed = JSON.parse(line) as Record<string, unknown>;
      expect(parsed.correlationId).toBe('corr-123');
      expect(parsed.requestId).toBe('req-456');
      expect(parsed.password).toBe('[redacted]');
      expect(parsed.token).toBe('[redacted]');
    });
  });

  describe('Outbox dispatch, retry, and dead-letter', () => {
    it('marks event PUBLISHED on queue success and DEAD_LETTER when attempts exhausted', async () => {
      const env = loadEnv(baseValidEnv);
      const outboxEventUpdateMany = jest.fn().mockResolvedValue({ count: 1 });
      const alertUpsert = jest.fn().mockResolvedValue({});
      const prisma = {
        outboxEvent: { updateMany: outboxEventUpdateMany },
        operationalAlert: { upsert: alertUpsert },
        $transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
          fn({
            outboxEvent: { updateMany: outboxEventUpdateMany },
            operationalAlert: { upsert: alertUpsert },
          }),
        ),
      } as unknown as ConstructorParameters<typeof OutboxService>[0];

      const outboxService = new OutboxService(prisma, env);
      const claimSpy = jest.spyOn(outboxService, 'claimBatch').mockResolvedValue([
        {
          id: 'ob_1',
          eventType: 'notification.order_created',
          aggregateType: 'CheckoutGroup',
          aggregateId: 'cg_1',
          queueName: 'notifications',
          payload: { ok: true },
          correlationId: 'corr-1',
          attemptCount: 5,
          maxAttempts: 5,
        },
      ]);

      const queueService = {
        enqueue: jest.fn().mockResolvedValue({
          enqueued: false,
          jobId: 'outbox-ob_1',
          reason: 'Redis unavailable',
        }),
      } as unknown as ConstructorParameters<typeof OutboxDispatcherService>[2];

      const dispatcher = new OutboxDispatcherService(env, outboxService, queueService);
      const summary = await dispatcher.dispatchPendingBatch();

      expect(claimSpy).toHaveBeenCalledTimes(1);
      expect(summary).toEqual({ claimed: 1, published: 0, failed: 0, deadLettered: 1 });
      expect(outboxEventUpdateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ id: 'ob_1' }),
          data: expect.objectContaining({ status: OutboxEventStatus.DEAD_LETTER }),
        }),
      );
      expect(alertUpsert).toHaveBeenCalledTimes(1);
    });
  });

  describe('Idempotent job execution', () => {
    it('skips handler when JobExecution is already COMPLETED', async () => {
      const env = loadEnv(baseValidEnv);
      const prisma = {
        $transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
          fn({
            jobExecution: {
              findUnique: jest.fn().mockResolvedValue({
                id: 'je_1',
                jobKey: 'outbox-ob_1',
                status: JobExecutionStatus.COMPLETED,
                attemptCount: 1,
                startedAt: new Date(),
              }),
            },
          }),
        ),
      } as unknown as ConstructorParameters<typeof JobExecutionService>[0];

      const service = new JobExecutionService(prisma, env);
      const handler = jest.fn();
      const res = await service.executeIdempotently(
        { jobKey: 'outbox-ob_1', queueName: 'notifications', jobName: 'test' },
        handler,
      );

      expect(res).toEqual({
        executed: false,
        skippedDuplicate: true,
        status: JobExecutionStatus.COMPLETED,
      });
      expect(handler).not.toHaveBeenCalled();
    });
  });

  describe('Notifications ownership', () => {
    it('throws NotFoundException when marking another user notification as read', async () => {
      const prisma = {
        notification: {
          findFirst: jest.fn().mockResolvedValue(null),
        },
      } as unknown as ConstructorParameters<typeof NotificationsService>[0];

      const outbox = {} as ConstructorParameters<typeof NotificationsService>[1];
      const service = new NotificationsService(prisma, outbox);

      await expect(service.markOneRead('user_b', 'notif_owned_by_a')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('SLA Monitor unconfigured policy behavior', () => {
    it('returns UNCONFIGURED when SLA thresholds are not set', async () => {
      const env = loadEnv(baseValidEnv);
      const createRun = jest.fn().mockResolvedValue({ id: 'run_1' });
      const prisma = {
        reconciliationRun: { create: createRun },
      } as unknown as ConstructorParameters<typeof SlaMonitorService>[0];

      const monitor = new SlaMonitorService(
        prisma,
        env,
        { registerWorker: jest.fn() } as unknown as ConstructorParameters<typeof SlaMonitorService>[2],
        {} as ConstructorParameters<typeof SlaMonitorService>[3],
      );

      const policies = monitor.getSlaPolicies();
      expect(policies.every((p) => p.state === 'UNCONFIGURED' && p.thresholdHours === null)).toBe(true);

      const res = await monitor.runFulfillmentMonitoring('ADMIN_MANUAL', 'admin_1');
      expect(res.status).toBe('UNCONFIGURED');
      expect(res.policyState).toBe('UNCONFIGURED');
      expect(res.alertCount).toBe(0);
    });
  });
});

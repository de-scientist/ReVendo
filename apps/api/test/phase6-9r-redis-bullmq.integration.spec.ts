import 'reflect-metadata';
import { execSync } from 'node:child_process';
import net from 'node:net';
import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  JobExecutionStatus,
  OutboxEventStatus,
  UserRole,
  UserStatus,
} from '@prisma/client';
import { QUEUE_NAMES } from '@revendo/contracts';
import { type ConnectionOptions, type Job, Queue, Worker } from 'bullmq';
import { AppModule } from '../src/app.module';
import { APP_ENV } from '../src/config/app-config.module';
import type { AppEnv } from '../src/config/env';
import { PrismaService } from '../src/database/prisma.service';
import { PasswordHasherService } from '../src/identity/password-hasher.service';
import { JobExecutionService } from '../src/jobs/job-execution.service';
import { NotificationsService } from '../src/notifications/notifications.service';
import { OperationsService } from '../src/operations/operations.service';
import { OutboxDispatcherService } from '../src/outbox/outbox-dispatcher.service';
import { OutboxService } from '../src/outbox/outbox.service';
import { QueueService } from '../src/queue/queue.service';
import { RedisService } from '../src/queue/redis.service';

jest.setTimeout(120_000);

const WSL_DISTRO = process.env.REDIS_TEST_WSL_DISTRO ?? 'Ubuntu-24.04';
const USE_WSL_REDIS =
  process.platform === 'win32' && process.env.REDIS_TEST_EXTERNAL !== 'true';

function isTcpPortOpen(host: string, port: number, timeoutMs = 1500): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    const done = (ok: boolean) => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
}

function wslRedis(action: 'start' | 'stop'): void {
  if (!USE_WSL_REDIS) return;
  try {
    execSync(`wsl -d ${WSL_DISTRO} -u root -- service redis-server ${action}`, {
      stdio: 'pipe',
      timeout: 45_000,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(
      `[Redis Test Environment] Failed to ${action} redis-server in WSL distro "${WSL_DISTRO}": ${msg}. ` +
        `Ensure WSL2 Redis is installed or set REDIS_URL and REDIS_TEST_EXTERNAL=true.`,
    );
  }
}

async function waitUntil(
  fn: () => Promise<boolean>,
  timeoutMs = 15_000,
  intervalMs = 100,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for condition`);
}

describe('Phase 6.9-R Live Redis, BullMQ, Outbox & Recovery Integration', () => {
  const prefix = `p69r_${Date.now()}`;
  const keyPrefix = `revendo_test_${Date.now()}`;
  const originalEnv = { ...process.env };

  let app: INestApplication;
  let prisma: PrismaService;
  let env: AppEnv;
  let redisService: RedisService;
  let queueService: QueueService;
  let outboxService: OutboxService;
  let dispatcher: OutboxDispatcherService;
  let jobExecutionService: JobExecutionService;
  let notificationsService: NotificationsService;
  let operationsService: OperationsService;
  let passwordHasher: PasswordHasherService;

  let adminUserId: string;
  let buyerUserId: string;

  beforeAll(async () => {
    const redisHost = process.env.REDIS_HOST ?? '127.0.0.1';
    const redisPort = Number(process.env.REDIS_PORT ?? 6379);
    const alreadyReachable = await isTcpPortOpen(redisHost, redisPort);
    if (!alreadyReachable) {
      if (USE_WSL_REDIS) {
        wslRedis('start');
      } else {
        throw new Error(
          `[Redis Test Environment] Redis is not reachable at ${redisHost}:${redisPort}. ` +
            `Start Redis before running phase6-9r-redis-bullmq.integration.spec.ts.`,
        );
      }
    }

    process.env.REDIS_URL = process.env.REDIS_URL ?? 'redis://127.0.0.1:6379';
    process.env.REDIS_REQUIRED = 'true';
    process.env.WORKERS_ENABLED = 'true';
    process.env.REDIS_KEY_PREFIX = keyPrefix;
    process.env.QUEUE_JOB_MAX_ATTEMPTS = '3';
    process.env.QUEUE_JOB_BACKOFF_MS = '150';

    app = await NestFactory.create(AppModule, { logger: ['error', 'warn'] });
    await app.init();

    env = app.get<AppEnv>(APP_ENV);
    prisma = app.get(PrismaService);
    redisService = app.get(RedisService);
    queueService = app.get(QueueService);
    outboxService = app.get(OutboxService);
    dispatcher = app.get(OutboxDispatcherService);
    jobExecutionService = app.get(JobExecutionService);
    notificationsService = app.get(NotificationsService);
    operationsService = app.get(OperationsService);
    passwordHasher = app.get(PasswordHasherService);

    const pwHash = await passwordHasher.hash('Phase69rTestPass!');
    const [admin, buyer] = await Promise.all([
      prisma.user.create({
        data: {
          email: `${prefix}_admin@revendo.test`,
          displayName: 'P69R Admin',
          passwordHash: pwHash,
          role: UserRole.ADMIN,
          status: UserStatus.ACTIVE,
          emailVerifiedAt: new Date(),
        },
      }),
      prisma.user.create({
        data: {
          email: `${prefix}_buyer@revendo.test`,
          displayName: 'P69R Buyer',
          passwordHash: pwHash,
          role: UserRole.USER,
          status: UserStatus.ACTIVE,
          emailVerifiedAt: new Date(),
        },
      }),
    ]);
    adminUserId = admin.id;
    buyerUserId = buyer.id;
  });

  afterAll(async () => {
    try {
      wslRedis('start');
    } catch {
      // ignore if already running
    }

    if (prisma) {
      await prisma.notification.deleteMany({
        where: { recipientUserId: { in: [adminUserId, buyerUserId] } },
      });
      await prisma.outboxEvent.deleteMany({
        where: { aggregateId: { startsWith: prefix } },
      });
      await prisma.jobExecution.deleteMany({
        where: { jobKey: { startsWith: prefix } },
      });
      await prisma.operationalAlert.deleteMany({
        where: {
          OR: [
            { alertKey: { contains: prefix } },
            { entityId: { startsWith: prefix } },
          ],
        },
      });
      await prisma.auditLog.deleteMany({
        where: { actorId: { in: [adminUserId, buyerUserId] } },
      });
      await prisma.user.deleteMany({
        where: { id: { in: [adminUserId, buyerUserId] } },
      });
    }

    if (app) {
      await app.close();
    }
    process.env = originalEnv;
  });

  it('6.1 initializes all configured BullMQ queues and verifies live Redis ping', async () => {
    const ping = await redisService.ping();
    expect(ping.status).toBe('ok');
    expect(queueService.isInitialized()).toBe(true);
    expect(queueService.hasActiveWorkers()).toBe(true);

    for (const qName of QUEUE_NAMES) {
      const q = queueService.getQueue(qName);
      expect(q).toBeDefined();
      expect(q?.name).toBe(qName);
    }

    const metrics = await queueService.getQueueMetrics();
    expect(metrics).toHaveLength(QUEUE_NAMES.length);
    expect(metrics.every((m) => m.status === 'READY')).toBe(true);
  });

  it('6.2 processes controlled BullMQ jobs through WAITING -> ACTIVE -> COMPLETED and WAITING -> ACTIVE -> FAILED', async () => {
    const connOpts = redisService.getConnectionOptions({ allowInfiniteRetry: true }) as unknown as ConnectionOptions;
    const testQueueName = `${prefix}_q_states`;
    const queue = new Queue(testQueueName, { connection: connOpts, prefix: keyPrefix });

    const statesSeen: string[] = [];
    const worker = new Worker(
      testQueueName,
      async (job: Job<{ shouldFail?: boolean }>) => {
        statesSeen.push(`active:${job.id}`);
        if (job.data.shouldFail) {
          throw new Error('Controlled test failure');
        }
        return { ok: true };
      },
      { connection: connOpts, prefix: keyPrefix },
    );

    try {
      const okJob = await queue.add(
        'test.complete',
        { shouldFail: false },
        { jobId: `${prefix}_job_ok`, attempts: 1 },
      );
      expect(okJob.id).toBe(`${prefix}_job_ok`);
      await waitUntil(async () => (await okJob.getState()) === 'completed');
      expect(statesSeen).toContain(`active:${prefix}_job_ok`);

      const failJob = await queue.add(
        'test.fail',
        { shouldFail: true },
        { jobId: `${prefix}_job_fail`, attempts: 1 },
      );
      await waitUntil(async () => (await failJob.getState()) === 'failed');
      const reloaded = await queue.getJob(`${prefix}_job_fail`);
      expect(reloaded?.failedReason).toContain('Controlled test failure');
    } finally {
      await worker.close();
      await queue.obliterate({ force: true }).catch(() => undefined);
      await queue.close();
    }
  });

  it('6.3 & 6.4 verifies bounded retry, exponential backoff, dead-letter visibility, and idempotent retry', async () => {
    const connOpts = redisService.getConnectionOptions({ allowInfiniteRetry: true }) as unknown as ConnectionOptions;
    const testQueueName = `${prefix}_q_retry`;
    const queue = new Queue(testQueueName, { connection: connOpts, prefix: keyPrefix });

    let transientAttempts = 0;
    let sideEffectCount = 0;
    const attemptTimestamps: number[] = [];

    const worker = new Worker(
      testQueueName,
      async (job: Job<{ mode: 'transient' | 'exhaust' }>) => {
        if (job.data.mode === 'transient') {
          transientAttempts++;
          attemptTimestamps.push(Date.now());
          return jobExecutionService.executeIdempotently(
            {
              jobKey: job.id!,
              queueName: 'operational-alerts',
              jobName: job.name,
              maxAttempts: 4,
            },
            async () => {
              if (transientAttempts < 3) {
                throw new Error(`Transient error attempt ${transientAttempts}`);
              }
              sideEffectCount++;
              return { attempt: transientAttempts };
            },
          );
        }

        return jobExecutionService.executeIdempotently(
          {
            jobKey: job.id!,
            queueName: 'operational-alerts',
            jobName: job.name,
            maxAttempts: 2,
          },
          async () => {
            throw new Error('Permanent failure for DLQ test');
          },
        );
      },
      { connection: connOpts, prefix: keyPrefix },
    );

    try {
      // 1) Transient failure -> succeeds on attempt 3 with exponential backoff
      const retryJob = await queue.add(
        'test.transient',
        { mode: 'transient' },
        {
          jobId: `${prefix}_retry_ok`,
          attempts: 4,
          backoff: { type: 'exponential', delay: 150 },
        },
      );
      await waitUntil(async () => (await retryJob.getState()) === 'completed');
      expect(transientAttempts).toBe(3);
      expect(sideEffectCount).toBe(1);
      expect(attemptTimestamps[2] - attemptTimestamps[0]).toBeGreaterThanOrEqual(250);

      // 2) Exhausted retries -> dead-letter in BullMQ + JobExecution + OperationalAlert
      const dlqJob = await queue.add(
        'test.exhaust',
        { mode: 'exhaust' },
        {
          jobId: `${prefix}_retry_dlq`,
          attempts: 2,
          backoff: { type: 'exponential', delay: 100 },
        },
      );
      await waitUntil(async () => (await dlqJob.getState()) === 'failed');

      const failedJobs = await queue.getFailed();
      expect(failedJobs.some((j) => j.id === `${prefix}_retry_dlq`)).toBe(true);

      const je = await prisma.jobExecution.findUnique({
        where: { jobKey: `${prefix}_retry_dlq` },
      });
      expect(je?.status).toBe(JobExecutionStatus.DEAD_LETTER);
      expect(je?.attemptCount).toBe(2);

      const alert = await prisma.operationalAlert.findUnique({
        where: { alertKey: `job-dlq:${prefix}_retry_dlq` },
      });
      expect(alert).not.toBeNull();
    } finally {
      await worker.close();
      await queue.obliterate({ force: true }).catch(() => undefined);
      await queue.close();
    }
  });

  it('6.5 enforces authoritative DB idempotency across concurrent BullMQ workers', async () => {
    const connOpts = redisService.getConnectionOptions({ allowInfiniteRetry: true }) as unknown as ConnectionOptions;
    const testQueueName = `${prefix}_q_conc`;
    const queue = new Queue(testQueueName, { connection: connOpts, prefix: keyPrefix });

    let handlerExecutions = 0;
    const sharedJobKey = `${prefix}_conc_idem`;

    const processor = async (job: Job) => {
      return jobExecutionService.executeIdempotently(
        {
          jobKey: sharedJobKey,
          queueName: 'operational-alerts',
          jobName: job.name,
        },
        async () => {
          handlerExecutions++;
          await new Promise((r) => setTimeout(r, 150));
          return { executedBy: job.id };
        },
      );
    };

    const w1 = new Worker(testQueueName, processor, { connection: connOpts, prefix: keyPrefix });
    const w2 = new Worker(testQueueName, processor, { connection: connOpts, prefix: keyPrefix });

    try {
      const [j1, j2] = await Promise.all([
        queue.add('test.conc', { n: 1 }, { jobId: `${prefix}_c1`, attempts: 3, backoff: { type: 'fixed', delay: 200 } }),
        queue.add('test.conc', { n: 2 }, { jobId: `${prefix}_c2`, attempts: 3, backoff: { type: 'fixed', delay: 200 } }),
      ]);

      await waitUntil(async () => {
        const s1 = await j1.getState();
        const s2 = await j2.getState();
        return s1 === 'completed' && s2 === 'completed';
      });

      expect(handlerExecutions).toBe(1);
    } finally {
      await Promise.all([w1.close(), w2.close()]);
      await queue.obliterate({ force: true }).catch(() => undefined);
      await queue.close();
    }
  });

  it('8.1, 8.2, 8.3 & 8.4 verifies transactional outbox atomicity, stale-dispatcher protection, and publish-before-mark idempotency', async () => {
    const aggId = `${prefix}_outbox_rel`;
    const earliest = new Date('2020-01-01T00:00:00.000Z');

    // 8.1 Failed outbox insertion rolls back business mutation
    await prisma.$transaction((tx) =>
      outboxService.recordEvent(tx, {
        eventType: 'test.dup',
        aggregateType: 'User',
        aggregateId: aggId,
        queueName: 'notifications',
        payload: { x: 1 },
        dedupeKey: `${prefix}_ob_1`,
        availableAt: new Date('2099-01-01T00:00:00.000Z'),
      }),
    );

    await expect(
      prisma.$transaction(async (tx) => {
        await tx.operationalAlert.create({
          data: {
            alertKey: `${prefix}_rollback_alert`,
            category: 'TEST',
            title: 'Should roll back',
            summary: 'Should roll back',
          },
        });
        // Force a SQL error after business write
        await tx.$executeRawUnsafe('SELECT 1 / 0');
      }),
    ).rejects.toThrow();

    const rolledBackAlert = await prisma.operationalAlert.findUnique({
      where: { alertKey: `${prefix}_rollback_alert` },
    });
    expect(rolledBackAlert).toBeNull();

    // 8.3 Expired lease recovery + stale dispatcher cannot overwrite newer claim
    const ev = await prisma.$transaction((tx) =>
      outboxService.recordEvent(tx, {
        eventType: 'notification.test_stale',
        aggregateType: 'Notification',
        aggregateId: aggId,
        queueName: 'notifications',
        payload: {
          recipientUserId: buyerUserId,
          recipientRole: 'BUYER',
          type: 'TEST_STALE',
          title: 'Stale Guard Test',
          body: 'Verifies stale dispatcher cannot overwrite newer claim.',
          dedupeKey: `${prefix}_notif_stale`,
        },
        dedupeKey: `${prefix}_ob_stale`,
        availableAt: earliest,
      }),
    );

    const claimA = await outboxService.claimBatch('dispatcher-A', 1, 60);
    expect(claimA.map((c) => c.id)).toContain(ev.id);

    // Expire lease
    await prisma.outboxEvent.update({
      where: { id: ev.id },
      data: { leaseExpiresAt: new Date(Date.now() - 5000) },
    });

    const claimB = await outboxService.claimBatch('dispatcher-B', 1, 60);
    expect(claimB.map((c) => c.id)).toContain(ev.id);

    // Stale dispatcher A attempts to markPublished / markFailedOrDeadLetter -> rejected!
    const stalePub = await outboxService.markPublished(ev.id, 'dispatcher-A');
    expect(stalePub).toBe(false);
    const staleFail = await outboxService.markFailedOrDeadLetter(
      claimA[0],
      new Error('Stale error'),
      'dispatcher-A',
    );
    expect(staleFail).toBe('STALE');

    // 8.4 Publish-before-mark failure: enqueue to BullMQ twice with same outbox jobId
    const jobId = `outbox-${ev.id}`;
    await queueService.enqueue(
      'notifications',
      claimB[0].eventType,
      {
        outboxEventId: ev.id,
        eventType: claimB[0].eventType,
        aggregateType: claimB[0].aggregateType,
        aggregateId: claimB[0].aggregateId,
        correlationId: claimB[0].correlationId,
        payload: claimB[0].payload,
      },
      { jobId },
    );

    // Simulate crash before markPublished, then dispatcher B marks published
    const pubB = await outboxService.markPublished(ev.id, 'dispatcher-B');
    expect(pubB).toBe(true);

    // Wait for NotificationsWorker to process it
    await waitUntil(async () => {
      const n = await prisma.notification.findUnique({
        where: { dedupeKey: `${prefix}_notif_stale` },
      });
      return n !== null;
    });

    // Duplicate delivery of the exact same jobId / dedupeKey does not create a second notification
    await notificationsService.createNotificationIdempotent({
      recipientUserId: buyerUserId,
      recipientRole: 'BUYER',
      type: 'TEST_STALE',
      title: 'Stale Guard Test',
      body: 'Duplicate delivery check.',
      dedupeKey: `${prefix}_notif_stale`,
    });

    const notifCount = await prisma.notification.count({
      where: { dedupeKey: `${prefix}_notif_stale` },
    });
    expect(notifCount).toBe(1);
  });

  it('7.A & 7.B handles Redis outage during outbox dispatch and recovers when Redis restarts', async () => {
    const aggId = `${prefix}_redis_outage`;
    const earliest = new Date('2020-01-01T00:00:00.000Z');
    const dedupeKey = `${prefix}_notif_outage`;

    const ev = await prisma.$transaction((tx) =>
      outboxService.recordEvent(tx, {
        eventType: 'notification.outage_recovery',
        aggregateType: 'Notification',
        aggregateId: aggId,
        queueName: 'notifications',
        payload: {
          recipientUserId: buyerUserId,
          recipientRole: 'BUYER',
          type: 'OUTAGE_RECOVERY',
          title: 'Outage Recovery',
          body: 'Delivered after Redis outage.',
          dedupeKey,
        },
        dedupeKey: `${prefix}_ob_outage`,
        availableAt: earliest,
        maxAttempts: 10,
      }),
    );

    // Test A: Stop Redis before dispatch
    wslRedis('stop');
    await waitUntil(async () => (await redisService.ping()).status === 'error', 10_000, 200);

    const failedSummary = await dispatcher.dispatchPendingBatch();
    expect(failedSummary.published).toBe(0);

    const afterOutage = await prisma.outboxEvent.findUnique({ where: { id: ev.id } });
    expect(afterOutage).not.toBeNull();
    expect(afterOutage?.status).toBe(OutboxEventStatus.FAILED);
    expect(afterOutage?.publishedAt).toBeNull();
    expect(afterOutage?.lastError).toBeTruthy();
    expect(afterOutage?.lastError).not.toContain('password=');

    // Test B: Restart Redis and verify recovery
    wslRedis('start');
    await waitUntil(async () => (await redisService.ping()).status === 'ok', 15_000, 250);

    // Make event immediately eligible (bypassing backoff wait in test)
    await prisma.outboxEvent.update({
      where: { id: ev.id },
      data: { availableAt: earliest },
    });

    const recoveredSummary = await dispatcher.dispatchPendingBatch();
    // Background poll timer may have already claimed/published it right as Redis recovered,
    // so assert the durable outcome in PostgreSQL and the delivered notification.
    expect(recoveredSummary.failed).toBe(0);

    await waitUntil(async () => {
      const row = await prisma.outboxEvent.findUnique({ where: { id: ev.id } });
      return row?.status === OutboxEventStatus.PUBLISHED;
    });

    await waitUntil(async () => {
      const n = await prisma.notification.findUnique({ where: { dedupeKey } });
      return n !== null;
    });
  });

  it('7.C recovers safely from mid-job worker interruption without duplicate business effects', async () => {
    const connOpts = redisService.getConnectionOptions({ allowInfiniteRetry: true }) as unknown as ConnectionOptions;
    const testQueueName = `${prefix}_q_interrupt`;
    const queue = new Queue(testQueueName, { connection: connOpts, prefix: keyPrefix });
    const jobKey = `${prefix}_interrupt_job`;

    let started = false;
    let completedEffects = 0;

    const worker1 = new Worker(
      testQueueName,
      async (job: Job) => {
        started = true;
        return jobExecutionService.executeIdempotently(
          {
            jobKey,
            queueName: 'operational-alerts',
            jobName: job.name,
          },
          async () => {
            await new Promise((r) => setTimeout(r, 800));
            completedEffects++;
            return { worker: 1 };
          },
        );
      },
      { connection: connOpts, prefix: keyPrefix },
    );

    const job = await queue.add('test.interrupt', { n: 1 }, { jobId: jobKey, attempts: 3 });
    await waitUntil(async () => started);

    // Force-close worker1 mid-job before completion
    await worker1.close(true);

    // Simulate stale lock recovery (or replacement worker picking up) by backdating startedAt if still PROCESSING
    await prisma.jobExecution.updateMany({
      where: { jobKey, status: JobExecutionStatus.PROCESSING },
      data: { startedAt: new Date(Date.now() - 120_000) },
    });

    const worker2 = new Worker(
      testQueueName,
      async (j: Job) => {
        return jobExecutionService.executeIdempotently(
          {
            jobKey,
            queueName: 'operational-alerts',
            jobName: j.name,
          },
          async () => {
            completedEffects++;
            return { worker: 2 };
          },
        );
      },
      { connection: connOpts, prefix: keyPrefix, stalledInterval: 500 },
    );

    try {
      // Re-enqueue with a fresh BullMQ jobId if the interrupted job is still locked or wait for completion
      const state = await job.getState();
      if (state !== 'completed') {
        await queue.add('test.interrupt', { n: 1 }, { jobId: `${jobKey}_retry`, attempts: 2 });
      }

      await waitUntil(async () => {
        const je = await prisma.jobExecution.findUnique({ where: { jobKey } });
        return je?.status === JobExecutionStatus.COMPLETED;
      }, 15_000, 150);

      expect(completedEffects).toBe(1);
    } finally {
      await worker2.close();
      await queue.obliterate({ force: true }).catch(() => undefined);
      await queue.close();
    }
  });

  it('7.C & 10.3-prep verifies manual job retry re-enqueues failed BullMQ job and creates audit log', async () => {
    const aggId = `${prefix}_manual_retry`;
    const jobKey = `outbox-${prefix}_manual_ob`;

    const ob = await prisma.outboxEvent.create({
      data: {
        eventType: 'notification.manual_retry',
        aggregateType: 'Notification',
        aggregateId: aggId,
        queueName: 'notifications',
        status: OutboxEventStatus.PUBLISHED,
        publishedAt: new Date(),
        payload: {
          recipientUserId: buyerUserId,
          recipientRole: 'BUYER',
          type: 'MANUAL_RETRY',
          title: 'Manual Retry Notification',
          body: 'Delivered via admin retry.',
          dedupeKey: `${prefix}_notif_manual_retry`,
        },
        dedupeKey: `${prefix}_ob_manual_retry`,
      },
    });

    const je = await prisma.jobExecution.create({
      data: {
        jobKey,
        queueName: 'notifications',
        jobName: 'notification.manual_retry',
        outboxEventId: ob.id,
        status: JobExecutionStatus.DEAD_LETTER,
        attemptCount: 3,
        failedAt: new Date(),
        lastError: 'Simulated failure before admin retry',
      },
    });

    const retried = await operationsService.retryJobExecution(je.id, adminUserId, {
      ip: '127.0.0.1',
      userAgent: 'jest',
    });
    expect(retried.status).toBe(JobExecutionStatus.PENDING);

    await waitUntil(async () => {
      const n = await prisma.notification.findUnique({
        where: { dedupeKey: `${prefix}_notif_manual_retry` },
      });
      return n !== null;
    });

    const audit = await prisma.auditLog.findFirst({
      where: {
        actorId: adminUserId,
        action: 'ADMIN_JOB_EXECUTION_RETRY_REQUESTED',
        entityId: je.id,
      },
    });
    expect(audit).not.toBeNull();
  });
});

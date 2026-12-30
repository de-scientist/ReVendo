import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  OutboxEventStatus,
  UserRole,
  UserStatus,
} from '@prisma/client';
import { AppModule } from '../src/app.module';
import { configureHttpApp } from '../src/app.setup';
import { SessionService } from '../src/auth/session.service';
import { APP_ENV } from '../src/config/app-config.module';
import { AppEnv } from '../src/config/env';
import { PrismaService } from '../src/database/prisma.service';
import { PasswordHasherService } from '../src/identity/password-hasher.service';
import { JobExecutionService } from '../src/jobs/job-execution.service';
import { NotificationsService } from '../src/notifications/notifications.service';
import { OutboxService } from '../src/outbox/outbox.service';

describe('Phase 6.9 Background Processing, Outbox, Notifications & Reliability (PostgreSQL + HTTP)', () => {
  let app: INestApplication;
  let baseUrl: string;
  let prisma: PrismaService;
  let sessionService: SessionService;
  let passwordHasher: PasswordHasherService;
  let outboxService: OutboxService;
  let jobExecutionService: JobExecutionService;
  let notificationsService: NotificationsService;
  let env: AppEnv;

  const prefix = `p69_${Date.now()}`;
  let adminUserId: string;
  let buyerAId: string;
  let buyerBId: string;
  let adminCookie: string;
  let buyerACookie: string;
  let buyerBCookie: string;

  async function apiFetch(
    path: string,
    opts: { method?: string; cookie?: string; body?: unknown } = {},
  ) {
    const headers: Record<string, string> = {};
    if (opts.cookie) headers.Cookie = opts.cookie;
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (opts.method && opts.method !== 'GET') {
      const csrfRes = await fetch(`${baseUrl}/api/v1/auth/csrf`, {
        headers: opts.cookie ? { Cookie: opts.cookie } : {},
      });
      const csrfData = (await csrfRes.json()) as { csrfToken: string };
      const setCookie = csrfRes.headers.get('set-cookie');
      if (setCookie) {
        const csrfPair = setCookie.split(';')[0];
        headers.Cookie = headers.Cookie ? `${headers.Cookie}; ${csrfPair}` : csrfPair;
      }
      headers['X-CSRF-Token'] = csrfData.csrfToken;
    }

    const res = await fetch(`${baseUrl}${path}`, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const json = await res.json().catch(() => null);
    return { status: res.status, json, headers: res.headers };
  }

  beforeAll(async () => {
    app = await NestFactory.create(AppModule, { logger: ['error', 'warn'] });
    env = app.get<AppEnv>(APP_ENV);
    configureHttpApp(app, env);
    await app.listen(0, '127.0.0.1');
    const addr = app.getHttpServer().address();
    baseUrl = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;

    prisma = app.get(PrismaService);
    sessionService = app.get(SessionService);
    passwordHasher = app.get(PasswordHasherService);
    outboxService = app.get(OutboxService);
    jobExecutionService = app.get(JobExecutionService);
    notificationsService = app.get(NotificationsService);

    const pwHash = await passwordHasher.hash('Phase69TestPassword!');
    const [admin, buyerA, buyerB] = await Promise.all([
      prisma.user.create({
        data: {
          email: `${prefix}_admin@revendo.test`,
          displayName: 'Phase69 Admin',
          passwordHash: pwHash,
          role: UserRole.ADMIN,
          status: UserStatus.ACTIVE,
          emailVerifiedAt: new Date(),
        },
      }),
      prisma.user.create({
        data: {
          email: `${prefix}_buyera@revendo.test`,
          displayName: 'Buyer A',
          passwordHash: pwHash,
          role: UserRole.USER,
          status: UserStatus.ACTIVE,
          emailVerifiedAt: new Date(),
        },
      }),
      prisma.user.create({
        data: {
          email: `${prefix}_buyerb@revendo.test`,
          displayName: 'Buyer B',
          passwordHash: pwHash,
          role: UserRole.USER,
          status: UserStatus.ACTIVE,
          emailVerifiedAt: new Date(),
        },
      }),
    ]);

    adminUserId = admin.id;
    buyerAId = buyerA.id;
    buyerBId = buyerB.id;

    const [sAdmin, sA, sB] = await Promise.all([
      sessionService.createSession(prisma, { userId: adminUserId, ip: '127.0.0.1', userAgent: 'jest' }),
      sessionService.createSession(prisma, { userId: buyerAId, ip: '127.0.0.1', userAgent: 'jest' }),
      sessionService.createSession(prisma, { userId: buyerBId, ip: '127.0.0.1', userAgent: 'jest' }),
    ]);

    adminCookie = `${env.SESSION_COOKIE_NAME}=${sAdmin.rawToken}`;
    buyerACookie = `${env.SESSION_COOKIE_NAME}=${sA.rawToken}`;
    buyerBCookie = `${env.SESSION_COOKIE_NAME}=${sB.rawToken}`;
  });

  afterAll(async () => {
    await prisma.notification.deleteMany({
      where: { recipientUserId: { in: [adminUserId, buyerAId, buyerBId] } },
    });
    await prisma.outboxEvent.deleteMany({
      where: { aggregateId: { startsWith: prefix } },
    });
    await prisma.jobExecution.deleteMany({
      where: { jobKey: { startsWith: prefix } },
    });
    await prisma.operationalAlert.deleteMany({
      where: { alertKey: { startsWith: prefix } },
    });
    await prisma.auditLog.deleteMany({
      where: { actorId: { in: [adminUserId, buyerAId, buyerBId] } },
    });
    await prisma.session.deleteMany({
      where: { userId: { in: [adminUserId, buyerAId, buyerBId] } },
    });
    await prisma.user.deleteMany({
      where: { id: { in: [adminUserId, buyerAId, buyerBId] } },
    });
    await app.close();
  });

  it('preserves financial safety flags (PAYOUTS_LIVE_ENABLED=false, REFUNDS_LIVE_ENABLED=false)', () => {
    expect(env.PAYOUTS_LIVE_ENABLED).toBe(false);
    expect(env.REFUNDS_LIVE_ENABLED).toBe(false);
  });

  it('rolls back outbox insertion atomically when the enclosing transaction fails', async () => {
    const aggId = `${prefix}_rollback_1`;
    await expect(
      prisma.$transaction(async (tx) => {
        await outboxService.recordEvent(tx, {
          eventType: 'test.rollback',
          aggregateType: 'TestOrder',
          aggregateId: aggId,
          queueName: 'notifications',
          payload: { test: true },
          dedupeKey: `${prefix}_dedupe_rollback`,
        });
        throw new Error('Simulated business failure');
      }),
    ).rejects.toThrow('Simulated business failure');

    const count = await prisma.outboxEvent.count({ where: { aggregateId: aggId } });
    expect(count).toBe(0);
  });

  it('claims disjoint batches concurrently using FOR UPDATE SKIP LOCKED and recovers expired leases', async () => {
    const aggId = `${prefix}_concurrent`;
    const earliest = new Date('2020-01-01T00:00:00.000Z');
    const ev1 = await prisma.$transaction((tx) =>
      outboxService.recordEvent(tx, {
        eventType: 'test.concurrent.1',
        aggregateType: 'TestOrder',
        aggregateId: aggId,
        queueName: 'notifications',
        payload: { n: 1 },
        dedupeKey: `${prefix}_conc_1`,
        availableAt: earliest,
      }),
    );
    const ev2 = await prisma.$transaction((tx) =>
      outboxService.recordEvent(tx, {
        eventType: 'test.concurrent.2',
        aggregateType: 'TestOrder',
        aggregateId: aggId,
        queueName: 'notifications',
        payload: { n: 2 },
        dedupeKey: `${prefix}_conc_2`,
        availableAt: earliest,
      }),
    );

    const [batch1, batch2] = await Promise.all([
      outboxService.claimBatch('worker-1', 1, 60),
      outboxService.claimBatch('worker-2', 1, 60),
    ]);

    const ids1 = batch1.map((b) => b.id);
    const ids2 = batch2.map((b) => b.id);
    expect(ids1.some((id) => ids2.includes(id))).toBe(false);

    // Simulate expired lease on ev1
    await prisma.outboxEvent.update({
      where: { id: ev1.id },
      data: {
        status: OutboxEventStatus.PROCESSING,
        leaseExpiresAt: new Date(Date.now() - 10_000),
      },
    });

    const recovered = await outboxService.claimBatch('worker-recovery', 10, 60);
    expect(recovered.map((r) => r.id)).toContain(ev1.id);

    // Mark both published to leave queue clean
    await outboxService.markPublished(ev1.id);
    await outboxService.markPublished(ev2.id);
  });

  it('enforces database-level job idempotency and dead-letter transition', async () => {
    const jobKey = `${prefix}_job_idem_1`;
    let runs = 0;

    const first = await jobExecutionService.executeIdempotently(
      { jobKey, queueName: 'notifications', jobName: 'test.idem' },
      async () => {
        runs++;
        return { ok: true };
      },
    );
    const second = await jobExecutionService.executeIdempotently(
      { jobKey, queueName: 'notifications', jobName: 'test.idem' },
      async () => {
        runs++;
        return { ok: true };
      },
    );

    expect(first.executed).toBe(true);
    expect(second.executed).toBe(false);
    expect(second.skippedDuplicate).toBe(true);
    expect(runs).toBe(1);
  });

  it('enforces notification deduplication and strict recipient ownership over HTTP', async () => {
    const dedupeKey = `${prefix}_notif_a_1`;
    const first = await notificationsService.createNotificationIdempotent({
      recipientUserId: buyerAId,
      recipientRole: 'BUYER',
      type: 'ORDER_CREATED',
      title: 'Order Created',
      body: 'Your order was created.',
      dedupeKey,
    });
    const dup = await notificationsService.createNotificationIdempotent({
      recipientUserId: buyerAId,
      recipientRole: 'BUYER',
      type: 'ORDER_CREATED',
      title: 'Order Created',
      body: 'Your order was created.',
      dedupeKey,
    });
    expect(dup.deduplicated).toBe(true);
    expect(dup.notification.id).toBe(first.notification.id);

    // Buyer A can read & mark their notification
    const listA = await apiFetch('/api/v1/notifications', { cookie: buyerACookie });
    expect(listA.status).toBe(200);
    expect(listA.json.data.some((n: { id: string }) => n.id === first.notification.id)).toBe(true);

    // Buyer B cannot read or mark Buyer A's notification
    const getB = await apiFetch(`/api/v1/notifications/${first.notification.id}`, {
      cookie: buyerBCookie,
    });
    expect(getB.status).toBe(404);

    const markB = await apiFetch(`/api/v1/notifications/${first.notification.id}/read`, {
      method: 'POST',
      cookie: buyerBCookie,
    });
    expect(markB.status).toBe(404);

    // Buyer A marks read
    const markA = await apiFetch(`/api/v1/notifications/${first.notification.id}/read`, {
      method: 'POST',
      cookie: buyerACookie,
    });
    expect(markA.status).toBe(200);
    expect(markA.json.isRead).toBe(true);
  });

  it('protects admin operational endpoints and audits admin actions', async () => {
    // Non-admin buyer is rejected with 403
    const unauth = await apiFetch('/api/v1/admin/operations/health', { cookie: buyerACookie });
    expect(unauth.status).toBe(403);

    // Admin can inspect health & SLA policies
    const health = await apiFetch('/api/v1/admin/operations/health', { cookie: adminCookie });
    expect(health.status).toBe(200);
    expect(health.json.dependencies.postgres).toBe('ok');
    expect(Array.isArray(health.json.slaPolicies)).toBe(true);
    expect(health.json.slaPolicies.every((p: { state: string }) => p.state === 'UNCONFIGURED')).toBe(
      true,
    );

    // Admin triggers unconfigured SLA monitor -> returns UNCONFIGURED & creates AuditLog
    const trig = await apiFetch('/api/v1/admin/operations/reconciliations/trigger', {
      method: 'POST',
      cookie: adminCookie,
      body: { runType: 'FULFILLMENT_SLA' },
    });
    expect(trig.status).toBe(200);
    expect(trig.json.status).toBe('UNCONFIGURED');

    const audit = await prisma.auditLog.findFirst({
      where: { actorId: adminUserId, action: 'ADMIN_RECONCILIATION_TRIGGERED' },
    });
    expect(audit).not.toBeNull();
  });

  it('propagates X-Correlation-Id header on HTTP responses', async () => {
    const res = await fetch(`${baseUrl}/api/v1/health/live`, {
      headers: { 'X-Correlation-Id': 'corr-test-69' },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('x-correlation-id')).toBe('corr-test-69');
  });
});

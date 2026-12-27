import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ThrottlerStorage } from '@nestjs/throttler';
import { AccountTokenPurpose, UserRole, UserStatus } from '@prisma/client';
import { RecoveryMessageResponseSchema } from '@revendo/contracts';
import { AppModule } from '../src/app.module';
import { configureHttpApp } from '../src/app.setup';
import { APP_ENV } from '../src/config/app-config.module';
import { AppEnv } from '../src/config/env';
import { PrismaService } from '../src/database/prisma.service';
import { TestEmailAdapter } from '../src/email/email.adapters';
import { PasswordHasherService } from '../src/identity/password-hasher.service';
import { TokenHasherService } from '../src/identity/token-hasher.service';

interface CsrfSession {
  csrfToken: string;
  csrfCookie: string;
}

describe('Phase 2.4 Account Recovery & Verification Resend (PostgreSQL + HTTP)', () => {
  let app: INestApplication;
  let baseUrl: string;
  let prisma: PrismaService;
  let testEmailAdapter: TestEmailAdapter;
  let passwordHasher: PasswordHasherService;
  let tokenHasher: TokenHasherService;
  let throttlerStorage: ThrottlerStorage;
  let env: AppEnv;
  const createdEmails: string[] = [];

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.EMAIL_PROVIDER = 'test';
    process.env.WEB_ORIGIN = 'http://localhost:3000';
    process.env.CORS_ORIGINS = 'http://localhost:3000,https://revendo.co.ke';
    process.env.SESSION_SECRET =
      process.env.SESSION_SECRET ?? 'test-session-secret-at-least-32-chars!!';

    app = await NestFactory.create(AppModule, { logger: false });
    env = app.get<AppEnv>(APP_ENV);
    configureHttpApp(app, env);
    await app.listen(0, '127.0.0.1');

    const address = app.getHttpServer().address() as { port: number };
    baseUrl = `http://127.0.0.1:${address.port}/api/v1`;
    prisma = app.get(PrismaService);
    testEmailAdapter = app.get(TestEmailAdapter);
    passwordHasher = app.get(PasswordHasherService);
    tokenHasher = app.get(TokenHasherService);
    throttlerStorage = app.get(ThrottlerStorage);
  });

  function clearThrottler(): void {
    const internalStorage = throttlerStorage as unknown as {
      _storage?: Map<string, unknown>;
      hitExpirations?: Map<string, unknown>;
    };
    internalStorage._storage?.clear();
    internalStorage.hitExpirations?.clear();
  }

  afterEach(async () => {
    jest.restoreAllMocks();
    testEmailAdapter.clear();
    clearThrottler();
    if (createdEmails.length === 0) return;

    const users = await prisma.user.findMany({
      where: { email: { in: createdEmails } },
      select: { id: true },
    });
    const ids = users.map((u) => u.id);
    if (ids.length > 0) {
      await prisma.auditLog.deleteMany({
        where: { OR: [{ actorId: { in: ids } }, { entityId: { in: ids } }] },
      });
      await prisma.accountToken.deleteMany({ where: { userId: { in: ids } } });
      await prisma.session.deleteMany({ where: { userId: { in: ids } } });
      await prisma.sellerProfile.deleteMany({ where: { userId: { in: ids } } });
      await prisma.user.deleteMany({ where: { id: { in: ids } } });
    }
    createdEmails.length = 0;
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  async function fetchCsrf(origin = 'http://localhost:3000'): Promise<CsrfSession> {
    const res = await fetch(`${baseUrl}/auth/csrf`, {
      method: 'GET',
      headers: { Origin: origin },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { csrfToken: string };
    const setCookies = res.headers.getSetCookie();
    const csrfCookieLine = setCookies.find((c) => c.startsWith(`${env.CSRF_COOKIE_NAME}=`));
    expect(csrfCookieLine).toBeDefined();
    return { csrfToken: body.csrfToken, csrfCookie: csrfCookieLine!.split(';')[0] };
  }

  async function postJson(
    path: string,
    body: Record<string, unknown>,
    csrf?: CsrfSession,
    extraHeaders: Record<string, string> = {},
  ): Promise<Response> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Origin: 'http://localhost:3000',
      ...extraHeaders,
    };
    if (csrf) {
      headers.Cookie = csrf.csrfCookie;
      headers['X-CSRF-Token'] = csrf.csrfToken;
    }
    return fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
  }

  function extractLatestTokenFromOutbox(): string {
    const outbox = testEmailAdapter.getOutbox();
    expect(outbox.length).toBeGreaterThan(0);
    const last = outbox[outbox.length - 1];
    const match = last.text.match(/token=([^\s&]+)/);
    expect(match).not.toBeNull();
    return decodeURIComponent(match![1]);
  }

  function uniqueEmail(prefix: string): string {
    const email =
      `${prefix}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}@revendo.co.ke`.toLowerCase();
    createdEmails.push(email);
    return email;
  }

  async function createUser(
    prefix: string,
    status: UserStatus,
    password = 'initial-strong-password-2026',
  ) {
    const email = uniqueEmail(prefix);
    const passwordHash = await passwordHasher.hash(password);
    return prisma.user.create({
      data: {
        email,
        passwordHash,
        displayName: 'Recovery Test User',
        role: UserRole.USER,
        status,
        emailVerifiedAt: status === UserStatus.ACTIVE ? new Date() : null,
      },
    });
  }

  async function loginAndGetSessionCookie(email: string, password: string): Promise<string> {
    const csrf = await fetchCsrf();
    const res = await postJson('/auth/login', { email, password }, csrf);
    expect(res.status).toBe(200);
    const sidLine = res.headers
      .getSetCookie()
      .find((c) => c.startsWith(`${env.SESSION_COOKIE_NAME}=`));
    expect(sidLine).toBeDefined();
    return sidLine!.split(';')[0];
  }

  it('completes full password recovery lifecycle, revokes all prior sessions, and blocks token reuse', async () => {
    const oldPassword = 'old-nairobi-password-2026';
    const newPassword = 'new-mombasa-password-2026';
    const user = await createUser('recover-full', UserStatus.ACTIVE, oldPassword);

    // Sign in on two separate sessions/devices before reset.
    const sessionA = await loginAndGetSessionCookie(user.email, oldPassword);
    const sessionB = await loginAndGetSessionCookie(user.email, oldPassword);

    const csrf = await fetchCsrf();
    const reqRes = await postJson(
      '/auth/password-reset/request',
      { email: `  ${user.email.toUpperCase()}  ` },
      csrf,
    );
    expect(reqRes.status).toBe(202);
    const reqBody = (await reqRes.json()) as Record<string, unknown>;
    expect(RecoveryMessageResponseSchema.safeParse(reqBody).success).toBe(true);
    expect(reqBody.token).toBeUndefined();

    // Unknown email returns identical status & response structure.
    const unknownRes = await postJson(
      '/auth/password-reset/request',
      { email: 'nonexistent.user@revendo.co.ke' },
      csrf,
    );
    expect(unknownRes.status).toBe(202);
    expect(await unknownRes.json()).toEqual(reqBody);

    const rawToken = extractLatestTokenFromOutbox();
    const storedToken = await prisma.accountToken.findUnique({
      where: { tokenHash: tokenHasher.hashToken(rawToken) },
    });
    expect(storedToken).not.toBeNull();
    expect(storedToken!.purpose).toBe(AccountTokenPurpose.PASSWORD_RESET);
    expect(storedToken!.consumedAt).toBeNull();

    // Complete password reset.
    const completeRes = await postJson(
      '/auth/password-reset/complete',
      { token: rawToken, password: newPassword },
      csrf,
    );
    expect(completeRes.status).toBe(200);
    // Must not silently create a session cookie.
    expect(
      completeRes.headers.getSetCookie().some((c) => c.startsWith(`${env.SESSION_COOKIE_NAME}=`)),
    ).toBe(false);

    const consumedToken = await prisma.accountToken.findUnique({
      where: { id: storedToken!.id },
    });
    expect(consumedToken!.consumedAt).not.toBeNull();

    // Both prior sessions must be revoked with PASSWORD_RESET and rejected on protected endpoints.
    const sessions = await prisma.session.findMany({ where: { userId: user.id } });
    expect(sessions.length).toBe(2);
    expect(sessions.every((s) => s.revokedAt !== null && s.revokedReason === 'PASSWORD_RESET')).toBe(
      true,
    );

    for (const cookie of [sessionA, sessionB]) {
      const meRes = await fetch(`${baseUrl}/auth/me`, { headers: { Cookie: cookie } });
      expect(meRes.status).toBe(401);
      const profileRes = await fetch(`${baseUrl}/account/profile`, { headers: { Cookie: cookie } });
      expect(profileRes.status).toBe(401);
    }

    // Old password rejected, new password accepted.
    const oldLoginRes = await postJson('/auth/login', { email: user.email, password: oldPassword }, csrf);
    expect(oldLoginRes.status).toBe(401);

    const newLoginRes = await postJson('/auth/login', { email: user.email, password: newPassword }, csrf);
    expect(newLoginRes.status).toBe(200);

    // Reusing the same reset token fails and writes PASSWORD_RESET_REJECTED audit log.
    const reuseRes = await postJson(
      '/auth/password-reset/complete',
      { token: rawToken, password: 'another-password-2026' },
      csrf,
    );
    expect(reuseRes.status).toBe(400);

    const audits = await prisma.auditLog.findMany({
      where: { actorId: user.id },
      orderBy: { createdAt: 'asc' },
    });
    const actions = audits.map((a) => a.action);
    expect(actions).toContain('PASSWORD_RESET_REQUESTED');
    expect(actions).toContain('PASSWORD_RESET_SUCCEEDED');
    expect(actions).toContain('PASSWORD_RESET_REJECTED');
  });

  it('rejects expired, revoked, and wrong-purpose tokens and invalidates older reset tokens on reissue', async () => {
    const user = await createUser('recover-tokens', UserStatus.ACTIVE);
    const csrf = await fetchCsrf();

    // Also attach an EMAIL_VERIFICATION token to ensure reset reissue does not revoke it.
    const unrelatedVerif = tokenHasher.generateToken();
    await prisma.accountToken.create({
      data: {
        userId: user.id,
        purpose: AccountTokenPurpose.EMAIL_VERIFICATION,
        tokenHash: unrelatedVerif.tokenHash,
        expiresAt: new Date(Date.now() + 3_600_000),
      },
    });

    // Wrong-purpose token cannot reset password.
    const wrongPurposeRes = await postJson(
      '/auth/password-reset/complete',
      { token: unrelatedVerif.rawToken, password: 'new-strong-password-2026' },
      csrf,
    );
    expect(wrongPurposeRes.status).toBe(400);

    // Request first reset token, then request second reset token.
    await postJson('/auth/password-reset/request', { email: user.email }, csrf);
    const firstToken = extractLatestTokenFromOutbox();

    await postJson('/auth/password-reset/request', { email: user.email }, csrf);
    const secondToken = extractLatestTokenFromOutbox();
    expect(secondToken).not.toBe(firstToken);

    // Unrelated EMAIL_VERIFICATION token must remain unrevoked.
    const verifRecord = await prisma.accountToken.findUnique({
      where: { tokenHash: unrelatedVerif.tokenHash },
    });
    expect(verifRecord!.revokedAt).toBeNull();

    // First (revoked) reset token must fail.
    const revokedRes = await postJson(
      '/auth/password-reset/complete',
      { token: firstToken, password: 'new-strong-password-2026' },
      csrf,
    );
    expect(revokedRes.status).toBe(400);

    // Expired reset token must fail.
    const expired = tokenHasher.generateToken();
    await prisma.accountToken.create({
      data: {
        userId: user.id,
        purpose: AccountTokenPurpose.PASSWORD_RESET,
        tokenHash: expired.tokenHash,
        expiresAt: new Date(Date.now() - 60_000),
      },
    });
    const expiredRes = await postJson(
      '/auth/password-reset/complete',
      { token: expired.rawToken, password: 'new-strong-password-2026' },
      csrf,
    );
    expect(expiredRes.status).toBe(400);

    // Second (latest) reset token still works.
    const okRes = await postJson(
      '/auth/password-reset/complete',
      { token: secondToken, password: 'new-strong-password-2026' },
      csrf,
    );
    expect(okRes.status).toBe(200);
  });

  it('prevents account enumeration across pending, suspended, deactivated, and unknown accounts', async () => {
    const pending = await createUser('enum-pending', UserStatus.PENDING_VERIFICATION);
    const suspended = await createUser('enum-suspended', UserStatus.SUSPENDED);
    const deactivated = await createUser('enum-deactivated', UserStatus.DEACTIVATED);
    const csrf = await fetchCsrf();

    const resetResponses = [];
    for (const email of [pending.email, suspended.email, deactivated.email, 'nobody@revendo.co.ke']) {
      clearThrottler();
      const res = await postJson('/auth/password-reset/request', { email }, csrf);
      resetResponses.push({ status: res.status, body: await res.json() });
    }
    for (const r of resetResponses) {
      expect(r.status).toBe(202);
      expect(r.body).toEqual(resetResponses[0].body);
    }
    expect(testEmailAdapter.getOutbox()).toHaveLength(0);

    // Same for verification-email resend on active, suspended, deactivated, and unknown.
    const active = await createUser('enum-active', UserStatus.ACTIVE);
    const resendResponses = [];
    for (const email of [active.email, suspended.email, deactivated.email, 'nobody@revendo.co.ke']) {
      clearThrottler();
      const res = await postJson('/auth/verification-email/resend', { email }, csrf);
      resendResponses.push({ status: res.status, body: await res.json() });
    }
    for (const r of resendResponses) {
      expect(r.status).toBe(202);
      expect(r.body).toEqual(resendResponses[0].body);
    }
    expect(testEmailAdapter.getOutbox()).toHaveLength(0);

    const refreshedSuspended = await prisma.user.findUnique({ where: { id: suspended.id } });
    const refreshedDeactivated = await prisma.user.findUnique({ where: { id: deactivated.id } });
    expect(refreshedSuspended!.status).toBe(UserStatus.SUSPENDED);
    expect(refreshedDeactivated!.status).toBe(UserStatus.DEACTIVATED);
  });

  it('resends verification email, invalidates old verification token, and activates via verify-email', async () => {
    const email = uniqueEmail('resend-verify');
    const csrf = await fetchCsrf();

    const regRes = await postJson(
      '/auth/register',
      {
        email,
        password: 'nairobi-secure-pass-2026',
        displayName: 'Wanjiku Kamau',
      },
      csrf,
    );
    expect(regRes.status).toBe(202);
    const firstToken = extractLatestTokenFromOutbox();

    const resendRes = await postJson('/auth/verification-email/resend', { email }, csrf);
    expect(resendRes.status).toBe(202);
    const secondToken = extractLatestTokenFromOutbox();
    expect(secondToken).not.toBe(firstToken);

    // Old verification token must fail.
    const oldVerifyRes = await postJson('/auth/verify-email', { token: firstToken }, csrf);
    expect(oldVerifyRes.status).toBe(400);

    // Resent verification token must succeed and activate user.
    const newVerifyRes = await postJson('/auth/verify-email', { token: secondToken }, csrf);
    expect(newVerifyRes.status).toBe(200);

    const verifiedUser = await prisma.user.findUnique({ where: { email } });
    expect(verifiedUser!.status).toBe(UserStatus.ACTIVE);
    expect(verifiedUser!.emailVerifiedAt).not.toBeNull();
  });

  it('enforces concurrent reset consumption safety and concurrent issuance safety', async () => {
    const user = await createUser('concurrent', UserStatus.ACTIVE);
    const csrf = await fetchCsrf();

    // Concurrent issuance: 3 parallel requests must leave only 1 unrevoked PASSWORD_RESET token.
    await Promise.all([
      postJson('/auth/password-reset/request', { email: user.email }, csrf),
      postJson('/auth/password-reset/request', { email: user.email }, csrf),
      postJson('/auth/password-reset/request', { email: user.email }, csrf),
    ]);

    const activeResetTokens = await prisma.accountToken.findMany({
      where: {
        userId: user.id,
        purpose: AccountTokenPurpose.PASSWORD_RESET,
        revokedAt: null,
        consumedAt: null,
      },
    });
    expect(activeResetTokens).toHaveLength(1);

    // Find the raw token from outbox that matches the single unrevoked tokenHash.
    const matchingOutboxMsg = testEmailAdapter.getOutbox().find((msg) => {
      const m = msg.text.match(/token=([^\s&]+)/);
      return m && tokenHasher.hashToken(decodeURIComponent(m[1])) === activeResetTokens[0].tokenHash;
    });
    expect(matchingOutboxMsg).toBeDefined();
    const validRawToken = decodeURIComponent(matchingOutboxMsg!.text.match(/token=([^\s&]+)/)![1]);

    // Concurrent reset completion: 3 simultaneous attempts -> exactly 1 succeeds (200), 2 fail (400).
    const attempts = await Promise.all([
      postJson(
        '/auth/password-reset/complete',
        { token: validRawToken, password: 'concurrent-new-pass-1' },
        csrf,
      ),
      postJson(
        '/auth/password-reset/complete',
        { token: validRawToken, password: 'concurrent-new-pass-2' },
        csrf,
      ),
      postJson(
        '/auth/password-reset/complete',
        { token: validRawToken, password: 'concurrent-new-pass-3' },
        csrf,
      ),
    ]);

    const statuses = attempts.map((r) => r.status).sort();
    expect(statuses).toEqual([200, 400, 400]);
  });

  it('does not leak account existence or tokens when email provider fails, and enforces CSRF and DTO strictness', async () => {
    const user = await createUser('email-fail', UserStatus.ACTIVE);
    const csrf = await fetchCsrf();

    jest.spyOn(testEmailAdapter, 'send').mockRejectedValueOnce(new Error('SMTP connection failed'));
    const failRes = await postJson('/auth/password-reset/request', { email: user.email }, csrf);
    expect(failRes.status).toBe(202);
    const failBody = await failRes.json();
    expect(failBody).toEqual({
      message:
        'If an account with that email exists and is eligible, a password reset email has been sent.',
    });

    // Missing CSRF rejected with 403 on all recovery endpoints.
    for (const path of [
      '/auth/password-reset/request',
      '/auth/password-reset/complete',
      '/auth/verification-email/resend',
    ]) {
      const noCsrfRes = await postJson(path, { email: user.email });
      expect(noCsrfRes.status).toBe(403);
    }

    // Unknown/privileged fields rejected with 400.
    const extraFieldRes = await postJson(
      '/auth/password-reset/complete',
      { token: 'a'.repeat(32), password: 'valid-password-2026', userId: user.id },
      csrf,
    );
    expect(extraFieldRes.status).toBe(400);
  });

  it('enforces rate limiting on password-reset and verification-resend endpoints', async () => {
    const csrf = await fetchCsrf();

    // password-reset/request limit is 3 / 60s
    const reqStatuses: number[] = [];
    for (let i = 0; i < 4; i++) {
      const r = await postJson(
        '/auth/password-reset/request',
        { email: `ratelimit.${i}@revendo.co.ke` },
        csrf,
      );
      reqStatuses.push(r.status);
    }
    expect(reqStatuses.slice(0, 3)).toEqual([202, 202, 202]);
    expect(reqStatuses[3]).toBe(429);

    // verification-email/resend limit is 3 / 60s
    const resendStatuses: number[] = [];
    for (let i = 0; i < 4; i++) {
      const r = await postJson(
        '/auth/verification-email/resend',
        { email: `ratelimit.resend.${i}@revendo.co.ke` },
        csrf,
      );
      resendStatuses.push(r.status);
    }
    expect(resendStatuses.slice(0, 3)).toEqual([202, 202, 202]);
    expect(resendStatuses[3]).toBe(429);

    // password-reset/complete limit is 5 / 60s
    const completeStatuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      const r = await postJson(
        '/auth/password-reset/complete',
        { token: 'a'.repeat(32), password: 'valid-password-2026' },
        csrf,
      );
      completeStatuses.push(r.status);
    }
    expect(completeStatuses.slice(0, 5)).toEqual([400, 400, 400, 400, 400]);
    expect(completeStatuses[5]).toBe(429);
  });
});

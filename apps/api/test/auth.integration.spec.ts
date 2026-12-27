import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AccountTokenPurpose, SellerStatus, UserRole, UserStatus } from '@prisma/client';
import { PublicUserSchema } from '@revendo/contracts';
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

describe('Phase 2.2 Authentication & Session Lifecycle (PostgreSQL + HTTP)', () => {
  let app: INestApplication;
  let baseUrl: string;
  let prisma: PrismaService;
  let testEmailAdapter: TestEmailAdapter;
  let passwordHasher: PasswordHasherService;
  let tokenHasher: TokenHasherService;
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
  });

  afterEach(async () => {
    testEmailAdapter.clear();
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
    expect(csrfCookieLine).toMatch(/HttpOnly/i);
    const csrfCookie = csrfCookieLine!.split(';')[0];
    return { csrfToken: body.csrfToken, csrfCookie };
  }

  function extractLatestVerificationToken(): string {
    const outbox = testEmailAdapter.getOutbox();
    expect(outbox.length).toBeGreaterThan(0);
    const last = outbox[outbox.length - 1];
    const match = last.text.match(/token=([^\s&]+)/);
    expect(match).not.toBeNull();
    return decodeURIComponent(match![1]);
  }

  function uniqueEmail(prefix: string): string {
    const email = `${prefix}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}@revendo.co.ke`.toLowerCase();
    createdEmails.push(email);
    return email;
  }

  it('registers a pending buyer, normalizes email/phone, hashes password & token, and prevents enumeration', async () => {
    const email = uniqueEmail('Register');
    const csrf = await fetchCsrf();

    const res = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:3000',
        Cookie: csrf.csrfCookie,
        'X-CSRF-Token': csrf.csrfToken,
      },
      body: JSON.stringify({
        email: `  ${email.toUpperCase()}  `,
        password: 'nairobi-secure-pass-2026',
        displayName: '  Amina Hassan  ',
        phone: '0712345678',
      }),
    });

    expect(res.status).toBe(202);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.message).toBeDefined();
    expect(body.passwordHash).toBeUndefined();
    expect(body.token).toBeUndefined();
    expect(body.id).toBeUndefined();

    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase() },
      include: { sellerProfile: true, accountTokens: true },
    });
    expect(user).not.toBeNull();
    expect(user!.role).toBe(UserRole.USER);
    expect(user!.status).toBe(UserStatus.PENDING_VERIFICATION);
    expect(user!.phone).toBe('+254712345678');
    expect(user!.displayName).toBe('Amina Hassan');
    expect(user!.passwordHash).toMatch(/^\$argon2id\$/);
    expect(user!.passwordHash).not.toContain('nairobi-secure-pass-2026');
    expect(user!.sellerProfile).toBeNull();
    expect(user!.accountTokens).toHaveLength(1);
    expect(user!.accountTokens[0].purpose).toBe(AccountTokenPurpose.EMAIL_VERIFICATION);

    const rawToken = extractLatestVerificationToken();
    expect(user!.accountTokens[0].tokenHash).toBe(tokenHasher.hashToken(rawToken));
    expect(user!.accountTokens[0].tokenHash).not.toBe(rawToken);

    // Duplicate registration returns the exact same generic response without creating a second user.
    const dupRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:3000',
        Cookie: csrf.csrfCookie,
        'X-CSRF-Token': csrf.csrfToken,
      },
      body: JSON.stringify({
        email: email.toLowerCase(),
        password: 'another-password-2026',
        displayName: 'Duplicate Attempt',
      }),
    });
    expect(dupRes.status).toBe(202);
    expect(await dupRes.json()).toEqual(body);
  });

  it('rejects privileged role, status, or vendor fields on registration', async () => {
    const csrf = await fetchCsrf();
    for (const extra of [
      { role: 'ADMIN', status: 'ACTIVE' },
      { capabilities: ['VENDOR'], sellerProfile: { shopName: 'Evil Shop' } },
    ]) {
      const email = uniqueEmail('PrivReject');
      const res = await fetch(`${baseUrl}/auth/register`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'http://localhost:3000',
          Cookie: csrf.csrfCookie,
          'X-CSRF-Token': csrf.csrfToken,
        },
        body: JSON.stringify({
          email,
          password: 'nairobi-secure-pass-2026',
          displayName: 'Role Attempt',
          ...extra,
        }),
      });
      expect(res.status).toBe(400);
      const user = await prisma.user.findUnique({ where: { email } });
      expect(user).toBeNull();
    }
  });

  it('verifies email once, rejects reuse/expired/revoked/invalid tokens, and blocks concurrent double-consume', async () => {
    const email = uniqueEmail('Verify');
    const csrf = await fetchCsrf();

    const regRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:3000',
        Cookie: csrf.csrfCookie,
        'X-CSRF-Token': csrf.csrfToken,
      },
      body: JSON.stringify({
        email,
        password: 'nairobi-secure-pass-2026',
        displayName: 'Wanjiku Mwangi',
      }),
    });
    expect(regRes.status).toBe(202);

    const rawToken = extractLatestVerificationToken();

    // Invalid token rejected
    const invalidRes = await fetch(`${baseUrl}/auth/verify-email`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:3000',
        Cookie: csrf.csrfCookie,
        'X-CSRF-Token': csrf.csrfToken,
      },
      body: JSON.stringify({ token: 'invalid-token-value-1234567890' }),
    });
    expect(invalidRes.status).toBe(400);

    // Concurrent verification attempts with the same valid token: only one succeeds.
    const [r1, r2] = await Promise.all([
      fetch(`${baseUrl}/auth/verify-email`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'http://localhost:3000',
          Cookie: csrf.csrfCookie,
          'X-CSRF-Token': csrf.csrfToken,
        },
        body: JSON.stringify({ token: rawToken }),
      }),
      fetch(`${baseUrl}/auth/verify-email`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'http://localhost:3000',
          Cookie: csrf.csrfCookie,
          'X-CSRF-Token': csrf.csrfToken,
        },
        body: JSON.stringify({ token: rawToken }),
      }),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 400]);

    const verifiedUser = await prisma.user.findUnique({ where: { email } });
    expect(verifiedUser!.status).toBe(UserStatus.ACTIVE);
    expect(verifiedUser!.emailVerifiedAt).not.toBeNull();

    // Reuse of consumed token fails.
    const reuseRes = await fetch(`${baseUrl}/auth/verify-email`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:3000',
        Cookie: csrf.csrfCookie,
        'X-CSRF-Token': csrf.csrfToken,
      },
      body: JSON.stringify({ token: rawToken }),
    });
    expect(reuseRes.status).toBe(400);
  });

  it('rejects expired, revoked, and suspended/deactivated account verification tokens', async () => {
    const hash = await passwordHasher.hash('nairobi-secure-pass-2026');
    const csrf = await fetchCsrf();

    const expiredUser = await prisma.user.create({
      data: {
        email: uniqueEmail('ExpiredTok'),
        passwordHash: hash,
        displayName: 'Expired User',
        status: UserStatus.PENDING_VERIFICATION,
      },
    });
    const expiredTok = tokenHasher.generateToken();
    await prisma.accountToken.create({
      data: {
        userId: expiredUser.id,
        purpose: AccountTokenPurpose.EMAIL_VERIFICATION,
        tokenHash: expiredTok.tokenHash,
        expiresAt: new Date(Date.now() - 60_000),
      },
    });

    const revokedTok = tokenHasher.generateToken();
    await prisma.accountToken.create({
      data: {
        userId: expiredUser.id,
        purpose: AccountTokenPurpose.EMAIL_VERIFICATION,
        tokenHash: revokedTok.tokenHash,
        expiresAt: new Date(Date.now() + 3_600_000),
        revokedAt: new Date(),
      },
    });

    const suspendedUser = await prisma.user.create({
      data: {
        email: uniqueEmail('SuspendedTok'),
        passwordHash: hash,
        displayName: 'Suspended User',
        status: UserStatus.SUSPENDED,
        suspendedAt: new Date(),
      },
    });
    const suspendedTok = tokenHasher.generateToken();
    await prisma.accountToken.create({
      data: {
        userId: suspendedUser.id,
        purpose: AccountTokenPurpose.EMAIL_VERIFICATION,
        tokenHash: suspendedTok.tokenHash,
        expiresAt: new Date(Date.now() + 3_600_000),
      },
    });

    for (const token of [expiredTok.rawToken, revokedTok.rawToken, suspendedTok.rawToken]) {
      const res = await fetch(`${baseUrl}/auth/verify-email`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'http://localhost:3000',
          Cookie: csrf.csrfCookie,
          'X-CSRF-Token': csrf.csrfToken,
        },
        body: JSON.stringify({ token }),
      });
      expect(res.status).toBe(400);
    }

    const stillSuspended = await prisma.user.findUnique({ where: { id: suspendedUser.id } });
    expect(stillSuspended!.status).toBe(UserStatus.SUSPENDED);
  });

  it('enforces login eligibility, sets HttpOnly session cookie, serves /auth/me, and revokes on logout', async () => {
    const hash = await passwordHasher.hash('nairobi-secure-pass-2026');
    const csrf = await fetchCsrf();

    const pendingEmail = uniqueEmail('PendingLogin');
    await prisma.user.create({
      data: {
        email: pendingEmail,
        passwordHash: hash,
        displayName: 'Pending User',
        status: UserStatus.PENDING_VERIFICATION,
      },
    });

    const suspendedEmail = uniqueEmail('SuspendedLogin');
    await prisma.user.create({
      data: {
        email: suspendedEmail,
        passwordHash: hash,
        displayName: 'Suspended User',
        status: UserStatus.SUSPENDED,
        suspendedAt: new Date(),
      },
    });

    const activeEmail = uniqueEmail('ActiveLogin');
    const activeUser = await prisma.user.create({
      data: {
        email: activeEmail,
        passwordHash: hash,
        displayName: 'Kamau Buyer',
        status: UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      },
    });
    await prisma.sellerProfile.create({
      data: {
        userId: activeUser.id,
        shopName: 'Kamau IT Hub',
        status: SellerStatus.APPROVED,
      },
    });

    // Unverified, suspended, unknown, and wrong-password logins all fail with 401 and create no session.
    for (const creds of [
      { email: pendingEmail, password: 'nairobi-secure-pass-2026' },
      { email: suspendedEmail, password: 'nairobi-secure-pass-2026' },
      { email: 'nobody@revendo.co.ke', password: 'nairobi-secure-pass-2026' },
      { email: activeEmail, password: 'wrong-password-123' },
    ]) {
      const failRes = await fetch(`${baseUrl}/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'http://localhost:3000',
          Cookie: csrf.csrfCookie,
          'X-CSRF-Token': csrf.csrfToken,
        },
        body: JSON.stringify(creds),
      });
      expect(failRes.status).toBe(401);
      expect(failRes.headers.getSetCookie().some((c) => c.startsWith(`${env.SESSION_COOKIE_NAME}=`))).toBe(false);
    }

    // Valid active login
    const loginRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:3000',
        Cookie: csrf.csrfCookie,
        'X-CSRF-Token': csrf.csrfToken,
      },
      body: JSON.stringify({
        email: `  ${activeEmail.toUpperCase()} `,
        password: 'nairobi-secure-pass-2026',
      }),
    });
    expect(loginRes.status).toBe(200);
    const loginBody = (await loginRes.json()) as Record<string, unknown>;
    expect(PublicUserSchema.safeParse(loginBody).success).toBe(true);
    expect(loginBody.passwordHash).toBeUndefined();
    expect(loginBody.capabilities).toEqual(['BUYER', 'VENDOR']);

    const sessionSetCookie = loginRes.headers
      .getSetCookie()
      .find((c) => c.startsWith(`${env.SESSION_COOKIE_NAME}=`));
    expect(sessionSetCookie).toBeDefined();
    expect(sessionSetCookie).toMatch(/HttpOnly/i);
    expect(sessionSetCookie).toMatch(/SameSite=Lax/i);
    expect(sessionSetCookie).toMatch(/Path=\//i);

    const sessionCookiePair = sessionSetCookie!.split(';')[0];
    const rawSessionToken = decodeURIComponent(sessionCookiePair.split('=')[1]);
    const persistedSession = await prisma.session.findUnique({
      where: { tokenHash: tokenHasher.hashToken(rawSessionToken) },
    });
    expect(persistedSession).not.toBeNull();
    expect(persistedSession!.tokenHash).not.toBe(rawSessionToken);

    // GET /auth/me with valid session (and ignored client-supplied userId)
    const meRes = await fetch(`${baseUrl}/auth/me?userId=impersonated-id`, {
      method: 'GET',
      headers: {
        Cookie: sessionCookiePair,
        'X-User-Id': 'impersonated-id',
      },
    });
    expect(meRes.status).toBe(200);
    const meBody = (await meRes.json()) as Record<string, unknown>;
    expect(meBody.id).toBe(activeUser.id);
    expect(meBody.passwordHash).toBeUndefined();

    // Unauthenticated /auth/me fails
    const unauthMe = await fetch(`${baseUrl}/auth/me`);
    expect(unauthMe.status).toBe(401);

    // Logout revokes session server-side and clears cookie with matching attributes
    const logoutRes = await fetch(`${baseUrl}/auth/logout`, {
      method: 'POST',
      headers: {
        Origin: 'http://localhost:3000',
        Cookie: `${csrf.csrfCookie}; ${sessionCookiePair}`,
        'X-CSRF-Token': csrf.csrfToken,
      },
    });
    expect(logoutRes.status).toBe(200);
    const clearCookie = logoutRes.headers
      .getSetCookie()
      .find((c) => c.startsWith(`${env.SESSION_COOKIE_NAME}=`));
    expect(clearCookie).toBeDefined();
    expect(clearCookie).toMatch(/HttpOnly/i);
    expect(clearCookie).toMatch(/SameSite=Lax/i);

    const revokedSession = await prisma.session.findUnique({
      where: { id: persistedSession!.id },
    });
    expect(revokedSession!.revokedAt).not.toBeNull();
    expect(revokedSession!.revokedReason).toBe('USER_LOGOUT');

    // Reuse of revoked session fails
    const reuseMe = await fetch(`${baseUrl}/auth/me`, {
      headers: { Cookie: sessionCookiePair },
    });
    expect(reuseMe.status).toBe(401);

    // Repeated logout is safe and predictable
    const repeatLogout = await fetch(`${baseUrl}/auth/logout`, {
      method: 'POST',
      headers: {
        Origin: 'http://localhost:3000',
        Cookie: `${csrf.csrfCookie}; ${sessionCookiePair}`,
        'X-CSRF-Token': csrf.csrfToken,
      },
    });
    expect(repeatLogout.status).toBe(200);
  });

  it('enforces CSRF, explicit CORS allowlist, and rate limiting', async () => {
    const csrf = await fetchCsrf();

    // Missing CSRF token rejected
    const missingCsrf = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3000' },
      body: JSON.stringify({ email: 'a@b.co.ke', password: 'password1234' }),
    });
    expect(missingCsrf.status).toBe(403);

    // Untrusted origin rejected
    const evilOrigin = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://evil.example',
        Cookie: csrf.csrfCookie,
        'X-CSRF-Token': csrf.csrfToken,
      },
      body: JSON.stringify({ email: 'a@b.co.ke', password: 'password1234' }),
    });
    expect(evilOrigin.status).toBe(403);

    // CORS preflight reflects trusted origin with credentials, never wildcard
    const trustedCors = await fetch(`${baseUrl}/auth/login`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'http://localhost:3000',
        'Access-Control-Request-Method': 'POST',
      },
    });
    expect(trustedCors.headers.get('access-control-allow-origin')).toBe('http://localhost:3000');
    expect(trustedCors.headers.get('access-control-allow-credentials')).toBe('true');

    const untrustedCors = await fetch(`${baseUrl}/auth/login`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://evil.example',
        'Access-Control-Request-Method': 'POST',
      },
    });
    expect(untrustedCors.headers.get('access-control-allow-origin')).toBeNull();

    // Rate limit enforcement on POST /auth/register (limit 5 per 60s)
    let hit429 = false;
    for (let i = 0; i < 8; i += 1) {
      const r = await fetch(`${baseUrl}/auth/register`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'http://localhost:3000',
          Cookie: csrf.csrfCookie,
          'X-CSRF-Token': csrf.csrfToken,
        },
        body: JSON.stringify({
          email: uniqueEmail(`Rate${i}`),
          password: 'nairobi-secure-pass-2026',
          displayName: 'Rate Tester',
        }),
      });
      if (r.status === 429) {
        hit429 = true;
        break;
      }
    }
    expect(hit429).toBe(true);
  });
});

import 'reflect-metadata';
import { Controller, Get, INestApplication, InternalServerErrorException, Module, UseGuards } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ThrottlerStorage } from '@nestjs/throttler';
import { AccountTokenPurpose, SellerStatus, UserRole, UserStatus } from '@prisma/client';
import { AccountSessionsResponseSchema, PublicUserSchema } from '@revendo/contracts';
import { AppModule } from '../src/app.module';
import { configureHttpApp } from '../src/app.setup';
import { SessionAuthGuard } from '../src/auth/session-auth.guard';
import { AuthenticatedContext } from '../src/auth/session.service';
import { RequireCapabilities } from '../src/authorization/capabilities.decorator';
import { CapabilitiesGuard } from '../src/authorization/capabilities.guard';
import { CurrentAuth } from '../src/authorization/current-auth.decorator';
import { AuthorizationModule } from '../src/authorization/authorization.module';
import { APP_ENV } from '../src/config/app-config.module';
import { AppEnv } from '../src/config/env';
import { PrismaService } from '../src/database/prisma.service';
import { TestEmailAdapter } from '../src/email/email.adapters';
import { IdentityService } from '../src/identity/identity.service';

@Controller('test-acceptance-authz')
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
@RequireCapabilities('BUYER')
class AcceptanceAuthzTestController {
  @Get('buyer')
  buyer(@CurrentAuth() auth: AuthenticatedContext) {
    return { area: 'buyer', userId: auth.user.id };
  }

  @Get('vendor')
  @RequireCapabilities('VENDOR')
  vendor(@CurrentAuth() auth: AuthenticatedContext) {
    return { area: 'vendor', userId: auth.user.id };
  }

  @Get('support')
  @RequireCapabilities('SUPPORT')
  support(@CurrentAuth() auth: AuthenticatedContext) {
    return { area: 'support', userId: auth.user.id };
  }

  @Get('admin')
  @RequireCapabilities('ADMIN')
  admin(@CurrentAuth() auth: AuthenticatedContext) {
    return { area: 'admin', userId: auth.user.id };
  }
}

@Controller('test-acceptance-unannotated')
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
class AcceptanceUnannotatedController {
  @Get('missing-policy')
  missingPolicy() {
    return { ok: true };
  }

  @Get('boom')
  @RequireCapabilities()
  boom(): never {
    throw new InternalServerErrorException(
      'Database failure at postgresql://revendo:secret_pass@localhost:5432/revendo',
    );
  }
}

@Module({
  imports: [AppModule, AuthorizationModule],
  controllers: [AcceptanceAuthzTestController, AcceptanceUnannotatedController],
})
class IdentityAcceptanceTestModule {}

interface CsrfSession {
  csrfToken: string;
  csrfCookie: string;
}

describe('Phase 2.5 End-to-End Identity Acceptance & Security Hardening (PostgreSQL + HTTP)', () => {
  let app: INestApplication;
  let baseUrl: string;
  let prisma: PrismaService;
  let testEmailAdapter: TestEmailAdapter;
  let identityService: IdentityService;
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

    app = await NestFactory.create(IdentityAcceptanceTestModule, { logger: false });
    env = app.get<AppEnv>(APP_ENV);
    configureHttpApp(app, env);
    await app.listen(0, '127.0.0.1');

    const address = app.getHttpServer().address() as { port: number };
    baseUrl = `http://127.0.0.1:${address.port}/api/v1`;
    prisma = app.get(PrismaService);
    testEmailAdapter = app.get(TestEmailAdapter);
    identityService = app.get(IdentityService);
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

  function uniqueEmail(prefix: string): string {
    const email = `${prefix}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}@revendo.co.ke`.toLowerCase();
    createdEmails.push(email);
    return email;
  }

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

  function extractLatestTokenFromOutbox(): string {
    const outbox = testEmailAdapter.getOutbox();
    expect(outbox.length).toBeGreaterThan(0);
    const last = outbox[outbox.length - 1];
    const match = last.text.match(/token=([^\s&]+)/);
    expect(match).not.toBeNull();
    return decodeURIComponent(match![1]);
  }

  async function registerAndVerify(email: string, password: string, phone?: string): Promise<string> {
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
        password,
        displayName: 'Acceptance User',
        ...(phone ? { phone } : {}),
      }),
    });
    expect(regRes.status).toBe(202);
    const token = extractLatestTokenFromOutbox();
    const verifyRes = await fetch(`${baseUrl}/auth/verify-email`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:3000',
        Cookie: csrf.csrfCookie,
        'X-CSRF-Token': csrf.csrfToken,
      },
      body: JSON.stringify({ token }),
    });
    expect(verifyRes.status).toBe(200);

    const user = await prisma.user.findUniqueOrThrow({ where: { email }, select: { id: true } });
    return user.id;
  }

  async function loginForCookie(email: string, password: string): Promise<string> {
    const csrf = await fetchCsrf();
    const res = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:3000',
        Cookie: csrf.csrfCookie,
        'X-CSRF-Token': csrf.csrfToken,
      },
      body: JSON.stringify({ email, password }),
    });
    expect(res.status).toBe(200);
    const setCookies = res.headers.getSetCookie();
    const sessionLine = setCookies.find((c) => c.startsWith(`${env.SESSION_COOKIE_NAME}=`));
    expect(sessionLine).toBeDefined();
    expect(sessionLine).toMatch(/HttpOnly/i);
    expect(sessionLine).toMatch(/SameSite=Lax/i);
    expect(sessionLine).toMatch(/Path=\//i);
    return sessionLine!.split(';')[0];
  }

  it('completes the full end-to-end identity lifecycle across registration, resend, verification, sessions, recovery, and idempotent logout', async () => {
    const email = uniqueEmail('e2e.lifecycle');
    const initialPassword = 'nairobi-initial-pass-2026!';
    const updatedPassword = 'nairobi-rotated-pass-2026!';
    const csrf = await fetchCsrf();

    // 1. Register with unnormalized email + Kenyan phone
    const regRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:3000',
        Cookie: csrf.csrfCookie,
        'X-CSRF-Token': csrf.csrfToken,
      },
      body: JSON.stringify({
        email: `  ${email.toUpperCase()} `,
        password: initialPassword,
        displayName: 'Kamau Njoroge',
        phone: '0712 345 678',
      }),
    });
    expect(regRes.status).toBe(202);
    const firstVerificationToken = extractLatestTokenFromOutbox();

    // 2. Pending account cannot log in
    const pendingLoginRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:3000',
        Cookie: csrf.csrfCookie,
        'X-CSRF-Token': csrf.csrfToken,
      },
      body: JSON.stringify({ email, password: initialPassword }),
    });
    expect(pendingLoginRes.status).toBe(401);

    // 3. Resend verification invalidates first token and issues a new one
    const resendRes = await fetch(`${baseUrl}/auth/verification-email/resend`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:3000',
        Cookie: csrf.csrfCookie,
        'X-CSRF-Token': csrf.csrfToken,
      },
      body: JSON.stringify({ email }),
    });
    expect(resendRes.status).toBe(202);
    const secondVerificationToken = extractLatestTokenFromOutbox();
    expect(secondVerificationToken).not.toBe(firstVerificationToken);

    const oldTokenVerifyRes = await fetch(`${baseUrl}/auth/verify-email`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:3000',
        Cookie: csrf.csrfCookie,
        'X-CSRF-Token': csrf.csrfToken,
      },
      body: JSON.stringify({ token: firstVerificationToken }),
    });
    expect(oldTokenVerifyRes.status).toBe(400);

    // 4. Verify with latest token
    const verifyRes = await fetch(`${baseUrl}/auth/verify-email`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:3000',
        Cookie: csrf.csrfCookie,
        'X-CSRF-Token': csrf.csrfToken,
      },
      body: JSON.stringify({ token: secondVerificationToken }),
    });
    expect(verifyRes.status).toBe(200);

    // 5. Login twice (Session A and Session B)
    const sessionA = await loginForCookie(email, initialPassword);
    const sessionB = await loginForCookie(email, initialPassword);

    // /auth/me returns safe PublicUser contract
    const meRes = await fetch(`${baseUrl}/auth/me`, {
      method: 'GET',
      headers: { Cookie: sessionA },
    });
    expect(meRes.status).toBe(200);
    const meBody = PublicUserSchema.parse(await meRes.json());
    expect(meBody.email).toBe(email);
    expect(meBody.phone).toBe('+254712345678');
    expect(meBody.capabilities).toEqual(['BUYER']);

    // 6. List sessions from Session A and revoke Session B
    const sessionsRes = await fetch(`${baseUrl}/account/sessions`, {
      method: 'GET',
      headers: { Cookie: sessionA },
    });
    expect(sessionsRes.status).toBe(200);
    const parsedSessions = AccountSessionsResponseSchema.parse(await sessionsRes.json());
    expect(parsedSessions.sessions).toHaveLength(2);
    const otherSession = parsedSessions.sessions.find((s) => !s.isCurrent);
    expect(otherSession).toBeDefined();

    const revokeRes = await fetch(`${baseUrl}/account/sessions/${otherSession!.id}`, {
      method: 'DELETE',
      headers: {
        Origin: 'http://localhost:3000',
        Cookie: `${csrf.csrfCookie}; ${sessionA}`,
        'X-CSRF-Token': csrf.csrfToken,
      },
    });
    expect(revokeRes.status).toBe(200);

    // Session B is now rejected, Session A remains valid
    const meB = await fetch(`${baseUrl}/auth/me`, { headers: { Cookie: sessionB } });
    expect(meB.status).toBe(401);
    const meA = await fetch(`${baseUrl}/auth/me`, { headers: { Cookie: sessionA } });
    expect(meA.status).toBe(200);

    // 7. Wrong-purpose token replay: cannot use verification token for password reset
    const wrongPurposeResetRes = await fetch(`${baseUrl}/auth/password-reset/complete`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:3000',
        Cookie: csrf.csrfCookie,
        'X-CSRF-Token': csrf.csrfToken,
      },
      body: JSON.stringify({ token: secondVerificationToken, password: updatedPassword }),
    });
    expect(wrongPurposeResetRes.status).toBe(400);

    // 8. Request and complete password reset -> revokes Session A, does not issue new session cookie
    const resetReqRes = await fetch(`${baseUrl}/auth/password-reset/request`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:3000',
        Cookie: csrf.csrfCookie,
        'X-CSRF-Token': csrf.csrfToken,
      },
      body: JSON.stringify({ email }),
    });
    expect(resetReqRes.status).toBe(202);
    const resetToken = extractLatestTokenFromOutbox();

    const resetCompleteRes = await fetch(`${baseUrl}/auth/password-reset/complete`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:3000',
        Cookie: csrf.csrfCookie,
        'X-CSRF-Token': csrf.csrfToken,
      },
      body: JSON.stringify({ token: resetToken, password: updatedPassword }),
    });
    expect(resetCompleteRes.status).toBe(200);
    const resetSetCookies = resetCompleteRes.headers.getSetCookie();
    expect(resetSetCookies.some((c) => c.startsWith(`${env.SESSION_COOKIE_NAME}=`))).toBe(false);

    // Session A invalidated, old password rejected
    expect((await fetch(`${baseUrl}/auth/me`, { headers: { Cookie: sessionA } })).status).toBe(401);
    const oldPassLogin = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:3000',
        Cookie: csrf.csrfCookie,
        'X-CSRF-Token': csrf.csrfToken,
      },
      body: JSON.stringify({ email, password: initialPassword }),
    });
    expect(oldPassLogin.status).toBe(401);

    // 9. New password succeeds, logout revokes and is idempotent
    const sessionC = await loginForCookie(email, updatedPassword);
    const logout1 = await fetch(`${baseUrl}/auth/logout`, {
      method: 'POST',
      headers: {
        Origin: 'http://localhost:3000',
        Cookie: `${csrf.csrfCookie}; ${sessionC}`,
        'X-CSRF-Token': csrf.csrfToken,
      },
    });
    expect(logout1.status).toBe(200);
    const logout2 = await fetch(`${baseUrl}/auth/logout`, {
      method: 'POST',
      headers: {
        Origin: 'http://localhost:3000',
        Cookie: `${csrf.csrfCookie}; ${sessionC}`,
        'X-CSRF-Token': csrf.csrfToken,
      },
    });
    expect(logout2.status).toBe(200);
    expect((await fetch(`${baseUrl}/auth/me`, { headers: { Cookie: sessionC } })).status).toBe(401);
  });

  it('enforces the complete capability matrix, fail-closed missing policy, and privileged role assignment', async () => {
    const password = 'nairobi-secure-pass-2026!';
    const buyerEmail = uniqueEmail('matrix.buyer');
    const vendorEmail = uniqueEmail('matrix.vendor');
    const supportEmail = uniqueEmail('matrix.support');
    const adminEmail = uniqueEmail('matrix.admin');

    const buyerId = await registerAndVerify(buyerEmail, password);
    const vendorId = await registerAndVerify(vendorEmail, password);
    const supportId = await registerAndVerify(supportEmail, password);
    const adminId = await registerAndVerify(adminEmail, password);

    // Promote admin in DB (bootstrap) and verify non-admin cannot assign roles
    await prisma.user.update({ where: { id: adminId }, data: { role: UserRole.ADMIN } });

    await expect(
      identityService.assignPrivilegedRole({
        actorId: buyerId,
        targetUserId: supportId,
        newRole: UserRole.SUPPORT,
      }),
    ).rejects.toThrow();

    const unchangedTarget = await prisma.user.findUniqueOrThrow({
      where: { id: supportId },
      select: { role: true },
    });
    expect(unchangedTarget.role).toBe(UserRole.USER);

    // Active ADMIN assigns SUPPORT role
    const promoted = await identityService.assignPrivilegedRole({
      actorId: adminId,
      targetUserId: supportId,
      newRole: UserRole.SUPPORT,
      reason: 'Phase 2.5 acceptance check',
    });
    expect(promoted.capabilities).toEqual(['BUYER', 'SUPPORT']);

    // Pending SellerProfile -> BUYER only
    await prisma.sellerProfile.create({
      data: { userId: vendorId, shopName: 'Nairobi Tech', status: SellerStatus.PENDING },
    });

    const buyerCookie = await loginForCookie(buyerEmail, password);
    const vendorCookie = await loginForCookie(vendorEmail, password);
    const supportCookie = await loginForCookie(supportEmail, password);
    const adminCookie = await loginForCookie(adminEmail, password);

    // Anonymous -> 401
    expect((await fetch(`${baseUrl}/test-acceptance-authz/buyer`)).status).toBe(401);

    // Missing @RequireCapabilities metadata -> 403 fail-closed
    expect(
      (
        await fetch(`${baseUrl}/test-acceptance-unannotated/missing-policy`, {
          headers: { Cookie: adminCookie },
        })
      ).status,
    ).toBe(403);

    // Pending vendor cannot access vendor route
    expect(
      (
        await fetch(`${baseUrl}/test-acceptance-authz/vendor`, {
          headers: { Cookie: vendorCookie },
        })
      ).status,
    ).toBe(403);

    // Approve vendor -> VENDOR granted
    await prisma.sellerProfile.update({
      where: { userId: vendorId },
      data: { status: SellerStatus.APPROVED },
    });
    expect(
      (
        await fetch(`${baseUrl}/test-acceptance-authz/vendor`, {
          headers: { Cookie: vendorCookie },
        })
      ).status,
    ).toBe(200);

    // Suspend vendor profile -> VENDOR revoked, BUYER retained
    await prisma.sellerProfile.update({
      where: { userId: vendorId },
      data: { status: SellerStatus.SUSPENDED },
    });
    expect(
      (
        await fetch(`${baseUrl}/test-acceptance-authz/vendor`, {
          headers: { Cookie: vendorCookie },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await fetch(`${baseUrl}/test-acceptance-authz/buyer`, {
          headers: { Cookie: vendorCookie },
        })
      ).status,
    ).toBe(200);

    // SUPPORT vs ADMIN isolation
    expect(
      (
        await fetch(`${baseUrl}/test-acceptance-authz/support`, {
          headers: { Cookie: supportCookie },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await fetch(`${baseUrl}/test-acceptance-authz/admin`, {
          headers: { Cookie: supportCookie },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await fetch(`${baseUrl}/test-acceptance-authz/admin`, {
          headers: { Cookie: adminCookie },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await fetch(`${baseUrl}/test-acceptance-authz/support`, {
          headers: { Cookie: adminCookie },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await fetch(`${baseUrl}/test-acceptance-authz/admin`, {
          headers: { Cookie: buyerCookie },
        })
      ).status,
    ).toBe(403);
  });

  it('prevents CSRF bypass, untrusted origins, and sensitive error/connection-string leaks', async () => {
    const email = uniqueEmail('security.csrf');
    const password = 'nairobi-secure-pass-2026!';
    await registerAndVerify(email, password);
    const sessionCookie = await loginForCookie(email, password);
    const csrf = await fetchCsrf();

    // Missing CSRF header on mutating endpoint -> 403
    const noCsrfRes = await fetch(`${baseUrl}/account/profile`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:3000',
        Cookie: sessionCookie,
      },
      body: JSON.stringify({ displayName: 'Updated Name' }),
    });
    expect(noCsrfRes.status).toBe(403);

    // Untrusted Origin -> 403 even with valid CSRF token
    const badOriginRes = await fetch(`${baseUrl}/auth/logout`, {
      method: 'POST',
      headers: {
        Origin: 'https://evil.example',
        Cookie: `${csrf.csrfCookie}; ${sessionCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
      },
    });
    expect(badOriginRes.status).toBe(403);

    // 5xx error envelope hides connection strings and stack traces
    const boomRes = await fetch(`${baseUrl}/test-acceptance-unannotated/boom`, {
      headers: { Cookie: sessionCookie },
    });
    expect(boomRes.status).toBe(500);
    const boomText = await boomRes.text();
    expect(boomText).not.toContain('postgresql://');
    expect(boomText).not.toContain('secret_pass');
    expect(boomText).not.toContain('InternalServerErrorException');
  });
});

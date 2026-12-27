import 'reflect-metadata';
import { Controller, Get, INestApplication, Module, UseGuards } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { SellerStatus, UserRole, UserStatus } from '@prisma/client';
import { AccountSessionsResponseSchema, PublicUserSchema } from '@revendo/contracts';
import { AppModule } from '../src/app.module';
import { configureHttpApp } from '../src/app.setup';
import { SessionAuthGuard } from '../src/auth/session-auth.guard';
import { AuthenticatedContext, SessionService } from '../src/auth/session.service';
import { AuthorizationModule } from '../src/authorization/authorization.module';
import { RequireCapabilities } from '../src/authorization/capabilities.decorator';
import { CapabilitiesGuard } from '../src/authorization/capabilities.guard';
import { CurrentAuth } from '../src/authorization/current-auth.decorator';
import { APP_ENV } from '../src/config/app-config.module';
import { AppEnv } from '../src/config/env';
import { PrismaService } from '../src/database/prisma.service';
import { PasswordHasherService } from '../src/identity/password-hasher.service';

@Controller('test-authz')
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
@RequireCapabilities('BUYER')
class TestAuthorizationBoundaryController {
  @Get('buyer')
  buyerOnly(@CurrentAuth() auth: AuthenticatedContext) {
    return { area: 'buyer', userId: auth.user.id, capabilities: auth.user.capabilities };
  }

  @Get('vendor')
  @RequireCapabilities('VENDOR')
  vendorOnly(@CurrentAuth() auth: AuthenticatedContext) {
    return { area: 'vendor', userId: auth.user.id };
  }

  @Get('buyer-vendor')
  @RequireCapabilities('BUYER', 'VENDOR')
  buyerAndVendor(@CurrentAuth() auth: AuthenticatedContext) {
    return { area: 'buyer-vendor', userId: auth.user.id };
  }

  @Get('support')
  @RequireCapabilities('SUPPORT')
  supportOnly(@CurrentAuth() auth: AuthenticatedContext) {
    return { area: 'support', userId: auth.user.id };
  }

  @Get('admin')
  @RequireCapabilities('ADMIN')
  adminOnly(@CurrentAuth() auth: AuthenticatedContext) {
    return { area: 'admin', userId: auth.user.id };
  }

  @Get('authenticated-only')
  @RequireCapabilities()
  authenticatedOnly(@CurrentAuth() auth: AuthenticatedContext) {
    return { area: 'authenticated-only', userId: auth.user.id };
  }
}

@Controller('test-authz-unannotated')
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
class TestUnannotatedGuardController {
  @Get('missing-policy')
  missingPolicy() {
    return { ok: true };
  }
}

@Module({
  imports: [AppModule, AuthorizationModule],
  controllers: [TestAuthorizationBoundaryController, TestUnannotatedGuardController],
})
class AuthorizationTestAppModule {}

interface CsrfSession {
  csrfToken: string;
  csrfCookie: string;
}

describe('Phase 2.3 Capability Authorization, Protected Account & Ownership (PostgreSQL + HTTP)', () => {
  let app: INestApplication;
  let baseUrl: string;
  let prisma: PrismaService;
  let passwordHasher: PasswordHasherService;
  let sessionService: SessionService;
  let env: AppEnv;
  const createdEmails: string[] = [];

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.EMAIL_PROVIDER = 'test';
    process.env.WEB_ORIGIN = 'http://localhost:3000';
    process.env.CORS_ORIGINS = 'http://localhost:3000,https://revendo.co.ke';
    process.env.SESSION_SECRET =
      process.env.SESSION_SECRET ?? 'test-session-secret-at-least-32-chars!!';

    app = await NestFactory.create(AuthorizationTestAppModule, { logger: false });
    env = app.get<AppEnv>(APP_ENV);
    configureHttpApp(app, env);
    await app.listen(0, '127.0.0.1');

    const address = app.getHttpServer().address() as { port: number };
    baseUrl = `http://127.0.0.1:${address.port}/api/v1`;
    prisma = app.get(PrismaService);
    passwordHasher = app.get(PasswordHasherService);
    sessionService = app.get(SessionService);
  });

  afterEach(async () => {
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

  function uniqueEmail(prefix: string): string {
    const email = `${prefix}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}@revendo.co.ke`.toLowerCase();
    createdEmails.push(email);
    return email;
  }

  async function fetchCsrf(): Promise<CsrfSession> {
    const res = await fetch(`${baseUrl}/auth/csrf`, {
      method: 'GET',
      headers: { Origin: 'http://localhost:3000' },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { csrfToken: string };
    const setCookies = res.headers.getSetCookie();
    const csrfCookieLine = setCookies.find((c) => c.startsWith(`${env.CSRF_COOKIE_NAME}=`));
    expect(csrfCookieLine).toBeDefined();
    return { csrfToken: body.csrfToken, csrfCookie: csrfCookieLine!.split(';')[0] };
  }

  async function createAndLoginUser(opts: {
    prefix: string;
    role?: UserRole;
    status?: UserStatus;
    sellerStatus?: SellerStatus;
    displayName?: string;
  }): Promise<{ userId: string; sessionCookie: string; email: string }> {
    const email = uniqueEmail(opts.prefix);
    const password = 'nairobi-secure-pass-2026';
    const passwordHash = await passwordHasher.hash(password);

    const user = await prisma.user.create({
      data: {
        email,
        passwordHash,
        displayName: opts.displayName ?? `${opts.prefix} User`,
        role: opts.role ?? UserRole.USER,
        status: opts.status ?? UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      },
    });

    if (opts.sellerStatus) {
      await prisma.sellerProfile.create({
        data: {
          userId: user.id,
          shopName: `${opts.prefix} Hardware Nairobi`,
          status: opts.sellerStatus,
        },
      });
    }

    const createdSession = await prisma.$transaction((tx) =>
      sessionService.createSession(tx, {
        userId: user.id,
        ip: '127.0.0.1',
        userAgent: 'authorization-integration-test',
      }),
    );

    return {
      userId: user.id,
      sessionCookie: `${env.SESSION_COOKIE_NAME}=${createdSession.rawToken}`,
      email,
    };
  }

  it('allows an ordinary active buyer to retrieve and update their safe profile, while rejecting unauthenticated and privileged updates', async () => {
    const unauthRes = await fetch(`${baseUrl}/account/profile`);
    expect(unauthRes.status).toBe(401);

    const buyer = await createAndLoginUser({ prefix: 'buyer', displayName: 'Amina Hassan' });

    const profileRes = await fetch(`${baseUrl}/account/profile`, {
      headers: { Cookie: buyer.sessionCookie },
    });
    expect(profileRes.status).toBe(200);
    const profile = (await profileRes.json()) as Record<string, unknown>;
    expect(PublicUserSchema.safeParse(profile).success).toBe(true);
    expect(profile.capabilities).toEqual(['BUYER']);
    expect(profile.passwordHash).toBeUndefined();
    expect(profile.tokenHash).toBeUndefined();

    // Missing CSRF on PATCH is rejected with 403
    const noCsrfPatch = await fetch(`${baseUrl}/account/profile`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:3000',
        Cookie: buyer.sessionCookie,
      },
      body: JSON.stringify({ displayName: 'Amina Updated' }),
    });
    expect(noCsrfPatch.status).toBe(403);

    const csrf = await fetchCsrf();
    const cookieHeader = `${buyer.sessionCookie}; ${csrf.csrfCookie}`;

    // Valid displayName update succeeds
    const patchRes = await fetch(`${baseUrl}/account/profile`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:3000',
        Cookie: cookieHeader,
        'X-CSRF-Token': csrf.csrfToken,
      },
      body: JSON.stringify({ displayName: '  Amina Wanjiku  ' }),
    });
    expect(patchRes.status).toBe(200);
    const updatedProfile = (await patchRes.json()) as Record<string, unknown>;
    expect(updatedProfile.displayName).toBe('Amina Wanjiku');
    expect(updatedProfile.role).toBe('USER');

    // Privileged or unverified fields are rejected with 400 and never persisted
    for (const forbiddenBody of [
      { displayName: 'Amina Wanjiku', role: 'ADMIN' },
      { displayName: 'Amina Wanjiku', status: 'SUSPENDED' },
      { displayName: 'Amina Wanjiku', capabilities: ['ADMIN'] },
      { displayName: 'Amina Wanjiku', email: 'hijack@revendo.co.ke' },
      { displayName: 'Amina Wanjiku', phone: '+254799999999' },
      { displayName: 'Amina Wanjiku', passwordHash: 'injected' },
    ]) {
      const badRes = await fetch(`${baseUrl}/account/profile`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'http://localhost:3000',
          Cookie: cookieHeader,
          'X-CSRF-Token': csrf.csrfToken,
        },
        body: JSON.stringify(forbiddenBody),
      });
      expect(badRes.status).toBe(400);
    }

    const dbUser = await prisma.user.findUnique({ where: { id: buyer.userId } });
    expect(dbUser?.role).toBe(UserRole.USER);
    expect(dbUser?.email).toBe(buyer.email);
  });

  it('enforces BUYER, VENDOR (approved only), SUPPORT, and ADMIN boundaries', async () => {
    const buyer = await createAndLoginUser({ prefix: 'boundary-buyer' });
    const approvedVendor = await createAndLoginUser({
      prefix: 'approved-vendor',
      sellerStatus: SellerStatus.APPROVED,
    });
    const pendingVendor = await createAndLoginUser({
      prefix: 'pending-vendor',
      sellerStatus: SellerStatus.PENDING,
    });
    const suspendedVendor = await createAndLoginUser({
      prefix: 'suspended-vendor',
      sellerStatus: SellerStatus.SUSPENDED,
    });
    const support = await createAndLoginUser({
      prefix: 'support-staff',
      role: UserRole.SUPPORT,
    });
    const admin = await createAndLoginUser({
      prefix: 'admin-staff',
      role: UserRole.ADMIN,
    });

    const hit = (path: string, cookie: string) =>
      fetch(`${baseUrl}/test-authz/${path}`, { headers: { Cookie: cookie } });

    // Buyer boundaries
    expect((await hit('buyer', buyer.sessionCookie)).status).toBe(200);
    expect((await hit('authenticated-only', buyer.sessionCookie)).status).toBe(200);
    expect((await hit('vendor', buyer.sessionCookie)).status).toBe(403);
    expect((await hit('buyer-vendor', buyer.sessionCookie)).status).toBe(403);
    expect((await hit('support', buyer.sessionCookie)).status).toBe(403);
    expect((await hit('admin', buyer.sessionCookie)).status).toBe(403);

    // Vendor boundaries (APPROVED vs PENDING vs SUSPENDED)
    expect((await hit('vendor', approvedVendor.sessionCookie)).status).toBe(200);
    expect((await hit('buyer-vendor', approvedVendor.sessionCookie)).status).toBe(200);
    expect((await hit('vendor', pendingVendor.sessionCookie)).status).toBe(403);
    expect((await hit('vendor', suspendedVendor.sessionCookie)).status).toBe(403);

    // Support boundaries
    expect((await hit('support', support.sessionCookie)).status).toBe(200);
    expect((await hit('admin', support.sessionCookie)).status).toBe(403);

    // Admin boundaries (including handler-level override of controller-level BUYER)
    expect((await hit('admin', admin.sessionCookie)).status).toBe(200);
    expect((await hit('support', admin.sessionCookie)).status).toBe(403);

    // Fail-closed when CapabilitiesGuard has no @RequireCapabilities metadata
    const failClosedRes = await fetch(`${baseUrl}/test-authz-unannotated/missing-policy`, {
      headers: { Cookie: admin.sessionCookie },
    });
    expect(failClosedRes.status).toBe(403);
  });

  it('rejects previously valid sessions once an account is suspended or deactivated', async () => {
    const suspendedTarget = await createAndLoginUser({ prefix: 'suspend-me' });
    const deactivatedTarget = await createAndLoginUser({ prefix: 'deactivate-me' });

    expect(
      (await fetch(`${baseUrl}/account/profile`, { headers: { Cookie: suspendedTarget.sessionCookie } }))
        .status,
    ).toBe(200);

    await prisma.user.update({
      where: { id: suspendedTarget.userId },
      data: { status: UserStatus.SUSPENDED, suspendedAt: new Date() },
    });
    await prisma.user.update({
      where: { id: deactivatedTarget.userId },
      data: { status: UserStatus.DEACTIVATED, deactivatedAt: new Date() },
    });

    expect(
      (await fetch(`${baseUrl}/account/profile`, { headers: { Cookie: suspendedTarget.sessionCookie } }))
        .status,
    ).toBe(401);
    expect(
      (await fetch(`${baseUrl}/account/profile`, { headers: { Cookie: deactivatedTarget.sessionCookie } }))
        .status,
    ).toBe(401);
  });

  it('enforces resource ownership on private account sessions so User A cannot read or revoke User B sessions', async () => {
    const userA = await createAndLoginUser({ prefix: 'owner-a' });
    const userB = await createAndLoginUser({ prefix: 'owner-b' });

    const sessionsARes = await fetch(`${baseUrl}/account/sessions`, {
      headers: { Cookie: userA.sessionCookie },
    });
    expect(sessionsARes.status).toBe(200);
    const sessionsABody = (await sessionsARes.json()) as Record<string, unknown>;
    expect(AccountSessionsResponseSchema.safeParse(sessionsABody).success).toBe(true);

    const sessionsBRes = await fetch(`${baseUrl}/account/sessions`, {
      headers: { Cookie: userB.sessionCookie },
    });
    expect(sessionsBRes.status).toBe(200);
    const sessionsBBody = (await sessionsBRes.json()) as {
      sessions: Array<{ id: string; isCurrent: boolean }>;
    };
    expect(sessionsBBody.sessions).toHaveLength(1);
    const userBSessionId = sessionsBBody.sessions[0].id;

    // User A's list must not contain User B's session
    const userASessions = (sessionsABody as { sessions: Array<{ id: string }> }).sessions;
    expect(userASessions.some((s) => s.id === userBSessionId)).toBe(false);

    // User A cannot revoke User B's session (404 non-leaking response)
    const csrf = await fetchCsrf();
    const crossRevokeRes = await fetch(`${baseUrl}/account/sessions/${userBSessionId}`, {
      method: 'DELETE',
      headers: {
        Origin: 'http://localhost:3000',
        Cookie: `${userA.sessionCookie}; ${csrf.csrfCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
      },
    });
    expect(crossRevokeRes.status).toBe(404);

    // User B's session remains active
    const userBStillValid = await fetch(`${baseUrl}/account/profile`, {
      headers: { Cookie: userB.sessionCookie },
    });
    expect(userBStillValid.status).toBe(200);

    // User B can revoke their own session
    const csrfB = await fetchCsrf();
    const ownRevokeRes = await fetch(`${baseUrl}/account/sessions/${userBSessionId}`, {
      method: 'DELETE',
      headers: {
        Origin: 'http://localhost:3000',
        Cookie: `${userB.sessionCookie}; ${csrfB.csrfCookie}`,
        'X-CSRF-Token': csrfB.csrfToken,
      },
    });
    expect(ownRevokeRes.status).toBe(200);

    // Revoked session can no longer access protected endpoints
    const afterRevoke = await fetch(`${baseUrl}/account/profile`, {
      headers: { Cookie: userB.sessionCookie },
    });
    expect(afterRevoke.status).toBe(401);
  });
});

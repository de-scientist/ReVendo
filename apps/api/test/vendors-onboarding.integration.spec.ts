import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { SellerStatus, UserRole, UserStatus, VendorApplicationStatus } from '@prisma/client';
import {
  AdminVendorApplicationListResponseSchema,
  PublicUserSchema,
  SellerProfileSummarySchema,
  VendorApplicationResponseSchema,
} from '@revendo/contracts';
import { AppModule } from '../src/app.module';
import { configureHttpApp } from '../src/app.setup';
import { SessionService } from '../src/auth/session.service';
import { APP_ENV } from '../src/config/app-config.module';
import { AppEnv } from '../src/config/env';
import { PrismaService } from '../src/database/prisma.service';
import { PasswordHasherService } from '../src/identity/password-hasher.service';

interface CsrfSession {
  csrfToken: string;
  csrfCookie: string;
}

describe('Phase 3.1 Vendor Onboarding & Approval (PostgreSQL + HTTP)', () => {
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

    app = await NestFactory.create(AppModule, { logger: false });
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
      const apps = await prisma.vendorApplication.findMany({
        where: { userId: { in: ids } },
        select: { id: true },
      });
      const appIds = apps.map((a) => a.id);
      const sellers = await prisma.sellerProfile.findMany({
        where: { userId: { in: ids } },
        select: { id: true },
      });
      const sellerIds = sellers.map((s) => s.id);

      await prisma.auditLog.deleteMany({
        where: {
          OR: [
            { actorId: { in: ids } },
            { entityId: { in: [...ids, ...appIds, ...sellerIds] } },
          ],
        },
      });
      await prisma.vendorApplication.deleteMany({ where: { userId: { in: ids } } });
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
    displayName?: string;
  }): Promise<{ userId: string; sessionCookie: string; email: string }> {
    const email = uniqueEmail(opts.prefix);
    const passwordHash = await passwordHasher.hash('nairobi-secure-pass-2026');

    const uniquePhone = `+2547${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash,
        displayName: opts.displayName ?? `${opts.prefix} User`,
        role: opts.role ?? UserRole.USER,
        status: opts.status ?? UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
        phone: uniquePhone,
      },
    });

    const createdSession = await prisma.$transaction((tx) =>
      sessionService.createSession(tx, {
        userId: user.id,
        ip: '127.0.0.1',
        userAgent: 'vendor-onboarding-integration-test',
      }),
    );

    return {
      userId: user.id,
      email,
      sessionCookie: `${env.SESSION_COOKIE_NAME}=${createdSession.rawToken}`,
    };
  }

  function validApplicationPayload(overrides: Record<string, unknown> = {}) {
    return {
      businessName: 'Savannah Compute Ltd',
      businessDescription: 'Authorized reseller of enterprise ThinkPads, switches, and UPS systems.',
      businessLocation: 'Kimathi House, 2nd Floor',
      county: 'Nairobi',
      town: 'Nairobi',
      businessEmail: 'vendor@savannahcompute.co.ke',
      businessPhone: '0712345678',
      businessRegistrationNumber: 'PVT-2026-00981',
      supportingDocuments: [{ label: 'County Business Permit', reference: 'docs/permit-00981' }],
      ...overrides,
    };
  }

  it('completes full lifecycle: create DRAFT -> update -> submit -> admin approve -> capability VENDOR -> admin suspend -> capability removed', async () => {
    const applicant = await createAndLoginUser({ prefix: 'applicant' });
    const admin = await createAndLoginUser({ prefix: 'admin', role: UserRole.ADMIN });
    const csrf = await fetchCsrf();

    // 1. Create DRAFT application
    const createRes = await fetch(`${baseUrl}/vendors/applications`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:3000',
        Cookie: `${applicant.sessionCookie}; ${csrf.csrfCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
      },
      body: JSON.stringify(validApplicationPayload()),
    });
    expect(createRes.status).toBe(201);
    const created = VendorApplicationResponseSchema.parse(await createRes.json());
    expect(created.status).toBe(VendorApplicationStatus.DRAFT);
    expect(created.businessPhone).toBe('+254712345678');
    expect(created.applicant.email).toBe(applicant.email);

    // 2. Duplicate application creation is blocked (409)
    const dupRes = await fetch(`${baseUrl}/vendors/applications`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:3000',
        Cookie: `${applicant.sessionCookie}; ${csrf.csrfCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
      },
      body: JSON.stringify(validApplicationPayload({ businessName: 'Duplicate Shop' })),
    });
    expect(dupRes.status).toBe(409);

    // 3. Update DRAFT application
    const patchRes = await fetch(`${baseUrl}/vendors/me/application`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:3000',
        Cookie: `${applicant.sessionCookie}; ${csrf.csrfCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
      },
      body: JSON.stringify({ town: 'Westlands' }),
    });
    expect(patchRes.status).toBe(200);
    const patched = VendorApplicationResponseSchema.parse(await patchRes.json());
    expect(patched.town).toBe('Westlands');

    // 4. Submit application -> PENDING_REVIEW
    const submitRes = await fetch(`${baseUrl}/vendors/me/application/submit`, {
      method: 'POST',
      headers: {
        Origin: 'http://localhost:3000',
        Cookie: `${applicant.sessionCookie}; ${csrf.csrfCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
      },
    });
    expect(submitRes.status).toBe(200);
    const submitted = VendorApplicationResponseSchema.parse(await submitRes.json());
    expect(submitted.status).toBe(VendorApplicationStatus.PENDING_REVIEW);
    expect(submitted.submittedAt).not.toBeNull();

    // 5. Editing or re-submitting while PENDING_REVIEW is blocked (409)
    const editPendingRes = await fetch(`${baseUrl}/vendors/me/application`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:3000',
        Cookie: `${applicant.sessionCookie}; ${csrf.csrfCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
      },
      body: JSON.stringify({ town: 'Kilimani' }),
    });
    expect(editPendingRes.status).toBe(409);

    // 6. Ordinary user cannot list or approve applications
    const nonAdminListRes = await fetch(`${baseUrl}/admin/vendors/applications`, {
      headers: { Cookie: applicant.sessionCookie },
    });
    expect(nonAdminListRes.status).toBe(403);

    const selfApproveRes = await fetch(
      `${baseUrl}/admin/vendors/applications/${created.id}/approve`,
      {
        method: 'POST',
        headers: {
          Origin: 'http://localhost:3000',
          Cookie: `${applicant.sessionCookie}; ${csrf.csrfCookie}`,
          'X-CSRF-Token': csrf.csrfToken,
        },
      },
    );
    expect(selfApproveRes.status).toBe(403);

    // 7. Admin lists pending applications and approves
    const adminListRes = await fetch(
      `${baseUrl}/admin/vendors/applications?status=PENDING_REVIEW`,
      {
        headers: { Cookie: admin.sessionCookie },
      },
    );
    expect(adminListRes.status).toBe(200);
    const adminList = AdminVendorApplicationListResponseSchema.parse(await adminListRes.json());
    expect(adminList.data.some((a) => a.id === created.id)).toBe(true);

    const approveRes = await fetch(
      `${baseUrl}/admin/vendors/applications/${created.id}/approve`,
      {
        method: 'POST',
        headers: {
          Origin: 'http://localhost:3000',
          Cookie: `${admin.sessionCookie}; ${csrf.csrfCookie}`,
          'X-CSRF-Token': csrf.csrfToken,
        },
      },
    );
    expect(approveRes.status).toBe(200);
    const approved = VendorApplicationResponseSchema.parse(await approveRes.json());
    expect(approved.status).toBe(VendorApplicationStatus.APPROVED);
    expect(approved.reviewedByUserId).toBe(admin.userId);

    // 8. Capability resolver now grants VENDOR immediately on next authenticated request
    const profileAfterApproveRes = await fetch(`${baseUrl}/account/profile`, {
      headers: { Cookie: applicant.sessionCookie },
    });
    expect(profileAfterApproveRes.status).toBe(200);
    const profileAfterApprove = PublicUserSchema.parse(await profileAfterApproveRes.json());
    expect(profileAfterApprove.capabilities).toEqual(['BUYER', 'VENDOR']);

    // 9. Double-approve is rejected (409)
    const doubleApproveRes = await fetch(
      `${baseUrl}/admin/vendors/applications/${created.id}/approve`,
      {
        method: 'POST',
        headers: {
          Origin: 'http://localhost:3000',
          Cookie: `${admin.sessionCookie}; ${csrf.csrfCookie}`,
          'X-CSRF-Token': csrf.csrfToken,
        },
      },
    );
    expect(doubleApproveRes.status).toBe(409);

    // 10. Admin suspends vendor -> capability VENDOR removed
    const sellerProfile = await prisma.sellerProfile.findUniqueOrThrow({
      where: { userId: applicant.userId },
    });
    expect(sellerProfile.status).toBe(SellerStatus.APPROVED);

    const suspendRes = await fetch(`${baseUrl}/admin/vendors/${sellerProfile.id}/suspend`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:3000',
        Cookie: `${admin.sessionCookie}; ${csrf.csrfCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
      },
      body: JSON.stringify({ reason: 'Unresolved counterfeit hardware complaint' }),
    });
    expect(suspendRes.status).toBe(200);
    const suspendedSeller = SellerProfileSummarySchema.parse(await suspendRes.json());
    expect(suspendedSeller.status).toBe(SellerStatus.SUSPENDED);

    const profileAfterSuspendRes = await fetch(`${baseUrl}/account/profile`, {
      headers: { Cookie: applicant.sessionCookie },
    });
    expect(profileAfterSuspendRes.status).toBe(200);
    const profileAfterSuspend = PublicUserSchema.parse(await profileAfterSuspendRes.json());
    expect(profileAfterSuspend.capabilities).toEqual(['BUYER']);

    // 11. Audit logs recorded for all transitions
    const audits = await prisma.auditLog.findMany({
      where: {
        OR: [{ entityId: created.id }, { entityId: sellerProfile.id }],
      },
      orderBy: { createdAt: 'asc' },
    });
    expect(audits.map((a) => a.action)).toEqual([
      'VENDOR_APPLICATION_CREATED',
      'VENDOR_APPLICATION_UPDATED',
      'VENDOR_APPLICATION_SUBMITTED',
      'VENDOR_APPLICATION_APPROVED',
      'VENDOR_SUSPENDED',
    ]);
  });

  it('prevents admin self-approval even when admin owns a pending application', async () => {
    const adminApplicant = await createAndLoginUser({ prefix: 'admin-self', role: UserRole.ADMIN });
    const csrf = await fetchCsrf();

    const createRes = await fetch(`${baseUrl}/vendors/applications`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:3000',
        Cookie: `${adminApplicant.sessionCookie}; ${csrf.csrfCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
      },
      body: JSON.stringify(validApplicationPayload()),
    });
    const appRecord = VendorApplicationResponseSchema.parse(await createRes.json());

    await fetch(`${baseUrl}/vendors/me/application/submit`, {
      method: 'POST',
      headers: {
        Origin: 'http://localhost:3000',
        Cookie: `${adminApplicant.sessionCookie}; ${csrf.csrfCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
      },
    });

    const selfApproveRes = await fetch(
      `${baseUrl}/admin/vendors/applications/${appRecord.id}/approve`,
      {
        method: 'POST',
        headers: {
          Origin: 'http://localhost:3000',
          Cookie: `${adminApplicant.sessionCookie}; ${csrf.csrfCookie}`,
          'X-CSRF-Token': csrf.csrfToken,
        },
      },
    );
    expect(selfApproveRes.status).toBe(403);
  });

  it('supports rejection, reapplication, and controlled withdrawal', async () => {
    const applicant = await createAndLoginUser({ prefix: 'reapply' });
    const admin = await createAndLoginUser({ prefix: 'admin-rej', role: UserRole.ADMIN });
    const csrf = await fetchCsrf();

    // Create & submit
    const createRes = await fetch(`${baseUrl}/vendors/applications`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:3000',
        Cookie: `${applicant.sessionCookie}; ${csrf.csrfCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
      },
      body: JSON.stringify(validApplicationPayload()),
    });
    const created = VendorApplicationResponseSchema.parse(await createRes.json());

    await fetch(`${baseUrl}/vendors/me/application/submit`, {
      method: 'POST',
      headers: {
        Origin: 'http://localhost:3000',
        Cookie: `${applicant.sessionCookie}; ${csrf.csrfCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
      },
    });

    // Reject with reason
    const rejectRes = await fetch(
      `${baseUrl}/admin/vendors/applications/${created.id}/reject`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'http://localhost:3000',
          Cookie: `${admin.sessionCookie}; ${csrf.csrfCookie}`,
          'X-CSRF-Token': csrf.csrfToken,
        },
        body: JSON.stringify({ reason: 'Business location details are too vague' }),
      },
    );
    expect(rejectRes.status).toBe(200);
    const rejected = VendorApplicationResponseSchema.parse(await rejectRes.json());
    expect(rejected.status).toBe(VendorApplicationStatus.REJECTED);
    expect(rejected.rejectionReason).toBe('Business location details are too vague');

    // Update & reapply
    await fetch(`${baseUrl}/vendors/me/application`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:3000',
        Cookie: `${applicant.sessionCookie}; ${csrf.csrfCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
      },
      body: JSON.stringify({ businessLocation: 'Kimathi House, 2nd Floor, Suite 204' }),
    });

    const reapplyRes = await fetch(`${baseUrl}/vendors/me/application/submit`, {
      method: 'POST',
      headers: {
        Origin: 'http://localhost:3000',
        Cookie: `${applicant.sessionCookie}; ${csrf.csrfCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
      },
    });
    expect(reapplyRes.status).toBe(200);
    const reapplied = VendorApplicationResponseSchema.parse(await reapplyRes.json());
    expect(reapplied.status).toBe(VendorApplicationStatus.PENDING_REVIEW);
    expect(reapplied.rejectionReason).toBeNull();

    // Approve then withdraw
    await fetch(`${baseUrl}/admin/vendors/applications/${created.id}/approve`, {
      method: 'POST',
      headers: {
        Origin: 'http://localhost:3000',
        Cookie: `${admin.sessionCookie}; ${csrf.csrfCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
      },
    });

    const withdrawRes = await fetch(`${baseUrl}/vendors/me/application/withdraw`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:3000',
        Cookie: `${applicant.sessionCookie}; ${csrf.csrfCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
      },
      body: JSON.stringify({ reason: 'Temporarily closing retail operations' }),
    });
    expect(withdrawRes.status).toBe(200);
    const withdrawn = VendorApplicationResponseSchema.parse(await withdrawRes.json());
    expect(withdrawn.status).toBe(VendorApplicationStatus.WITHDRAWN);

    // VENDOR capability revoked after withdrawal
    const profileRes = await fetch(`${baseUrl}/account/profile`, {
      headers: { Cookie: applicant.sessionCookie },
    });
    const profile = PublicUserSchema.parse(await profileRes.json());
    expect(profile.capabilities).toEqual(['BUYER']);
  });
});

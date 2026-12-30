import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { SellerStatus, ShopStatus, UserRole, UserStatus, VendorApplicationStatus } from '@prisma/client';
import {
  AdminShopListResponseSchema,
  PublicShopDetailSchema,
  PublicShopListResponseSchema,
  PublicShopProductsResponseSchema,
  SellerProfileSummarySchema,
  VendorShopResponseSchema,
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

describe('Phase 3.2 Vendor Shop Architecture (PostgreSQL + HTTP)', () => {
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
      const shops = await prisma.shop.findMany({
        where: { sellerProfileId: { in: sellerIds } },
        select: { id: true },
      });
      const shopIds = shops.map((s) => s.id);

      await prisma.auditLog.deleteMany({
        where: {
          OR: [
            { actorId: { in: ids } },
            { entityId: { in: [...ids, ...appIds, ...sellerIds, ...shopIds] } },
          ],
        },
      });
      if (shopIds.length > 0) {
        await prisma.shop.deleteMany({ where: { id: { in: shopIds } } });
      }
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
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash,
        displayName: opts.displayName ?? 'Amina Hassan',
        role: opts.role ?? UserRole.USER,
        status: opts.status ?? UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      },
      select: { id: true },
    });
    const issued = await prisma.$transaction((tx) =>
      sessionService.createSession(tx, {
        userId: user.id,
        ip: '127.0.0.1',
        userAgent: 'jest-shop-integration',
      }),
    );
    return {
      userId: user.id,
      sessionCookie: `${env.SESSION_COOKIE_NAME}=${issued.rawToken}`,
      email,
    };
  }

  async function createApprovedVendor(opts: {
    prefix: string;
    displayName?: string;
    shopName?: string;
  }): Promise<{
    userId: string;
    sellerProfileId: string;
    sessionCookie: string;
    email: string;
  }> {
    const user = await createAndLoginUser({
      prefix: opts.prefix,
      displayName: opts.displayName ?? 'Kamau Hardware',
    });
    const seller = await prisma.sellerProfile.create({
      data: {
        userId: user.userId,
        shopName: opts.shopName ?? `Kimathi Tech ${Math.random().toString(36).slice(2, 6)}`,
        bio: 'Quality refurbished laptops and networking equipment in Kenya.',
        status: SellerStatus.APPROVED,
      },
      select: { id: true },
    });
    await prisma.vendorApplication.create({
      data: {
        userId: user.userId,
        businessName: opts.shopName ?? 'Kimathi Tech',
        businessDescription: 'Quality refurbished laptops and networking equipment in Kenya.',
        businessLocation: 'Kimathi Street, Nairobi',
        county: 'Nairobi',
        town: 'Nairobi',
        businessEmail: user.email,
        businessPhone: '+254712345678',
        status: VendorApplicationStatus.APPROVED,
        submittedAt: new Date(),
        reviewedAt: new Date(),
      },
    });
    return { ...user, sellerProfileId: seller.id };
  }

  function authedHeaders(sessionCookie: string, csrf: CsrfSession): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      Origin: 'http://localhost:3000',
      Cookie: `${sessionCookie}; ${csrf.csrfCookie}`,
      'X-CSRF-Token': csrf.csrfToken,
    };
  }

  describe('Shop creation & ownership', () => {
    it('allows an approved vendor to initialize a shop, prevents duplicates and concurrent duplicates, and blocks buyers/unapproved vendors', async () => {
      const csrf = await fetchCsrf();
      const buyer = await createAndLoginUser({ prefix: 'buyer' });
      const pendingUser = await createAndLoginUser({ prefix: 'pending-vendor' });
      await prisma.sellerProfile.create({
        data: {
          userId: pendingUser.userId,
          shopName: 'Pending Shop',
          status: SellerStatus.PENDING,
        },
      });

      const buyerRes = await fetch(`${baseUrl}/vendors/me/shop`, {
        method: 'POST',
        headers: authedHeaders(buyer.sessionCookie, csrf),
        body: JSON.stringify({ name: 'Buyer Attempt' }),
      });
      expect(buyerRes.status).toBe(403);

      const pendingRes = await fetch(`${baseUrl}/vendors/me/shop`, {
        method: 'POST',
        headers: authedHeaders(pendingUser.sessionCookie, csrf),
        body: JSON.stringify({ name: 'Pending Attempt' }),
      });
      expect(pendingRes.status).toBe(403);

      const vendor = await createApprovedVendor({ prefix: 'approved-vendor' });
      const [r1, r2] = await Promise.all([
        fetch(`${baseUrl}/vendors/me/shop`, {
          method: 'POST',
          headers: authedHeaders(vendor.sessionCookie, csrf),
          body: JSON.stringify({
            name: 'Nairobi Silicon Hub',
            shortDescription: 'Enterprise servers and laptops',
          }),
        }),
        fetch(`${baseUrl}/vendors/me/shop`, {
          method: 'POST',
          headers: authedHeaders(vendor.sessionCookie, csrf),
          body: JSON.stringify({
            name: 'Nairobi Silicon Hub',
            shortDescription: 'Enterprise servers and laptops',
          }),
        }),
      ]);

      const statuses = [r1.status, r2.status].sort();
      expect(statuses).toEqual([201, 409]);

      const createdPayload = VendorShopResponseSchema.parse(
        r1.status === 201 ? await r1.json() : await r2.json(),
      );
      expect(createdPayload.sellerProfileId).toBe(vendor.sellerProfileId);
      expect(createdPayload.status).toBe(ShopStatus.DRAFT);
      expect(createdPayload.slug).toBe('nairobi-silicon-hub');

      const dbCount = await prisma.shop.count({
        where: { sellerProfileId: vendor.sellerProfileId },
      });
      expect(dbCount).toBe(1);

      const dupRes = await fetch(`${baseUrl}/vendors/me/shop`, {
        method: 'POST',
        headers: authedHeaders(vendor.sessionCookie, csrf),
        body: JSON.stringify({ name: 'Second Shop Attempt' }),
      });
      expect(dupRes.status).toBe(409);

      const createAudit = await prisma.auditLog.findFirst({
        where: { entityType: 'Shop', entityId: createdPayload.id, action: 'SHOP_CREATED' },
      });
      expect(createAudit).not.toBeNull();
    });
  });

  describe('Profile management, slugs, and media references', () => {
    it('updates permitted fields, rejects protected/invalid fields, handles slug collisions, reserved slugs, and concurrent slug updates', async () => {
      const csrf = await fetchCsrf();
      const vendorA = await createApprovedVendor({ prefix: 'vendor-a' });
      const vendorB = await createApprovedVendor({ prefix: 'vendor-b' });

      const createA = await fetch(`${baseUrl}/vendors/me/shop`, {
        method: 'POST',
        headers: authedHeaders(vendorA.sessionCookie, csrf),
        body: JSON.stringify({ name: 'Mombasa Fiber Gear' }),
      });
      expect(createA.status).toBe(201);
      const shopA = VendorShopResponseSchema.parse(await createA.json());
      expect(shopA.slug).toBe('mombasa-fiber-gear');

      // Auto-generated slug collision handling
      const createB = await fetch(`${baseUrl}/vendors/me/shop`, {
        method: 'POST',
        headers: authedHeaders(vendorB.sessionCookie, csrf),
        body: JSON.stringify({ name: 'Mombasa Fiber Gear' }),
      });
      expect(createB.status).toBe(201);
      const shopB = VendorShopResponseSchema.parse(await createB.json());
      expect(shopB.slug).toBe('mombasa-fiber-gear-2');

      // Reject reserved slug
      const reservedRes = await fetch(`${baseUrl}/vendors/me/shop`, {
        method: 'PATCH',
        headers: authedHeaders(vendorA.sessionCookie, csrf),
        body: JSON.stringify({ slug: 'admin' }),
      });
      expect(reservedRes.status).toBe(400);

      // Reject protected fields and URL media reference
      for (const badPayload of [
        { status: 'ACTIVE' },
        { sellerProfileId: vendorB.sellerProfileId },
        { suspensionReason: 'none' },
        { logoMediaId: 'https://cdn.example.com/logo.png' },
        { publicPhone: '12345' },
      ]) {
        const badRes = await fetch(`${baseUrl}/vendors/me/shop`, {
          method: 'PATCH',
          headers: authedHeaders(vendorA.sessionCookie, csrf),
          body: JSON.stringify(badPayload),
        });
        expect(badRes.status).toBe(400);
      }

      // Permitted profile update + phone normalization + media ID
      const updateRes = await fetch(`${baseUrl}/vendors/me/shop`, {
        method: 'PATCH',
        headers: authedHeaders(vendorA.sessionCookie, csrf),
        body: JSON.stringify({
          shortDescription: 'Switches, routers, and SFP transceivers',
          description: 'Authorized supplier of enterprise networking hardware in Mombasa.',
          county: 'Mombasa',
          town: 'Nyali',
          publicPhone: '0722112233',
          logoMediaId: 'shops/mombasa-logo-01',
          bannerMediaId: 'shops/mombasa-banner-01',
        }),
      });
      expect(updateRes.status).toBe(200);
      const updatedA = VendorShopResponseSchema.parse(await updateRes.json());
      expect(updatedA.publicPhone).toBe('+254722112233');
      expect(updatedA.logoMediaId).toBe('shops/mombasa-logo-01');

      // Concurrent slug update to the same target slug
      const targetSlug = `shared-slug-${Date.now()}`;
      const [s1, s2] = await Promise.all([
        fetch(`${baseUrl}/vendors/me/shop`, {
          method: 'PATCH',
          headers: authedHeaders(vendorA.sessionCookie, csrf),
          body: JSON.stringify({ slug: targetSlug }),
        }),
        fetch(`${baseUrl}/vendors/me/shop`, {
          method: 'PATCH',
          headers: authedHeaders(vendorB.sessionCookie, csrf),
          body: JSON.stringify({ slug: targetSlug }),
        }),
      ]);
      expect([s1.status, s2.status].sort()).toEqual([200, 409]);

      const slugAudit = await prisma.auditLog.findFirst({
        where: { action: 'SHOP_SLUG_CHANGED' },
      });
      expect(slugAudit).not.toBeNull();
    });
  });

  describe('Publication, lifecycle, vendor suspension/reinstatement, and public discovery', () => {
    it('enforces publication requirements, vendor/admin lifecycle rules, and public discovery filters without leaking private data', async () => {
      const csrf = await fetchCsrf();
      const admin = await createAndLoginUser({
        prefix: 'admin-mod',
        role: UserRole.ADMIN,
        displayName: 'Platform Admin',
      });
      const vendor1 = await createApprovedVendor({
        prefix: 'vendor-one',
        displayName: 'Wanjiku Electronics',
      });
      const vendor2 = await createApprovedVendor({
        prefix: 'vendor-two',
        displayName: 'Kisumu Networks',
      });

      // Create incomplete shop for vendor1 (override description/county to null)
      const createIncomplete = await fetch(`${baseUrl}/vendors/me/shop`, {
        method: 'POST',
        headers: authedHeaders(vendor1.sessionCookie, csrf),
        body: JSON.stringify({
          name: 'Wanjiku Tech Store',
          slug: `wanjiku-tech-${Date.now()}`,
          description: null,
          county: null,
          town: null,
          publicEmail: null,
          publicPhone: null,
        }),
      });
      expect(createIncomplete.status).toBe(201);

      const failPublish = await fetch(`${baseUrl}/vendors/me/shop/publish`, {
        method: 'POST',
        headers: authedHeaders(vendor1.sessionCookie, csrf),
      });
      expect(failPublish.status).toBe(400);

      // Complete required fields and publish
      await fetch(`${baseUrl}/vendors/me/shop`, {
        method: 'PATCH',
        headers: authedHeaders(vendor1.sessionCookie, csrf),
        body: JSON.stringify({
          shortDescription: 'Workstation laptops and accessories',
          description: 'Refurbished ThinkPads, monitors, and docking stations in Nairobi.',
          county: 'Nairobi',
          town: 'Westlands',
          publicEmail: 'hello@wanjikutech.co.ke',
        }),
      });

      const publish1 = await fetch(`${baseUrl}/vendors/me/shop/publish`, {
        method: 'POST',
        headers: authedHeaders(vendor1.sessionCookie, csrf),
      });
      expect(publish1.status).toBe(200);
      const shop1 = VendorShopResponseSchema.parse(await publish1.json());
      expect(shop1.status).toBe(ShopStatus.ACTIVE);
      expect(shop1.publishedAt).not.toBeNull();

      // Create and publish vendor2 shop in Kisumu
      const slug2 = `kisumu-net-${Date.now()}`;
      await fetch(`${baseUrl}/vendors/me/shop`, {
        method: 'POST',
        headers: authedHeaders(vendor2.sessionCookie, csrf),
        body: JSON.stringify({
          name: 'Kisumu Net Solutions',
          slug: slug2,
          shortDescription: 'MikroTik and Ubiquiti hardware',
          description: 'Authorized distributor of MikroTik routers and Ubiquiti access points.',
          county: 'Kisumu',
          town: 'Kisumu',
          publicPhone: '+254733001122',
        }),
      });
      const publish2 = await fetch(`${baseUrl}/vendors/me/shop/publish`, {
        method: 'POST',
        headers: authedHeaders(vendor2.sessionCookie, csrf),
      });
      expect(publish2.status).toBe(200);

      // Public discovery: filter by county, search, and check detail + products placeholder
      const listNairobi = await fetch(
        `${baseUrl}/shops?county=nairobi&search=${encodeURIComponent(shop1.name)}&sort=name_asc`,
      );
      expect(listNairobi.status).toBe(200);
      const nairobiData = PublicShopListResponseSchema.parse(await listNairobi.json());
      expect(nairobiData.data.some((s) => s.slug === shop1.slug)).toBe(true);
      expect(nairobiData.data.some((s) => s.slug === slug2)).toBe(false);

      const searchKisumu = await fetch(`${baseUrl}/shops?search=MikroTik`);
      expect(searchKisumu.status).toBe(200);
      const kisumuData = PublicShopListResponseSchema.parse(await searchKisumu.json());
      expect(kisumuData.data.some((s) => s.slug === slug2)).toBe(true);

      const detailRes = await fetch(`${baseUrl}/shops/${shop1.slug}`);
      expect(detailRes.status).toBe(200);
      const detailRaw = (await detailRes.json()) as Record<string, unknown>;
      const detail = PublicShopDetailSchema.parse(detailRaw);
      expect(detail.vendor.displayName).toBe('Wanjiku Electronics');
      expect('sellerProfileId' in detailRaw).toBe(false);
      expect('suspensionReason' in detailRaw).toBe(false);

      const productsRes = await fetch(`${baseUrl}/shops/${shop1.slug}/products`);
      expect(productsRes.status).toBe(200);
      expect(PublicShopProductsResponseSchema.parse(await productsRes.json())).toEqual({
        data: [],
        page: 1,
        pageSize: 20,
        total: 0,
      });

      // Non-admin cannot call admin moderation
      const forbiddenSuspend = await fetch(`${baseUrl}/admin/shops/${shop1.id}/suspend`, {
        method: 'POST',
        headers: authedHeaders(vendor2.sessionCookie, csrf),
        body: JSON.stringify({ reason: 'Unauthorized attempt' }),
      });
      expect(forbiddenSuspend.status).toBe(403);

      // Suspending vendor1 via Phase 3.1 endpoint removes shop1 from public discovery
      const suspendVendorRes = await fetch(
        `${baseUrl}/admin/vendors/${vendor1.sellerProfileId}/suspend`,
        {
          method: 'POST',
          headers: authedHeaders(admin.sessionCookie, csrf),
          body: JSON.stringify({ reason: 'Compliance audit hold' }),
        },
      );
      expect(suspendVendorRes.status).toBe(200);
      SellerProfileSummarySchema.parse(await suspendVendorRes.json());

      expect((await fetch(`${baseUrl}/shops/${shop1.slug}`)).status).toBe(404);
      expect((await fetch(`${baseUrl}/shops/${shop1.slug}/products`)).status).toBe(404);

      // Suspended vendor cannot publish or reactivate their shop
      expect(
        (
          await fetch(`${baseUrl}/vendors/me/shop/publish`, {
            method: 'POST',
            headers: authedHeaders(vendor1.sessionCookie, csrf),
          })
        ).status,
      ).toBe(403);

      // Non-admin cannot reinstate vendor
      expect(
        (
          await fetch(`${baseUrl}/admin/vendors/${vendor1.sellerProfileId}/reinstate`, {
            method: 'POST',
            headers: authedHeaders(vendor2.sessionCookie, csrf),
            body: JSON.stringify({ reason: 'Self attempt' }),
          })
        ).status,
      ).toBe(403);

      // Admin reinstates vendor1; shop stays SUSPENDED until explicit admin reactivation
      const reinstateRes = await fetch(
        `${baseUrl}/admin/vendors/${vendor1.sellerProfileId}/reinstate`,
        {
          method: 'POST',
          headers: authedHeaders(admin.sessionCookie, csrf),
          body: JSON.stringify({ reason: 'Compliance documents verified' }),
        },
      );
      expect(reinstateRes.status).toBe(200);
      expect((await reinstateRes.json()).status).toBe(SellerStatus.APPROVED);
      expect((await fetch(`${baseUrl}/shops/${shop1.slug}`)).status).toBe(404);

      // Admin explicitly reactivates shop1
      const reactivateRes = await fetch(`${baseUrl}/admin/shops/${shop1.id}/reactivate`, {
        method: 'POST',
        headers: authedHeaders(admin.sessionCookie, csrf),
        body: JSON.stringify({ reason: 'Shop cleared for public listing' }),
      });
      expect(reactivateRes.status).toBe(200);
      expect(VendorShopResponseSchema.parse(await reactivateRes.json()).status).toBe(
        ShopStatus.ACTIVE,
      );
      expect((await fetch(`${baseUrl}/shops/${shop1.slug}`)).status).toBe(200);

      // Admin list shops
      const adminListRes = await fetch(`${baseUrl}/admin/shops?status=ACTIVE`, {
        headers: { Cookie: admin.sessionCookie },
      });
      expect(adminListRes.status).toBe(200);
      expect(AdminShopListResponseSchema.parse(await adminListRes.json()).total).toBeGreaterThanOrEqual(
        2,
      );

      // Vendor closes shop2 -> cannot be reactivated by vendor
      const closeRes = await fetch(`${baseUrl}/vendors/me/shop/close`, {
        method: 'POST',
        headers: authedHeaders(vendor2.sessionCookie, csrf),
        body: JSON.stringify({ reason: 'Relocating warehouse' }),
      });
      expect(closeRes.status).toBe(200);
      expect(VendorShopResponseSchema.parse(await closeRes.json()).status).toBe(ShopStatus.CLOSED);

      expect((await fetch(`${baseUrl}/shops/${slug2}`)).status).toBe(404);
      expect(
        (
          await fetch(`${baseUrl}/vendors/me/shop/publish`, {
            method: 'POST',
            headers: authedHeaders(vendor2.sessionCookie, csrf),
          })
        ).status,
      ).toBe(409);
    });
  });
});

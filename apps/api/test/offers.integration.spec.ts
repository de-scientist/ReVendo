import 'reflect-metadata';
import fs from 'node:fs';
import path from 'node:path';
import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  BrandStatus,
  CategoryStatus,
  ProductOfferCondition,
  ProductOfferStatus,
  ProductStatus,
  ReturnPolicyType,
  SellerStatus,
  ShopStatus,
  UserRole,
  UserStatus,
  WarrantyType,
} from '@prisma/client';
import {
  AdminOfferListResponseSchema,
  AdminOfferResponseSchema,
  PublicProductOffersResponseSchema,
  PublicShopProductsResponseSchema,
  VendorOfferListResponseSchema,
  VendorOfferResponseSchema,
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

describe('Phase 3.4 Vendor Product Offers & Listing Management (PostgreSQL + HTTP)', () => {
  let app: INestApplication;
  let baseUrl: string;
  let prisma: PrismaService;
  let passwordHasher: PasswordHasherService;
  let sessionService: SessionService;
  let env: AppEnv;

  const createdEmails: string[] = [];
  const createdProductIds: string[] = [];
  const createdCategoryIds: string[] = [];
  const createdBrandIds: string[] = [];
  const createdOfferIds: string[] = [];

  beforeAll(async () => {
    const envPath = path.resolve(__dirname, '../../../.env');
    if (!process.env.DATABASE_URL && fs.existsSync(envPath)) {
      const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
      for (const line of lines) {
        const match = /^DATABASE_URL=(.+)$/.exec(line.trim());
        if (match) {
          process.env.DATABASE_URL = match[1].replace(/^["']|["']$/g, '');
          break;
        }
      }
    }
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
    const users =
      createdEmails.length > 0
        ? await prisma.user.findMany({
            where: { email: { in: createdEmails } },
            select: { id: true },
          })
        : [];
    const userIds = users.map((u) => u.id);

    const sellerProfiles =
      userIds.length > 0
        ? await prisma.sellerProfile.findMany({
            where: { userId: { in: userIds } },
            select: { id: true },
          })
        : [];
    const sellerIds = sellerProfiles.map((s) => s.id);

    const offers = await prisma.productOffer.findMany({
      where: {
        OR: [
          ...(createdOfferIds.length > 0 ? [{ id: { in: createdOfferIds } }] : []),
          ...(sellerIds.length > 0 ? [{ sellerProfileId: { in: sellerIds } }] : []),
        ],
      },
      select: { id: true },
    });
    const offerIds = offers.map((o) => o.id);

    await prisma.auditLog.deleteMany({
      where: {
        OR: [
          ...(userIds.length > 0 ? [{ actorId: { in: userIds } }] : []),
          ...(offerIds.length > 0 ? [{ entityId: { in: offerIds } }] : []),
          ...(createdProductIds.length > 0 ? [{ entityId: { in: createdProductIds } }] : []),
        ],
      },
    });

    if (offerIds.length > 0) {
      await prisma.productOffer.deleteMany({ where: { id: { in: offerIds } } });
    }
    if (sellerIds.length > 0) {
      await prisma.shop.deleteMany({ where: { sellerProfileId: { in: sellerIds } } });
      await prisma.sellerProfile.deleteMany({ where: { id: { in: sellerIds } } });
    }
    if (userIds.length > 0) {
      await prisma.vendorApplication.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    if (createdProductIds.length > 0) {
      await prisma.product.deleteMany({ where: { id: { in: createdProductIds } } });
    }
    if (createdCategoryIds.length > 0) {
      await prisma.category.deleteMany({ where: { id: { in: createdCategoryIds } } });
    }
    if (createdBrandIds.length > 0) {
      await prisma.brand.deleteMany({ where: { id: { in: createdBrandIds } } });
    }

    createdEmails.length = 0;
    createdProductIds.length = 0;
    createdCategoryIds.length = 0;
    createdBrandIds.length = 0;
    createdOfferIds.length = 0;
  });

  afterAll(async () => {
    await app.close();
  });

  async function issueCsrf(): Promise<CsrfSession> {
    const res = await fetch(`${baseUrl}/auth/csrf`);
    const body = (await res.json()) as { csrfToken: string };
    const setCookies = res.headers.getSetCookie();
    const csrfCookie = setCookies.find((c) => c.startsWith(`${env.CSRF_COOKIE_NAME}=`));
    if (!csrfCookie) {
      throw new Error('CSRF cookie not returned');
    }
    return { csrfToken: body.csrfToken, csrfCookie: csrfCookie.split(';')[0] };
  }

  async function createSessionForUser(params: {
    email: string;
    role?: UserRole;
    status?: UserStatus;
    vendor?: { shopSlug: string; shopName: string; shopStatus?: ShopStatus };
  }) {
    createdEmails.push(params.email);
    const passwordHash = await passwordHasher.hash('StrongPass#2026!');
    const user = await prisma.user.create({
      data: {
        email: params.email,
        passwordHash,
        displayName: params.email.split('@')[0],
        role: params.role ?? UserRole.USER,
        status: params.status ?? UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      },
    });

    let sellerProfileId: string | null = null;
    let shopId: string | null = null;
    if (params.vendor) {
      const seller = await prisma.sellerProfile.create({
        data: {
          userId: user.id,
          shopName: params.vendor.shopName,
          status: SellerStatus.APPROVED,
        },
      });
      sellerProfileId = seller.id;
      const shop = await prisma.shop.create({
        data: {
          sellerProfileId: seller.id,
          name: params.vendor.shopName,
          slug: params.vendor.shopSlug,
          description: 'Authorized Kenya IT hardware reseller.',
          county: 'Nairobi',
          town: 'Westlands',
          publicEmail: params.email,
          status: params.vendor.shopStatus ?? ShopStatus.ACTIVE,
          publishedAt:
            (params.vendor.shopStatus ?? ShopStatus.ACTIVE) === ShopStatus.ACTIVE
              ? new Date()
              : null,
        },
      });
      shopId = shop.id;
    }

    const session = await sessionService.createSession(prisma, { userId: user.id });
    const sessionCookie = `${env.SESSION_COOKIE_NAME}=${session.rawToken}`;
    const csrf = await issueCsrf();
    return { user, sellerProfileId, shopId, sessionCookie, csrf };
  }

  async function createCanonicalProduct(suffix: string, status: ProductStatus = ProductStatus.ACTIVE) {
    const category = await prisma.category.create({
      data: {
        name: `Laptops ${suffix}`,
        slug: `laptops-${suffix}`,
        status: CategoryStatus.ACTIVE,
      },
    });
    createdCategoryIds.push(category.id);

    const brand = await prisma.brand.create({
      data: {
        name: `Lenovo ${suffix}`,
        normalizedName: `lenovo ${suffix}`,
        slug: `lenovo-${suffix}`,
        status: BrandStatus.ACTIVE,
      },
    });
    createdBrandIds.push(brand.id);

    const product = await prisma.product.create({
      data: {
        name: `ThinkPad T14 ${suffix}`,
        slug: `thinkpad-t14-${suffix}`,
        description: 'Canonical business laptop for Kenya enterprise buyers.',
        brandId: brand.id,
        model: `T14-${suffix}`,
        normalizedModel: `t14-${suffix}`,
        categoryId: category.id,
        status,
        publishedAt: status === ProductStatus.ACTIVE ? new Date() : null,
        archivedAt: status === ProductStatus.ARCHIVED ? new Date() : null,
      },
    });
    createdProductIds.push(product.id);
    return { category, brand, product };
  }

  function authHeaders(sessionCookie: string, csrf?: CsrfSession) {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Cookie: csrf ? `${sessionCookie}; ${csrf.csrfCookie}` : sessionCookie,
    };
    if (csrf) {
      headers['X-CSRF-Token'] = csrf.csrfToken;
    }
    return headers;
  }

  it('enforces auth, buyer isolation, CSRF, ownership, and full offer lifecycle with audit logs', async () => {
    const suffix = Date.now().toString(36);
    const { product } = await createCanonicalProduct(suffix, ProductStatus.ACTIVE);
    const { product: archivedProduct } = await createCanonicalProduct(
      `${suffix}-arch`,
      ProductStatus.ARCHIVED,
    );

    const buyer = await createSessionForUser({ email: `buyer-${suffix}@revendo.co.ke` });
    const vendor1 = await createSessionForUser({
      email: `vendor1-${suffix}@revendo.co.ke`,
      vendor: { shopSlug: `shop-one-${suffix}`, shopName: `Shop One ${suffix}` },
    });
    const vendor2 = await createSessionForUser({
      email: `vendor2-${suffix}@revendo.co.ke`,
      vendor: { shopSlug: `shop-two-${suffix}`, shopName: `Shop Two ${suffix}` },
    });
    const admin = await createSessionForUser({
      email: `admin-${suffix}@revendo.co.ke`,
      role: UserRole.ADMIN,
    });

    // 1. Unauthenticated and buyer access blocked
    const unauthRes = await fetch(`${baseUrl}/vendors/me/offers`);
    expect(unauthRes.status).toBe(401);

    const buyerRes = await fetch(`${baseUrl}/vendors/me/offers`, {
      headers: { Cookie: buyer.sessionCookie },
    });
    expect(buyerRes.status).toBe(403);

    // 2. CSRF protection on mutations
    const noCsrfRes = await fetch(`${baseUrl}/vendors/me/offers`, {
      method: 'POST',
      headers: authHeaders(vendor1.sessionCookie),
      body: JSON.stringify({}),
    });
    expect(noCsrfRes.status).toBe(403);

    // 3. Rejects archived canonical product and unauthorized ownership fields
    const protectedFieldRes = await fetch(`${baseUrl}/vendors/me/offers`, {
      method: 'POST',
      headers: authHeaders(vendor1.sessionCookie, vendor1.csrf),
      body: JSON.stringify({
        productId: product.id,
        sellerProfileId: vendor2.sellerProfileId,
        vendorSku: 'SKU-001',
        priceMinor: '12500000',
        stockQuantity: 4,
        condition: ProductOfferCondition.NEW,
        warrantyType: WarrantyType.NONE,
        returnPolicyType: ReturnPolicyType.NOT_ACCEPTED,
      }),
    });
    expect(protectedFieldRes.status).toBe(400);

    const archivedProdRes = await fetch(`${baseUrl}/vendors/me/offers`, {
      method: 'POST',
      headers: authHeaders(vendor1.sessionCookie, vendor1.csrf),
      body: JSON.stringify({
        productId: archivedProduct.id,
        vendorSku: 'SKU-ARCH-001',
        priceMinor: '12500000',
        stockQuantity: 4,
        condition: ProductOfferCondition.NEW,
        warrantyType: WarrantyType.NONE,
        returnPolicyType: ReturnPolicyType.NOT_ACCEPTED,
      }),
    });
    expect(archivedProdRes.status).toBe(409);

    // 4. Vendor 1 creates DRAFT offer
    const createRes = await fetch(`${baseUrl}/vendors/me/offers`, {
      method: 'POST',
      headers: authHeaders(vendor1.sessionCookie, vendor1.csrf),
      body: JSON.stringify({
        productId: product.id,
        vendorSku: ' len-t14-001 ',
        priceMinor: '12500000',
        currency: 'KES',
        stockQuantity: 4,
        condition: ProductOfferCondition.NEW,
        offerTitle: 'Brand New ThinkPad T14',
        offerDescription: 'Includes 12-month manufacturer warranty and Kenyan plug.',
        warrantyType: WarrantyType.MANUFACTURER,
        warrantyDurationMonths: 12,
        returnPolicyType: ReturnPolicyType.ACCEPTED,
        returnWindowDays: 14,
      }),
    });
    expect(createRes.status).toBe(201);
    const createdOffer = VendorOfferResponseSchema.parse(await createRes.json());
    createdOfferIds.push(createdOffer.id);
    expect(createdOffer.status).toBe(ProductOfferStatus.DRAFT);
    expect(createdOffer.vendorSku).toBe('LEN-T14-001');

    // 5. Vendor 2 cannot read or update Vendor 1's draft
    const crossReadRes = await fetch(`${baseUrl}/vendors/me/offers/${createdOffer.id}`, {
      headers: { Cookie: vendor2.sessionCookie },
    });
    expect(crossReadRes.status).toBe(404);

    // 6. Vendor 1 submits -> Admin rejects -> Vendor 1 fixes & resubmits -> Admin approves
    const submit1Res = await fetch(`${baseUrl}/vendors/me/offers/${createdOffer.id}/submit`, {
      method: 'POST',
      headers: authHeaders(vendor1.sessionCookie, vendor1.csrf),
    });
    expect(submit1Res.status).toBe(200);
    expect((await submit1Res.json()).status).toBe(ProductOfferStatus.PENDING_REVIEW);

    const rejectRes = await fetch(`${baseUrl}/admin/offers/${createdOffer.id}/reject`, {
      method: 'POST',
      headers: authHeaders(admin.sessionCookie, admin.csrf),
      body: JSON.stringify({ reason: 'Please clarify warranty service center in Kenya' }),
    });
    expect(rejectRes.status).toBe(200);
    const rejected = AdminOfferResponseSchema.parse(await rejectRes.json());
    expect(rejected.status).toBe(ProductOfferStatus.REJECTED);
    expect(rejected.rejectionReason).toContain('warranty service center');

    const fixRes = await fetch(`${baseUrl}/vendors/me/offers/${createdOffer.id}`, {
      method: 'PATCH',
      headers: authHeaders(vendor1.sessionCookie, vendor1.csrf),
      body: JSON.stringify({ warrantyDescription: 'Lenovo Nairobi Authorized Service Center' }),
    });
    expect(fixRes.status).toBe(200);

    const submit2Res = await fetch(`${baseUrl}/vendors/me/offers/${createdOffer.id}/submit`, {
      method: 'POST',
      headers: authHeaders(vendor1.sessionCookie, vendor1.csrf),
    });
    expect(submit2Res.status).toBe(200);

    const approveRes = await fetch(`${baseUrl}/admin/offers/${createdOffer.id}/approve`, {
      method: 'POST',
      headers: authHeaders(admin.sessionCookie, admin.csrf),
      body: JSON.stringify({ reason: 'Verified' }),
    });
    expect(approveRes.status).toBe(200);
    const approved = AdminOfferResponseSchema.parse(await approveRes.json());
    expect(approved.status).toBe(ProductOfferStatus.ACTIVE);

    // 7. Vendor 2 independently offers the same canonical product with the SAME vendorSku
    const v2CreateRes = await fetch(`${baseUrl}/vendors/me/offers`, {
      method: 'POST',
      headers: authHeaders(vendor2.sessionCookie, vendor2.csrf),
      body: JSON.stringify({
        productId: product.id,
        vendorSku: 'LEN-T14-001',
        priceMinor: '11900000',
        stockQuantity: 2,
        condition: ProductOfferCondition.REFURBISHED,
        warrantyType: WarrantyType.SELLER,
        warrantyDurationMonths: 6,
        returnPolicyType: ReturnPolicyType.CONDITIONAL,
        returnWindowDays: 7,
        returnPolicyDescription: 'Return accepted for hardware defects only',
      }),
    });
    expect(v2CreateRes.status).toBe(201);
    const v2Offer = VendorOfferResponseSchema.parse(await v2CreateRes.json());
    createdOfferIds.push(v2Offer.id);

    await fetch(`${baseUrl}/vendors/me/offers/${v2Offer.id}/submit`, {
      method: 'POST',
      headers: authHeaders(vendor2.sessionCookie, vendor2.csrf),
    });
    await fetch(`${baseUrl}/admin/offers/${v2Offer.id}/approve`, {
      method: 'POST',
      headers: authHeaders(admin.sessionCookie, admin.csrf),
      body: JSON.stringify({}),
    });

    // 8. Public visibility: both offers visible on product, sorted by price_asc, no internal fields
    const pubProdRes = await fetch(`${baseUrl}/products/${product.slug}/offers`);
    expect(pubProdRes.status).toBe(200);
    const pubProdBody = PublicProductOffersResponseSchema.parse(await pubProdRes.json());
    expect(pubProdBody.total).toBe(2);
    expect(pubProdBody.data[0].priceMinor).toBe('11900000');
    expect(pubProdBody.data[1].priceMinor).toBe('12500000');

    // Public shop products endpoint returns real offers
    const pubShopRes = await fetch(`${baseUrl}/shops/shop-one-${suffix}/products`);
    expect(pubShopRes.status).toBe(200);
    const pubShopBody = PublicShopProductsResponseSchema.parse(await pubShopRes.json());
    expect(pubShopBody.total).toBe(1);
    expect(pubShopBody.data[0].product.id).toBe(product.id);

    // 9. Zero-stock offer is excluded from public results
    const zeroStockRes = await fetch(`${baseUrl}/vendors/me/offers/${createdOffer.id}`, {
      method: 'PATCH',
      headers: authHeaders(vendor1.sessionCookie, vendor1.csrf),
      body: JSON.stringify({ stockQuantity: 0 }),
    });
    expect(zeroStockRes.status).toBe(200);
    expect((await zeroStockRes.json()).status).toBe(ProductOfferStatus.ACTIVE);

    const pubAfterZero = PublicProductOffersResponseSchema.parse(
      await (await fetch(`${baseUrl}/products/${product.slug}/offers`)).json(),
    );
    expect(pubAfterZero.total).toBe(1);
    expect(pubAfterZero.data[0].id).toBe(v2Offer.id);

    // Restore stock for suspension tests
    await fetch(`${baseUrl}/vendors/me/offers/${createdOffer.id}`, {
      method: 'PATCH',
      headers: authHeaders(vendor1.sessionCookie, vendor1.csrf),
      body: JSON.stringify({ stockQuantity: 3 }),
    });

    // 10. Shop suspension removes offers publicly, and shop reactivation does NOT auto-republish
    const suspendShopRes = await fetch(`${baseUrl}/admin/shops/${vendor1.shopId}/suspend`, {
      method: 'POST',
      headers: authHeaders(admin.sessionCookie, admin.csrf),
      body: JSON.stringify({ reason: 'Compliance check required' }),
    });
    expect(suspendShopRes.status).toBe(200);

    const pubAfterShopSuspend = PublicProductOffersResponseSchema.parse(
      await (await fetch(`${baseUrl}/products/${product.slug}/offers`)).json(),
    );
    expect(pubAfterShopSuspend.total).toBe(1);

    const reactivateShopRes = await fetch(`${baseUrl}/admin/shops/${vendor1.shopId}/reactivate`, {
      method: 'POST',
      headers: authHeaders(admin.sessionCookie, admin.csrf),
      body: JSON.stringify({ reason: 'Compliance check passed' }),
    });
    expect(reactivateShopRes.status).toBe(200);

    const pubAfterShopReactivate = PublicProductOffersResponseSchema.parse(
      await (await fetch(`${baseUrl}/products/${product.slug}/offers`)).json(),
    );
    expect(pubAfterShopReactivate.total).toBe(1); // still 1 — offer remains SUSPENDED

    // Admin explicitly reactivates offer
    const reactivateOfferRes = await fetch(`${baseUrl}/admin/offers/${createdOffer.id}/reactivate`, {
      method: 'POST',
      headers: authHeaders(admin.sessionCookie, admin.csrf),
      body: JSON.stringify({ reason: 'Offer verified after shop reinstatement' }),
    });
    expect(reactivateOfferRes.status).toBe(200);
    expect((await reactivateOfferRes.json()).status).toBe(ProductOfferStatus.ACTIVE);

    // 11. Vendor suspension removes offers publicly, and vendor reinstatement does NOT auto-republish
    const suspendVendorRes = await fetch(
      `${baseUrl}/admin/vendors/${vendor2.sellerProfileId}/suspend`,
      {
        method: 'POST',
        headers: authHeaders(admin.sessionCookie, admin.csrf),
        body: JSON.stringify({ reason: 'Vendor audit hold' }),
      },
    );
    expect(suspendVendorRes.status).toBe(200);

    const pubAfterVendorSuspend = PublicProductOffersResponseSchema.parse(
      await (await fetch(`${baseUrl}/products/${product.slug}/offers`)).json(),
    );
    expect(pubAfterVendorSuspend.total).toBe(1);
    expect(pubAfterVendorSuspend.data[0].id).toBe(createdOffer.id);

    const reinstateVendorRes = await fetch(
      `${baseUrl}/admin/vendors/${vendor2.sellerProfileId}/reinstate`,
      {
        method: 'POST',
        headers: authHeaders(admin.sessionCookie, admin.csrf),
        body: JSON.stringify({ reason: 'Audit cleared' }),
      },
    );
    expect(reinstateVendorRes.status).toBe(200);

    const adminV2Check = AdminOfferResponseSchema.parse(
      await (
        await fetch(`${baseUrl}/admin/offers/${v2Offer.id}`, {
          headers: { Cookie: admin.sessionCookie },
        })
      ).json(),
    );
    expect(adminV2Check.status).toBe(ProductOfferStatus.SUSPENDED);

    // 12. Vendor list & Admin list endpoints validate cleanly
    const vendorList = VendorOfferListResponseSchema.parse(
      await (
        await fetch(`${baseUrl}/vendors/me/offers?status=ACTIVE`, {
          headers: { Cookie: vendor1.sessionCookie },
        })
      ).json(),
    );
    expect(vendorList.total).toBe(1);

    const adminList = AdminOfferListResponseSchema.parse(
      await (
        await fetch(`${baseUrl}/admin/offers?productId=${product.id}`, {
          headers: { Cookie: admin.sessionCookie },
        })
      ).json(),
    );
    expect(adminList.total).toBe(2);

    // 13. Audit logs persisted
    const auditLogs = await prisma.auditLog.findMany({
      where: { entityType: 'ProductOffer', entityId: { in: [createdOffer.id, v2Offer.id] } },
      select: { action: true },
    });
    const actions = new Set(auditLogs.map((a) => a.action));
    expect(actions.has('OFFER_CREATED')).toBe(true);
    expect(actions.has('OFFER_SUBMITTED')).toBe(true);
    expect(actions.has('OFFER_REJECTED')).toBe(true);
    expect(actions.has('OFFER_APPROVED')).toBe(true);
    expect(actions.has('OFFER_STOCK_UPDATED')).toBe(true);
    expect(actions.has('OFFER_SUSPENDED')).toBe(true);
    expect(actions.has('OFFER_REACTIVATED')).toBe(true);
  });

  it('handles concurrent duplicate offer creation safely via PostgreSQL partial unique index', async () => {
    const suffix = `conc-${Date.now().toString(36)}`;
    const { product } = await createCanonicalProduct(suffix, ProductStatus.ACTIVE);
    const vendor = await createSessionForUser({
      email: `conc-${suffix}@revendo.co.ke`,
      vendor: { shopSlug: `conc-shop-${suffix}`, shopName: `Conc Shop ${suffix}` },
    });

    const makeBody = (sku: string) =>
      JSON.stringify({
        productId: product.id,
        vendorSku: sku,
        priceMinor: '9500000',
        stockQuantity: 3,
        condition: ProductOfferCondition.NEW,
        warrantyType: WarrantyType.NONE,
        returnPolicyType: ReturnPolicyType.NOT_ACCEPTED,
      });

    const [resA, resB] = await Promise.all([
      fetch(`${baseUrl}/vendors/me/offers`, {
        method: 'POST',
        headers: authHeaders(vendor.sessionCookie, vendor.csrf),
        body: makeBody('CONC-SKU-1'),
      }),
      fetch(`${baseUrl}/vendors/me/offers`, {
        method: 'POST',
        headers: authHeaders(vendor.sessionCookie, vendor.csrf),
        body: makeBody('CONC-SKU-2'),
      }),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);
  });
});

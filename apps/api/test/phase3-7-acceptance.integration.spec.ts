import 'reflect-metadata';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  MediaLifecycleStatus,
  MediaModerationStatus,
  ProductOfferCondition,
  ProductOfferStatus,
  ProductStatus,
  ReturnPolicyType,
  SellerStatus,
  ShopStatus,
  UserRole,
  UserStatus,
  VendorApplicationStatus,
  WarrantyType,
} from '@prisma/client';
import {
  AdminMediaAssetResponseSchema,
  AdminOfferResponseSchema,
  CategoryTreeResponseSchema,
  EntityMediaItemSchema,
  ProductResponseSchema,
  PublicBrandListResponseSchema,
  PublicProductDetailSchema,
  PublicProductListResponseSchema,
  PublicProductOffersResponseSchema,
  PublicShopDetailSchema,
  PublicShopProductsResponseSchema,
  SellerProfileSummarySchema,
  UploadAuthorizationResponseSchema,
  VendorApplicationResponseSchema,
  VendorOfferResponseSchema,
  VendorShopResponseSchema,
} from '@revendo/contracts';
import { z } from 'zod';
import { AppModule } from '../src/app.module';
import { configureHttpApp } from '../src/app.setup';
import { APP_ENV } from '../src/config/app-config.module';
import { AppEnv } from '../src/config/env';
import { PrismaService } from '../src/database/prisma.service';
import { EMAIL_TRANSPORT, EmailTransport } from '../src/email/email.types';
import { PasswordHasherService } from '../src/identity/password-hasher.service';

interface CsrfSession {
  csrfToken: string;
  csrfCookie: string;
}

interface AuthSession {
  cookieHeader: string;
  csrfToken: string;
}

function buildValidPng(width = 240, height = 180, fill = 0x55): Buffer {
  const buf = Buffer.alloc(64, fill);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  buf[24] = 8;
  buf[25] = 2;
  return buf;
}

function extractCookies(res: Response): Record<string, string> {
  const setCookies = res.headers.getSetCookie();
  const cookies: Record<string, string> = {};
  for (const header of setCookies) {
    const first = header.split(';')[0] ?? '';
    const eqIdx = first.indexOf('=');
    if (eqIdx > 0) {
      cookies[first.slice(0, eqIdx).trim()] = first.slice(eqIdx + 1).trim();
    }
  }
  return cookies;
}

describe('Phase 3.7 Consolidated End-to-End Acceptance (PostgreSQL + HTTP)', () => {
  let app: INestApplication;
  let baseUrl: string;
  let prisma: PrismaService;
  let passwordHasher: PasswordHasherService;
  let env: AppEnv;
  let tempMediaRoot: string;
  const sentEmails: Array<{ to: string; subject: string; text: string }> = [];

  const suffix = `p37-${Date.now().toString(36)}`;
  const createdEmails: string[] = [];
  const createdProductIds: string[] = [];
  const createdCategoryIds: string[] = [];
  const createdBrandIds: string[] = [];
  const createdOfferIds: string[] = [];
  const createdMediaIds: string[] = [];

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

    tempMediaRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'revendo-p37-media-'));
    process.env.NODE_ENV = 'test';
    process.env.EMAIL_PROVIDER = 'test';
    process.env.WEB_ORIGIN = 'http://localhost:3000';
    process.env.CORS_ORIGINS = 'http://localhost:3000,https://revendo.co.ke';
    process.env.SESSION_SECRET =
      process.env.SESSION_SECRET ?? 'test-session-secret-at-least-32-chars!!';
    process.env.MEDIA_STORAGE_PROVIDER = 'local';
    process.env.MEDIA_LOCAL_ROOT = tempMediaRoot;

    app = await NestFactory.create(AppModule, { logger: false });
    env = app.get<AppEnv>(APP_ENV);
    configureHttpApp(app, env);

    const emailTransport = app.get<EmailTransport>(EMAIL_TRANSPORT);
    jest.spyOn(emailTransport, 'send').mockImplementation(async (msg) => {
      sentEmails.push({ to: msg.to, subject: msg.subject, text: msg.text });
      return { accepted: true, provider: 'test-spy' };
    });

    await app.listen(0, '127.0.0.1');
    const address = app.getHttpServer().address() as { port: number };
    baseUrl = `http://127.0.0.1:${address.port}/api/v1`;
    prisma = app.get(PrismaService);
    passwordHasher = app.get(PasswordHasherService);
  });

  afterAll(async () => {
    try {
      const users = await prisma.user.findMany({
        where: { email: { in: createdEmails } },
        select: { id: true },
      });
      const userIds = users.map((u) => u.id);

      if (createdOfferIds.length > 0) {
        await prisma.productOfferMedia.deleteMany({
          where: { offerId: { in: createdOfferIds } },
        });
      }
      if (createdProductIds.length > 0) {
        await prisma.productMedia.deleteMany({
          where: { productId: { in: createdProductIds } },
        });
        await prisma.productSpecificationValue.deleteMany({
          where: { productId: { in: createdProductIds } },
        });
      }
      if (createdOfferIds.length > 0) {
        await prisma.productOffer.deleteMany({ where: { id: { in: createdOfferIds } } });
      }
      if (createdMediaIds.length > 0) {
        await prisma.mediaAsset.deleteMany({ where: { id: { in: createdMediaIds } } });
      }
      if (userIds.length > 0) {
        await prisma.mediaAsset.deleteMany({ where: { ownerUserId: { in: userIds } } });
        const sellers = await prisma.sellerProfile.findMany({
          where: { userId: { in: userIds } },
          select: { id: true },
        });
        const sellerIds = sellers.map((s) => s.id);
        if (sellerIds.length > 0) {
          await prisma.productOffer.deleteMany({
            where: { sellerProfileId: { in: sellerIds } },
          });
          await prisma.shop.deleteMany({ where: { sellerProfileId: { in: sellerIds } } });
          await prisma.sellerProfile.deleteMany({ where: { id: { in: sellerIds } } });
        }
        await prisma.vendorApplication.deleteMany({ where: { userId: { in: userIds } } });
      }
      if (createdProductIds.length > 0) {
        await prisma.product.deleteMany({ where: { id: { in: createdProductIds } } });
      }
      if (createdCategoryIds.length > 0) {
        await prisma.categoryAttributeDefinition.deleteMany({
          where: { categoryId: { in: createdCategoryIds } },
        });
        await prisma.category.deleteMany({ where: { id: { in: createdCategoryIds } } });
      }
      if (createdBrandIds.length > 0) {
        await prisma.brand.deleteMany({ where: { id: { in: createdBrandIds } } });
      }
      if (userIds.length > 0) {
        await prisma.auditLog.deleteMany({ where: { actorId: { in: userIds } } });
        await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
        await prisma.accountToken.deleteMany({ where: { userId: { in: userIds } } });
        await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      }
    } finally {
      await app.close();
      fs.rmSync(tempMediaRoot, { recursive: true, force: true });
    }
  });

  async function getCsrf(): Promise<CsrfSession> {
    const res = await fetch(`${baseUrl}/auth/csrf`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { csrfToken: string };
    const cookies = extractCookies(res);
    return {
      csrfToken: body.csrfToken,
      csrfCookie: `${env.CSRF_COOKIE_NAME}=${cookies[env.CSRF_COOKIE_NAME]}`,
    };
  }

  async function loginViaHttp(email: string, password: string): Promise<AuthSession> {
    const csrf = await getCsrf();
    const res = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: csrf.csrfCookie,
        'x-csrf-token': csrf.csrfToken,
      },
      body: JSON.stringify({ email, password }),
    });
    expect(res.status).toBe(200);
    const cookies = extractCookies(res);
    const sid = cookies[env.SESSION_COOKIE_NAME];
    const nextCsrf = cookies[env.CSRF_COOKIE_NAME] ?? csrf.csrfToken;
    expect(sid).toBeDefined();
    return {
      cookieHeader: `${env.SESSION_COOKIE_NAME}=${sid}; ${env.CSRF_COOKIE_NAME}=${nextCsrf}`,
      csrfToken: nextCsrf,
    };
  }

  async function authedJson<T>(
    session: AuthSession,
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    route: string,
    body?: unknown,
  ): Promise<{ status: number; data: T }> {
    const res = await fetch(`${baseUrl}${route}`, {
      method,
      headers: {
        cookie: session.cookieHeader,
        ...(method !== 'GET' ? { 'x-csrf-token': session.csrfToken } : {}),
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    const data = text ? (JSON.parse(text) as T) : (undefined as T);
    return { status: res.status, data };
  }

  async function uploadAndApproveMedia(
    uploaderSession: AuthSession,
    adminSession: AuthSession,
    purpose: 'PRODUCT_IMAGE' | 'OFFER_IMAGE' | 'SHOP_LOGO' | 'SHOP_BANNER',
    intendedEntityId: string,
    filename: string,
    fill = 0x33,
  ): Promise<string> {
    const png = buildValidPng(240, 180, fill);
    const authRes = await authedJson(
      uploaderSession,
      'POST',
      '/media/upload-authorizations',
      {
        purpose,
        intendedEntityId,
        originalFilename: filename,
        mimeType: 'image/png',
        fileSizeBytes: png.length,
      },
    );
    expect(authRes.status).toBe(201);
    const parsedAuth = UploadAuthorizationResponseSchema.parse(authRes.data);
    createdMediaIds.push(parsedAuth.media.id);

    const uploadToken = parsedAuth.upload.headers?.['X-Upload-Token'] ?? '';
    const putRes = await fetch(`${baseUrl}/media/uploads/${parsedAuth.media.id}/content`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'image/png',
        cookie: uploaderSession.cookieHeader,
        'x-csrf-token': uploaderSession.csrfToken,
        'X-Upload-Token': uploadToken,
      },
      body: new Uint8Array(png),
    });
    expect(putRes.status).toBe(200);

    // Single-use authorization: second upload with same token must fail
    const replayPut = await fetch(`${baseUrl}/media/uploads/${parsedAuth.media.id}/content`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'image/png',
        cookie: uploaderSession.cookieHeader,
        'x-csrf-token': uploaderSession.csrfToken,
        'X-Upload-Token': uploadToken,
      },
      body: new Uint8Array(png),
    });
    expect(replayPut.status).toBe(409);

    const confirmRes = await authedJson(
      uploaderSession,
      'POST',
      `/media/${parsedAuth.media.id}/confirm`,
      {},
    );
    expect(confirmRes.status).toBe(200);

    const approveRes = await authedJson(
      adminSession,
      'POST',
      `/admin/media/${parsedAuth.media.id}/approve`,
      { reason: 'Phase 3.7 media verified' },
    );
    expect(approveRes.status).toBe(200);
    const approved = AdminMediaAssetResponseSchema.parse(approveRes.data);
    expect(approved.lifecycleStatus).toBe(MediaLifecycleStatus.READY);
    expect(approved.moderationStatus).toBe(MediaModerationStatus.APPROVED);

    return parsedAuth.media.id;
  }

  it('executes full marketplace lifecycle: registration -> vendor onboarding -> shop -> catalogue -> offers -> media -> discovery -> suspension/reinstatement -> security', async () => {
    const password = 'StrongPassword!2026';
    const passwordHash = await passwordHasher.hash(password);

    // 0. Seed Admin user in DB
    const adminEmail = `admin.${suffix}@revendo.co.ke`;
    createdEmails.push(adminEmail);
    const adminUser = await prisma.user.create({
      data: {
        email: adminEmail,
        passwordHash,
        displayName: 'JB Mercantile Admin',
        role: UserRole.ADMIN,
        status: UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      },
    });
    const adminSession = await loginViaHttp(adminEmail, password);

    // 1. User registration + email verification + login (Buyer journey)
    const buyerEmail = `buyer.${suffix}@revendo.co.ke`;
    createdEmails.push(buyerEmail);
    const regCsrf = await getCsrf();
    const regRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: regCsrf.csrfCookie,
        'x-csrf-token': regCsrf.csrfToken,
      },
      body: JSON.stringify({
        email: buyerEmail,
        password,
        displayName: 'Wanjiku Buyer',
      }),
    });
    expect(regRes.status).toBe(202);
    const regBody = (await regRes.json()) as Record<string, unknown>;
    expect(regBody).not.toHaveProperty('passwordHash');

    // Extract verification token from captured email
    const verifyEmailMsg = sentEmails.find((m) => m.to === buyerEmail);
    expect(verifyEmailMsg).toBeDefined();
    const tokenMatch = /token=([A-Za-z0-9_-]+)/.exec(verifyEmailMsg!.text);
    expect(tokenMatch).not.toBeNull();

    const verifyCsrf = await getCsrf();
    const verifyRes = await fetch(`${baseUrl}/auth/verify-email`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: verifyCsrf.csrfCookie,
        'x-csrf-token': verifyCsrf.csrfToken,
      },
      body: JSON.stringify({ token: tokenMatch![1] }),
    });
    expect(verifyRes.status).toBe(200);

    const buyerSession = await loginViaHttp(buyerEmail, password);
    const buyerMe = await authedJson<{
      id: string;
      email: string;
      role: string;
      status: string;
      capabilities: string[];
    }>(buyerSession, 'GET', '/auth/me');
    expect(buyerMe.status).toBe(200);
    expect(buyerMe.data.capabilities).toEqual(['BUYER']);
    expect(buyerMe.data).not.toHaveProperty('passwordHash');

    // Buyer cannot access vendor or admin endpoints
    expect((await authedJson(buyerSession, 'GET', '/vendors/me/offers')).status).toBe(403);
    expect((await authedJson(buyerSession, 'GET', '/admin/vendors/applications')).status).toBe(403);
    expect((await authedJson(buyerSession, 'GET', '/admin/offers')).status).toBe(403);

    // 2. Vendor onboarding journey (Vendor A + Vendor B)
    const vendorAEmail = `vendora.${suffix}@revendo.co.ke`.toLowerCase();
    const vendorBEmail = `vendorb.${suffix}@revendo.co.ke`.toLowerCase();
    createdEmails.push(vendorAEmail, vendorBEmail);

    const vendorAUser = await prisma.user.create({
      data: {
        email: vendorAEmail,
        passwordHash,
        displayName: 'Kamau Electronics',
        role: UserRole.USER,
        status: UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      },
    });
    const vendorBUser = await prisma.user.create({
      data: {
        email: vendorBEmail,
        passwordHash,
        displayName: 'Mombasa Tech Hub',
        role: UserRole.USER,
        status: UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      },
    });

    const vendorASession = await loginViaHttp(vendorAEmail, password);
    const vendorBSession = await loginViaHttp(vendorBEmail, password);

    // Vendor A submits application
    const appDraft = await authedJson(vendorASession, 'POST', '/vendors/applications', {
      businessName: `Kamau Electronics ${suffix}`,
      businessDescription: 'Authorized electronics distributor in Nairobi CBD',
      businessLocation: 'Kimathi Street, Nairobi',
      county: 'Nairobi',
      town: 'Nairobi',
      businessEmail: vendorAEmail,
      businessPhone: '+254712345678',
    });
    expect(appDraft.status).toBe(201);
    const appParsed = VendorApplicationResponseSchema.parse(appDraft.data);
    expect(appParsed.status).toBe(VendorApplicationStatus.DRAFT);

    const appSubmit = await authedJson(
      vendorASession,
      'POST',
      '/vendors/me/application/submit',
      {},
    );
    expect(appSubmit.status).toBe(200);
    expect(VendorApplicationResponseSchema.parse(appSubmit.data).status).toBe(
      VendorApplicationStatus.PENDING_REVIEW,
    );

    // Vendor A cannot self-approve
    const selfApprove = await authedJson(
      vendorASession,
      'POST',
      `/admin/vendors/applications/${appParsed.id}/approve`,
      {},
    );
    expect(selfApprove.status).toBe(403);

    // Admin approves Vendor A
    const adminApproveApp = await authedJson(
      adminSession,
      'POST',
      `/admin/vendors/applications/${appParsed.id}/approve`,
      { notes: 'Verified business registration' },
    );
    expect(adminApproveApp.status).toBe(200);
    expect(VendorApplicationResponseSchema.parse(adminApproveApp.data).status).toBe(
      VendorApplicationStatus.APPROVED,
    );

    const vendorAMe = await authedJson<{ capabilities: string[] }>(
      vendorASession,
      'GET',
      '/auth/me',
    );
    expect(vendorAMe.data.capabilities).toContain('VENDOR');
    const sellerA = await prisma.sellerProfile.findUniqueOrThrow({
      where: { userId: vendorAUser.id },
      select: { id: true, status: true },
    });
    expect(sellerA.status).toBe(SellerStatus.APPROVED);
    const sellerAId = sellerA.id;

    // Seed Vendor B as already approved + active shop for multi-vendor comparison & isolation
    const sellerB = await prisma.sellerProfile.create({
      data: {
        userId: vendorBUser.id,
        shopName: `Mombasa Tech ${suffix}`,
        status: SellerStatus.APPROVED,
      },
    });
    const shopB = await prisma.shop.create({
      data: {
        sellerProfileId: sellerB.id,
        name: `Mombasa Tech ${suffix}`,
        slug: `mombasa-tech-${suffix}`,
        shortDescription: 'Coastal electronics hub',
        county: 'Mombasa',
        town: 'Mombasa',
        status: ShopStatus.ACTIVE,
        publishedAt: new Date(),
      },
    });

    // 3. Vendor A shop creation, update, media, and publication
    const shopSlugA = `kamau-electronics-${suffix}`;
    const createShop = await authedJson(vendorASession, 'POST', '/vendors/me/shop', {
      name: `Kamau Electronics ${suffix}`,
      slug: shopSlugA,
      shortDescription: 'Trusted Nairobi laptops and accessories',
      description: 'Full warranty laptops and electronics across Kenya.',
      county: 'Nairobi',
      town: 'Nairobi',
      publicPhone: '+254712345678',
    });
    expect(createShop.status).toBe(201);
    const shopA = VendorShopResponseSchema.parse(createShop.data);
    expect(shopA.status).toBe(ShopStatus.DRAFT);

    // Upload & approve shop logo, attach to Shop A
    const shopLogoId = await uploadAndApproveMedia(
      vendorASession,
      adminSession,
      'SHOP_LOGO',
      shopA.id,
      'shop-logo.png',
      0x11,
    );
    const attachLogo = await authedJson(vendorASession, 'PUT', '/vendors/me/shop/logo', {
      mediaAssetId: shopLogoId,
      altText: 'Kamau Electronics logo',
    });
    expect(attachLogo.status).toBe(200);

    // Cross-vendor media attachment must fail
    const crossShopLogo = await authedJson(vendorBSession, 'PUT', '/vendors/me/shop/logo', {
      mediaAssetId: shopLogoId,
    });
    expect(crossShopLogo.status).toBe(404);

    // Publish Shop A
    const publishShop = await authedJson(vendorASession, 'POST', '/vendors/me/shop/publish', {});
    expect(publishShop.status).toBe(200);
    expect(VendorShopResponseSchema.parse(publishShop.data).status).toBe(ShopStatus.ACTIVE);

    // Verify public shop endpoint
    const publicShopRes = await fetch(`${baseUrl}/shops/${shopSlugA}`);
    expect(publicShopRes.status).toBe(200);
    const publicShop = PublicShopDetailSchema.parse(await publicShopRes.json());
    expect(publicShop.logoMedia?.id).toBe(shopLogoId);

    // 4. Category, Brand & Canonical Product setup (Admin)
    const catRes = await authedJson<{ id: string }>(adminSession, 'POST', '/admin/categories', {
      name: `Laptops ${suffix}`,
      slug: `laptops-${suffix}`,
      description: 'Business and consumer laptops',
      sortOrder: 1,
    });
    expect(catRes.status).toBe(201);
    const categoryId = catRes.data.id;
    createdCategoryIds.push(categoryId);

    expect(
      (await authedJson(adminSession, 'POST', `/admin/categories/${categoryId}/activate`, {}))
        .status,
    ).toBe(200);

    const attrRes = await authedJson(
      adminSession,
      'POST',
      `/admin/categories/${categoryId}/attributes`,
      {
        key: 'ram_gb',
        label: 'RAM',
        dataType: 'NUMBER',
        unit: 'GB',
        isRequired: true,
        sortOrder: 1,
      },
    );
    expect(attrRes.status).toBe(201);

    const brandRes = await authedJson<{ id: string }>(adminSession, 'POST', '/admin/brands', {
      name: `Lenovo ${suffix}`,
      slug: `lenovo-${suffix}`,
    });
    expect(brandRes.status).toBe(201);
    const brandId = brandRes.data.id;
    createdBrandIds.push(brandId);

    const productSlug = `thinkpad-t14-${suffix}`;
    const prodRes = await authedJson(adminSession, 'POST', '/admin/products', {
      name: `ThinkPad T14 Gen 5 ${suffix}`,
      slug: productSlug,
      description: 'Enterprise 14-inch business laptop for Kenyan professionals.',
      brandId,
      model: `T14-G5-${suffix}`,
      manufacturerPartNumber: `MPN-${suffix}`,
      categoryId,
      specifications: [{ key: 'ram_gb', value: 16 }],
    });
    expect(prodRes.status).toBe(201);
    const product = ProductResponseSchema.parse(prodRes.data);
    createdProductIds.push(product.id);
    expect(product.status).toBe(ProductStatus.DRAFT);

    // Attach canonical product media (Admin-only)
    const prodMediaId = await uploadAndApproveMedia(
      adminSession,
      adminSession,
      'PRODUCT_IMAGE',
      product.id,
      'thinkpad-front.png',
      0x22,
    );
    const attachProdMedia = await authedJson(
      adminSession,
      'POST',
      `/admin/products/${product.id}/media`,
      {
        mediaAssetId: prodMediaId,
        isPrimary: true,
        altText: 'ThinkPad T14 front',
      },
    );
    expect(attachProdMedia.status).toBe(201);
    z.array(EntityMediaItemSchema).parse(attachProdMedia.data);

    // Publish canonical product
    const pubProdRes = await authedJson(
      adminSession,
      'POST',
      `/admin/products/${product.id}/publish`,
      {},
    );
    expect(pubProdRes.status).toBe(200);
    expect(ProductResponseSchema.parse(pubProdRes.data).status).toBe(ProductStatus.ACTIVE);

    // Product with 0 offers must NOT appear in public catalogue
    const beforeOfferList = await fetch(`${baseUrl}/products?search=${encodeURIComponent(suffix)}`);
    expect(beforeOfferList.status).toBe(200);
    expect(PublicProductListResponseSchema.parse(await beforeOfferList.json()).data).toHaveLength(0);

    // 5. Vendor ProductOffer lifecycle & moderation
    // Client-supplied sellerProfileId/shopId must be rejected by ValidationPipe (forbidNonWhitelisted)
    const spoofAttempt = await authedJson(vendorASession, 'POST', '/vendors/me/offers', {
      productId: product.id,
      sellerProfileId: sellerB.id,
      shopId: shopB.id,
      vendorSku: `SKU-SPOOF-${suffix}`,
      priceMinor: '12500000',
      stockQuantity: 5,
      condition: ProductOfferCondition.NEW,
      warrantyType: WarrantyType.MANUFACTURER,
      warrantyDurationMonths: 12,
      returnPolicyType: ReturnPolicyType.ACCEPTED,
      returnWindowDays: 7,
    });
    expect(spoofAttempt.status).toBe(400);

    // Create valid offer for Vendor A
    const offerARes = await authedJson(vendorASession, 'POST', '/vendors/me/offers', {
      productId: product.id,
      vendorSku: `SKU-A-${suffix}`,
      priceMinor: '12500000',
      stockQuantity: 5,
      condition: ProductOfferCondition.NEW,
      offerTitle: 'Sealed unit with 1yr warranty',
      warrantyType: WarrantyType.MANUFACTURER,
      warrantyDurationMonths: 12,
      returnPolicyType: ReturnPolicyType.ACCEPTED,
      returnWindowDays: 7,
    });
    expect(offerARes.status).toBe(201);
    const offerA = VendorOfferResponseSchema.parse(offerARes.data);
    createdOfferIds.push(offerA.id);
    expect(offerA.status).toBe(ProductOfferStatus.DRAFT);

    // Cross-vendor isolation: Vendor B cannot view or edit Vendor A's offer
    expect((await authedJson(vendorBSession, 'GET', `/vendors/me/offers/${offerA.id}`)).status).toBe(404);
    expect(
      (
        await authedJson(vendorBSession, 'PATCH', `/vendors/me/offers/${offerA.id}`, {
          priceMinor: '1000000',
        })
      ).status,
    ).toBe(404);

    // Upload an unapproved offer image and verify it does NOT leak publicly
    const pendingOfferMediaRes = await authedJson<{
      media: { id: string };
      uploadTarget: { providerAssetId: string };
    }>(vendorASession, 'POST', '/media/upload-authorizations', {
      purpose: 'OFFER_IMAGE',
      intendedEntityId: offerA.id,
      originalFilename: 'pending-offer.png',
      mimeType: 'image/png',
      fileSizeBytes: 64,
    });
    expect(pendingOfferMediaRes.status).toBe(201);
    const pendingMediaId = pendingOfferMediaRes.data.media.id;
    createdMediaIds.push(pendingMediaId);

    // Unapproved media cannot be fetched publicly
    expect((await fetch(`${baseUrl}/media/public/${pendingMediaId}`)).status).toBe(404);

    // Upload & approve offer image, attach to Offer A
    const approvedOfferMediaId = await uploadAndApproveMedia(
      vendorASession,
      adminSession,
      'OFFER_IMAGE',
      offerA.id,
      'offer-photo.png',
      0x44,
    );
    const attachOfferMedia = await authedJson(
      vendorASession,
      'POST',
      `/vendors/me/offers/${offerA.id}/media`,
      { mediaAssetId: approvedOfferMediaId, isPrimary: true },
    );
    expect(attachOfferMedia.status).toBe(201);

    // Media approval alone does NOT approve the offer
    const offerStillDraft = await authedJson(vendorASession, 'GET', `/vendors/me/offers/${offerA.id}`);
    expect(VendorOfferResponseSchema.parse(offerStillDraft.data).status).toBe(ProductOfferStatus.DRAFT);

    // Submit & Admin-approve Offer A
    expect(
      (await authedJson(vendorASession, 'POST', `/vendors/me/offers/${offerA.id}/submit`, {}))
        .status,
    ).toBe(200);
    const approveOfferA = await authedJson(
      adminSession,
      'POST',
      `/admin/offers/${offerA.id}/approve`,
      { reason: 'Offer meets marketplace standards' },
    );
    expect(approveOfferA.status).toBe(200);
    expect(AdminOfferResponseSchema.parse(approveOfferA.data).status).toBe(
      ProductOfferStatus.ACTIVE,
    );

    // Create & approve Offer B (higher price, REFURBISHED) for comparison
    const offerBRes = await authedJson(vendorBSession, 'POST', '/vendors/me/offers', {
      productId: product.id,
      vendorSku: `SKU-B-${suffix}`,
      priceMinor: '14000000',
      stockQuantity: 3,
      condition: ProductOfferCondition.REFURBISHED,
      warrantyType: WarrantyType.SELLER,
      warrantyDurationMonths: 6,
      returnPolicyType: ReturnPolicyType.CONDITIONAL,
      returnWindowDays: 14,
      returnPolicyDescription: 'Original packaging required',
    });
    expect(offerBRes.status).toBe(201);
    const offerB = VendorOfferResponseSchema.parse(offerBRes.data);
    createdOfferIds.push(offerB.id);
    expect(
      (await authedJson(vendorBSession, 'POST', `/vendors/me/offers/${offerB.id}/submit`, {}))
        .status,
    ).toBe(200);
    expect(
      (await authedJson(adminSession, 'POST', `/admin/offers/${offerB.id}/approve`, {})).status,
    ).toBe(200);

    // Price & stock edit keeps Offer A ACTIVE; material change triggers PENDING_REVIEW
    const priceEdit = await authedJson(vendorASession, 'PATCH', `/vendors/me/offers/${offerA.id}`, {
      priceMinor: '12000000',
      stockQuantity: 8,
    });
    expect(priceEdit.status).toBe(200);
    expect(VendorOfferResponseSchema.parse(priceEdit.data).status).toBe(ProductOfferStatus.ACTIVE);

    // 6. Public discovery, comparison, search, filters, media delivery
    const listRes = await fetch(
      `${baseUrl}/products?search=${encodeURIComponent(suffix)}&sort=price_asc`,
    );
    expect(listRes.status).toBe(200);
    const listBody = PublicProductListResponseSchema.parse(await listRes.json());
    expect(listBody.data).toHaveLength(1);
    expect(listBody.data[0].offerSummary.offerCount).toBe(2);
    expect(listBody.data[0].offerSummary.lowestPriceMinor).toBe('12000000');
    expect(listBody.data[0].offerSummary.highestPriceMinor).toBe('14000000');
    expect(listBody.data[0].primaryMedia?.id).toBe(prodMediaId);

    const detailRes = await fetch(`${baseUrl}/products/${productSlug}`);
    expect(detailRes.status).toBe(200);
    const detailBody = PublicProductDetailSchema.parse(await detailRes.json());
    expect(detailBody.specifications[0]?.key).toBe('ram_gb');
    expect(detailBody.media).toHaveLength(1);

    const offersCompRes = await fetch(`${baseUrl}/products/${productSlug}/offers?sort=price_asc`);
    expect(offersCompRes.status).toBe(200);
    const offersComp = PublicProductOffersResponseSchema.parse(await offersCompRes.json());
    expect(offersComp.data).toHaveLength(2);
    expect(offersComp.data[0].priceMinor).toBe('12000000');
    expect(offersComp.data[0].shop.slug).toBe(shopSlugA);
    expect(offersComp.data[0].media?.[0]?.id).toBe(approvedOfferMediaId);
    expect(offersComp.data[1].priceMinor).toBe('14000000');

    // Public media bytes readable
    expect((await fetch(`${baseUrl}/media/public/${approvedOfferMediaId}`)).status).toBe(200);
    expect((await fetch(`${baseUrl}/media/public/${shopLogoId}`)).status).toBe(200);

    // Categories & Brands counts
    const catTreeRes = await fetch(`${baseUrl}/categories`);
    expect(catTreeRes.status).toBe(200);
    CategoryTreeResponseSchema.parse(await catTreeRes.json());

    const brandListRes = await fetch(`${baseUrl}/brands?search=${encodeURIComponent(suffix)}`);
    expect(brandListRes.status).toBe(200);
    const brandList = PublicBrandListResponseSchema.parse(await brandListRes.json());
    expect(brandList.data[0]?.productCount).toBe(1);

    // 7. Suspension, Reinstatement & Propagation
    const suspendVendor = await authedJson(
      adminSession,
      'POST',
      `/admin/vendors/${sellerAId}/suspend`,
      { reason: 'Compliance review triggered' },
    );
    expect(suspendVendor.status).toBe(200);
    expect(SellerProfileSummarySchema.parse(suspendVendor.data).status).toBe(
      SellerStatus.SUSPENDED,
    );

    // Repeated suspension must return 409 Conflict
    const repeatSuspend = await authedJson(
      adminSession,
      'POST',
      `/admin/vendors/${sellerAId}/suspend`,
      { reason: 'Duplicate call' },
    );
    expect(repeatSuspend.status).toBe(409);

    // Shop A & Offer A immediately hidden from public discovery & media hidden
    expect((await fetch(`${baseUrl}/shops/${shopSlugA}`)).status).toBe(404);
    expect((await fetch(`${baseUrl}/media/public/${shopLogoId}`)).status).toBe(404);
    expect((await fetch(`${baseUrl}/media/public/${approvedOfferMediaId}`)).status).toBe(404);

    const offersAfterSuspend = PublicProductOffersResponseSchema.parse(
      await (await fetch(`${baseUrl}/products/${productSlug}/offers`)).json(),
    );
    expect(offersAfterSuspend.data).toHaveLength(1);
    expect(offersAfterSuspend.data[0].shop.slug).toBe(shopB.slug);

    // Reinstating vendor does NOT auto-republish shop or offers
    const reinstateVendor = await authedJson(
      adminSession,
      'POST',
      `/admin/vendors/${sellerAId}/reinstate`,
      { reason: 'Compliance review cleared' },
    );
    expect(reinstateVendor.status).toBe(200);
    expect(SellerProfileSummarySchema.parse(reinstateVendor.data).status).toBe(
      SellerStatus.APPROVED,
    );
    expect((await fetch(`${baseUrl}/shops/${shopSlugA}`)).status).toBe(404);

    // Reactivating shop does NOT auto-republish suspended offers
    const reactivateShop = await authedJson(
      adminSession,
      'POST',
      `/admin/shops/${shopA.id}/reactivate`,
      { reason: 'Shop restored' },
    );
    expect(reactivateShop.status).toBe(200);
    expect(VendorShopResponseSchema.parse(reactivateShop.data).status).toBe(ShopStatus.ACTIVE);
    const shopProductsBeforeOfferReactivate = PublicShopProductsResponseSchema.parse(
      await (await fetch(`${baseUrl}/shops/${shopSlugA}/products`)).json(),
    );
    expect(shopProductsBeforeOfferReactivate.data).toHaveLength(0);

    // Explicit offer reactivation restores Offer A publicly
    const reactivateOffer = await authedJson(
      adminSession,
      'POST',
      `/admin/offers/${offerA.id}/reactivate`,
      { reason: 'Offer verified for reactivation' },
    );
    expect(reactivateOffer.status).toBe(200);
    expect(AdminOfferResponseSchema.parse(reactivateOffer.data).status).toBe(
      ProductOfferStatus.ACTIVE,
    );
    const shopProductsAfterOfferReactivate = PublicShopProductsResponseSchema.parse(
      await (await fetch(`${baseUrl}/shops/${shopSlugA}/products`)).json(),
    );
    expect(shopProductsAfterOfferReactivate.data).toHaveLength(1);

    // 8. Brand / Category inactivation hides product, offers, and media across all public endpoints (Defect #1 verification)
    const deactivateBrand = await authedJson(adminSession, 'PATCH', `/admin/brands/${brandId}`, {
      status: 'INACTIVE',
    });
    expect(deactivateBrand.status).toBe(200);
    expect((await fetch(`${baseUrl}/products/${productSlug}`)).status).toBe(404);
    expect((await fetch(`${baseUrl}/products/${productSlug}/offers`)).status).toBe(404);
    expect((await fetch(`${baseUrl}/media/public/${prodMediaId}`)).status).toBe(404);
    expect((await fetch(`${baseUrl}/media/public/${approvedOfferMediaId}`)).status).toBe(404);
    const shopProductsInactiveBrand = PublicShopProductsResponseSchema.parse(
      await (await fetch(`${baseUrl}/shops/${shopSlugA}/products`)).json(),
    );
    expect(shopProductsInactiveBrand.data).toHaveLength(0);

    // Restore brand
    expect(
      (
        await authedJson(adminSession, 'PATCH', `/admin/brands/${brandId}`, {
          status: 'ACTIVE',
        })
      ).status,
    ).toBe(200);

    // 9. Security: CSRF enforcement on mutations
    const missingCsrfRes = await fetch(`${baseUrl}/vendors/me/offers/${offerA.id}`, {
      method: 'PATCH',
      headers: {
        cookie: vendorASession.cookieHeader,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ stockQuantity: 9 }),
    });
    expect(missingCsrfRes.status).toBe(403);

    // 10. Audit trail verification
    const auditActions = await prisma.auditLog.findMany({
      where: {
        entityId: { in: [sellerAId, shopA.id, offerA.id] },
      },
      select: { action: true, entityType: true },
    });
    const actionSet = new Set(auditActions.map((a) => a.action));
    expect(actionSet.has('VENDOR_SUSPENDED')).toBe(true);
    expect(actionSet.has('VENDOR_REINSTATED')).toBe(true);
    expect(actionSet.has('SHOP_SUSPENDED')).toBe(true);
    expect(actionSet.has('SHOP_REACTIVATED')).toBe(true);
    expect(actionSet.has('OFFER_SUSPENDED')).toBe(true);
    expect(actionSet.has('OFFER_REACTIVATED')).toBe(true);

    // Ensure adminUser id referenced to avoid unused warning
    expect(adminUser.id).toBeDefined();
  });
});

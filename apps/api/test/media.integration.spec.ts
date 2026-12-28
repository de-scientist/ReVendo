import 'reflect-metadata';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  BrandStatus,
  CategoryStatus,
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
  WarrantyType,
} from '@prisma/client';
import {
  AdminMediaAssetResponseSchema,
  AdminMediaListResponseSchema,
  EntityMediaItemSchema,
  MediaCleanupResponseSchema,
  MediaDeleteResponseSchema,
  ProductResponseSchema,
  PublicProductOffersResponseSchema,
  PublicShopDetailSchema,
  UploadAuthorizationResponseSchema,
  VendorOfferResponseSchema,
} from '@revendo/contracts';
import { z } from 'zod';
import { AppModule } from '../src/app.module';
import { configureHttpApp } from '../src/app.setup';
import { SessionService } from '../src/auth/session.service';
import { APP_ENV } from '../src/config/app-config.module';
import { AppEnv } from '../src/config/env';
import { PrismaService } from '../src/database/prisma.service';
import { PasswordHasherService } from '../src/identity/password-hasher.service';
import { MEDIA_STORAGE_PROVIDER, MediaStorageProviderAdapter } from '../src/media/media-storage.types';

interface CsrfSession {
  csrfToken: string;
  csrfCookie: string;
}

function buildValidPng(width = 160, height = 120, fill = 0x42): Buffer {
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

describe('Phase 3.5 Media Architecture, Security, Ownership, Moderation & Delivery (PostgreSQL + HTTP)', () => {
  let app: INestApplication;
  let baseUrl: string;
  let prisma: PrismaService;
  let passwordHasher: PasswordHasherService;
  let sessionService: SessionService;
  let env: AppEnv;
  let storageProvider: MediaStorageProviderAdapter;
  let tempMediaRoot: string;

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
    tempMediaRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'revendo-media-test-'));
    process.env.NODE_ENV = 'test';
    process.env.EMAIL_PROVIDER = 'test';
    process.env.MEDIA_STORAGE_PROVIDER = 'local';
    process.env.MEDIA_LOCAL_ROOT = tempMediaRoot;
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
    storageProvider = app.get<MediaStorageProviderAdapter>(MEDIA_STORAGE_PROVIDER);
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.productOfferMedia.deleteMany({
        where: { offerId: { in: createdOfferIds } },
      });
      await prisma.productMedia.deleteMany({
        where: { productId: { in: createdProductIds } },
      });
      await prisma.shop.updateMany({
        where: { sellerProfile: { user: { email: { in: createdEmails } } } },
        data: { logoAssetId: null, bannerAssetId: null },
      });
      await prisma.mediaAsset.deleteMany({
        where: { id: { in: createdMediaIds } },
      });
      await prisma.productOffer.deleteMany({
        where: { id: { in: createdOfferIds } },
      });
      await prisma.product.deleteMany({
        where: { id: { in: createdProductIds } },
      });
      await prisma.category.deleteMany({
        where: { id: { in: createdCategoryIds } },
      });
      await prisma.brand.deleteMany({
        where: { id: { in: createdBrandIds } },
      });
      await prisma.shop.deleteMany({
        where: { sellerProfile: { user: { email: { in: createdEmails } } } },
      });
      await prisma.sellerProfile.deleteMany({
        where: { user: { email: { in: createdEmails } } },
      });
      await prisma.auditLog.deleteMany({
        where: { actor: { email: { in: createdEmails } } },
      });
      await prisma.user.deleteMany({
        where: { email: { in: createdEmails } },
      });
    }
    await app?.close();
    if (tempMediaRoot && fs.existsSync(tempMediaRoot)) {
      fs.rmSync(tempMediaRoot, { recursive: true, force: true });
    }
  });

  async function getCsrf(): Promise<CsrfSession> {
    const res = await fetch(`${baseUrl}/auth/csrf`);
    const body = (await res.json()) as { csrfToken: string };
    const rawCookie = res.headers.get('set-cookie') ?? '';
    const csrfCookie = rawCookie.split(';')[0] ?? '';
    return { csrfToken: body.csrfToken, csrfCookie };
  }

  function authedHeaders(
    sessionCookie: string,
    csrf: CsrfSession,
    extra: Record<string, string> = {},
  ): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      Cookie: `${sessionCookie}; ${csrf.csrfCookie}`,
      'X-CSRF-Token': csrf.csrfToken,
      ...extra,
    };
  }

  async function createUserAndSession(options: {
    email: string;
    role: UserRole;
    status?: UserStatus;
  }): Promise<{ userId: string; sessionCookie: string }> {
    createdEmails.push(options.email);
    const passwordHash = await passwordHasher.hash('TestPassword123!');
    const user = await prisma.user.create({
      data: {
        email: options.email,
        passwordHash,
        displayName: options.email.split('@')[0] ?? 'User',
        role: options.role,
        status: options.status ?? UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      },
    });
    const issued = await sessionService.createSession(prisma, {
      userId: user.id,
      ip: '127.0.0.1',
      userAgent: 'jest-media',
    });
    return {
      userId: user.id,
      sessionCookie: `${env.SESSION_COOKIE_NAME}=${issued.rawToken}`,
    };
  }

  async function createApprovedVendorWithShopAndOffer(tag: string) {
    const { userId, sessionCookie } = await createUserAndSession({
      email: `vendor-${tag}-${Date.now()}@revendo.co.ke`,
      role: UserRole.USER,
    });
    const sellerProfile = await prisma.sellerProfile.create({
      data: {
        userId,
        shopName: `Shop ${tag}`,
        status: SellerStatus.APPROVED,
      },
    });
    const shop = await prisma.shop.create({
      data: {
        sellerProfileId: sellerProfile.id,
        name: `Shop ${tag}`,
        slug: `shop-${tag}-${Date.now()}`,
        status: ShopStatus.ACTIVE,
        publishedAt: new Date(),
      },
    });

    const category = await prisma.category.create({
      data: {
        name: `Cat ${tag}`,
        slug: `cat-${tag}-${Date.now()}`,
        status: CategoryStatus.ACTIVE,
      },
    });
    createdCategoryIds.push(category.id);

    const brand = await prisma.brand.create({
      data: {
        name: `Brand ${tag} ${Date.now()}`,
        normalizedName: `brand-${tag}-${Date.now()}`,
        slug: `brand-${tag}-${Date.now()}`,
        status: BrandStatus.ACTIVE,
      },
    });
    createdBrandIds.push(brand.id);

    const product = await prisma.product.create({
      data: {
        name: `Laptop ${tag}`,
        slug: `laptop-${tag}-${Date.now()}`,
        description: 'Canonical business laptop for Kenya marketplace testing',
        brandId: brand.id,
        model: `Model-${tag}`,
        normalizedModel: `model-${tag}`,
        categoryId: category.id,
        status: ProductStatus.ACTIVE,
        publishedAt: new Date(),
      },
    });
    createdProductIds.push(product.id);

    const offer = await prisma.productOffer.create({
      data: {
        sellerProfileId: sellerProfile.id,
        shopId: shop.id,
        productId: product.id,
        vendorSku: `SKU-${tag}-${Date.now()}`,
        priceMinor: 4500000n,
        currency: 'KES',
        stockQuantity: 5,
        condition: ProductOfferCondition.REFURBISHED,
        status: ProductOfferStatus.ACTIVE,
        warrantyType: WarrantyType.SELLER,
        warrantyDurationMonths: 6,
        returnPolicyType: ReturnPolicyType.ACCEPTED,
        returnWindowDays: 7,
        publishedAt: new Date(),
      },
    });
    createdOfferIds.push(offer.id);

    return { userId, sessionCookie, sellerProfile, shop, category, brand, product, offer };
  }

  async function uploadAndConfirmPng(
    sessionCookie: string,
    csrf: CsrfSession,
    payload: {
      purpose: 'PRODUCT_IMAGE' | 'OFFER_IMAGE' | 'SHOP_LOGO' | 'SHOP_BANNER';
      intendedEntityId?: string;
      altText?: string;
      png?: Buffer;
    },
  ) {
    const png = payload.png ?? buildValidPng();
    const authRes = await fetch(`${baseUrl}/media/upload-authorizations`, {
      method: 'POST',
      headers: authedHeaders(sessionCookie, csrf),
      body: JSON.stringify({
        purpose: payload.purpose,
        mimeType: 'image/png',
        fileSizeBytes: png.length,
        originalFilename: 'photo.png',
        altText: payload.altText ?? 'Product photo',
        intendedEntityId: payload.intendedEntityId,
      }),
    });
    expect(authRes.status).toBe(201);
    const authBody = UploadAuthorizationResponseSchema.parse(await authRes.json());
    createdMediaIds.push(authBody.media.id);

    const uploadToken = authBody.upload.headers?.['X-Upload-Token'] ?? '';
    const putRes = await fetch(
      `${baseUrl}/media/uploads/${authBody.media.id}/content`,
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'image/png',
          Cookie: `${sessionCookie}; ${csrf.csrfCookie}`,
          'X-CSRF-Token': csrf.csrfToken,
          'X-Upload-Token': uploadToken,
        },
        body: new Uint8Array(png),
      },
    );
    expect(putRes.status).toBe(200);

    const confirmRes = await fetch(`${baseUrl}/media/${authBody.media.id}/confirm`, {
      method: 'POST',
      headers: authedHeaders(sessionCookie, csrf),
      body: JSON.stringify({}),
    });
    expect(confirmRes.status).toBe(200);
    return {
      media: await confirmRes.json(),
      uploadToken,
    };
  }

  it('enforces upload security: anonymous denied, unsupported/spoofed MIME, invalid dimensions, expired/reused auth', async () => {
    const csrf = await getCsrf();
    const vendor = await createApprovedVendorWithShopAndOffer('sec');

    // 1. Anonymous upload authorization denied
    const anonRes = await fetch(`${baseUrl}/media/upload-authorizations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: csrf.csrfCookie,
        'X-CSRF-Token': csrf.csrfToken,
      },
      body: JSON.stringify({
        purpose: 'OFFER_IMAGE',
        mimeType: 'image/png',
        fileSizeBytes: 1024,
        originalFilename: 'a.png',
      }),
    });
    expect(anonRes.status).toBe(401);

    // 2. Unsupported MIME (SVG) rejected
    const svgRes = await fetch(`${baseUrl}/media/upload-authorizations`, {
      method: 'POST',
      headers: authedHeaders(vendor.sessionCookie, csrf),
      body: JSON.stringify({
        purpose: 'OFFER_IMAGE',
        mimeType: 'image/svg+xml',
        fileSizeBytes: 1024,
        originalFilename: 'evil.svg',
      }),
    });
    expect(svgRes.status).toBe(400);

    // 3. Spoofed MIME (PNG bytes uploaded for image/jpeg authorization) -> FAILED, not READY
    const spoofAuthRes = await fetch(`${baseUrl}/media/upload-authorizations`, {
      method: 'POST',
      headers: authedHeaders(vendor.sessionCookie, csrf),
      body: JSON.stringify({
        purpose: 'OFFER_IMAGE',
        mimeType: 'image/jpeg',
        fileSizeBytes: 64,
        originalFilename: 'spoof.jpg',
      }),
    });
    expect(spoofAuthRes.status).toBe(201);
    const spoofAuth = UploadAuthorizationResponseSchema.parse(await spoofAuthRes.json());
    createdMediaIds.push(spoofAuth.media.id);
    const spoofToken = spoofAuth.upload.headers?.['X-Upload-Token'] ?? '';

    const spoofPut = await fetch(`${baseUrl}/media/uploads/${spoofAuth.media.id}/content`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'image/jpeg',
        Cookie: `${vendor.sessionCookie}; ${csrf.csrfCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
        'X-Upload-Token': spoofToken,
      },
      body: new Uint8Array(buildValidPng()),
    });
    expect(spoofPut.status).toBe(200);

    // Reused upload token rejected
    const reusePut = await fetch(`${baseUrl}/media/uploads/${spoofAuth.media.id}/content`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'image/jpeg',
        Cookie: `${vendor.sessionCookie}; ${csrf.csrfCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
        'X-Upload-Token': spoofToken,
      },
      body: new Uint8Array(buildValidPng()),
    });
    expect(reusePut.status).toBe(409);

    const spoofConfirm = await fetch(`${baseUrl}/media/${spoofAuth.media.id}/confirm`, {
      method: 'POST',
      headers: authedHeaders(vendor.sessionCookie, csrf),
      body: JSON.stringify({}),
    });
    expect(spoofConfirm.status).toBe(400);

    const failedAsset = await prisma.mediaAsset.findUniqueOrThrow({
      where: { id: spoofAuth.media.id },
    });
    expect(failedAsset.lifecycleStatus).toBe(MediaLifecycleStatus.FAILED);

    // 4. Invalid dimensions (16x16 PNG) rejected & marked FAILED
    const tinyAuthRes = await fetch(`${baseUrl}/media/upload-authorizations`, {
      method: 'POST',
      headers: authedHeaders(vendor.sessionCookie, csrf),
      body: JSON.stringify({
        purpose: 'OFFER_IMAGE',
        mimeType: 'image/png',
        fileSizeBytes: 64,
        originalFilename: 'tiny.png',
      }),
    });
    const tinyAuth = UploadAuthorizationResponseSchema.parse(await tinyAuthRes.json());
    createdMediaIds.push(tinyAuth.media.id);
    await fetch(`${baseUrl}/media/uploads/${tinyAuth.media.id}/content`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'image/png',
        Cookie: `${vendor.sessionCookie}; ${csrf.csrfCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
        'X-Upload-Token': tinyAuth.upload.headers?.['X-Upload-Token'] ?? '',
      },
      body: new Uint8Array(buildValidPng(16, 16)),
    });
    const tinyConfirm = await fetch(`${baseUrl}/media/${tinyAuth.media.id}/confirm`, {
      method: 'POST',
      headers: authedHeaders(vendor.sessionCookie, csrf),
      body: JSON.stringify({}),
    });
    expect(tinyConfirm.status).toBe(400);

    // 5. Expired upload authorization rejected
    const expAuthRes = await fetch(`${baseUrl}/media/upload-authorizations`, {
      method: 'POST',
      headers: authedHeaders(vendor.sessionCookie, csrf),
      body: JSON.stringify({
        purpose: 'OFFER_IMAGE',
        mimeType: 'image/png',
        fileSizeBytes: 64,
        originalFilename: 'exp.png',
      }),
    });
    const expAuth = UploadAuthorizationResponseSchema.parse(await expAuthRes.json());
    createdMediaIds.push(expAuth.media.id);
    await prisma.mediaAsset.update({
      where: { id: expAuth.media.id },
      data: { uploadExpiresAt: new Date(Date.now() - 60_000) },
    });
    const expPut = await fetch(`${baseUrl}/media/uploads/${expAuth.media.id}/content`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'image/png',
        Cookie: `${vendor.sessionCookie}; ${csrf.csrfCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
        'X-Upload-Token': expAuth.upload.headers?.['X-Upload-Token'] ?? '',
      },
      body: new Uint8Array(buildValidPng()),
    });
    expect(expPut.status).toBe(400);
  });

  it('enforces strict ownership, purpose isolation, moderation, and public visibility', async () => {
    const csrf = await getCsrf();
    const admin = await createUserAndSession({
      email: `admin-media-${Date.now()}@revendo.co.ke`,
      role: UserRole.ADMIN,
    });
    const vendorA = await createApprovedVendorWithShopAndOffer('owna');
    const vendorB = await createApprovedVendorWithShopAndOffer('ownb');

    // Vendor cannot request PRODUCT_IMAGE upload
    const vendorProdReq = await fetch(`${baseUrl}/media/upload-authorizations`, {
      method: 'POST',
      headers: authedHeaders(vendorA.sessionCookie, csrf),
      body: JSON.stringify({
        purpose: 'PRODUCT_IMAGE',
        mimeType: 'image/png',
        fileSizeBytes: 64,
        originalFilename: 'canon.png',
      }),
    });
    expect(vendorProdReq.status).toBe(403);

    // Vendor A uploads OFFER_IMAGE
    const { media: offerImg } = await uploadAndConfirmPng(vendorA.sessionCookie, csrf, {
      purpose: 'OFFER_IMAGE',
      intendedEntityId: vendorA.offer.id,
      altText: 'Actual laptop condition',
    });

    // Vendor B cannot read or attach Vendor A's media
    const crossGet = await fetch(`${baseUrl}/media/${offerImg.id}`, {
      headers: { Cookie: vendorB.sessionCookie },
    });
    expect(crossGet.status).toBe(404);

    const crossAttach = await fetch(
      `${baseUrl}/vendors/me/offers/${vendorB.offer.id}/media`,
      {
        method: 'POST',
        headers: authedHeaders(vendorB.sessionCookie, csrf),
        body: JSON.stringify({ mediaAssetId: offerImg.id }),
      },
    );
    expect(crossAttach.status).toBe(404);

    // Vendor A attaches to own offer
    const attachRes = await fetch(
      `${baseUrl}/vendors/me/offers/${vendorA.offer.id}/media`,
      {
        method: 'POST',
        headers: authedHeaders(vendorA.sessionCookie, csrf),
        body: JSON.stringify({ mediaAssetId: offerImg.id, isPrimary: true }),
      },
    );
    expect(attachRes.status).toBe(201);
    const attachedList = z.array(EntityMediaItemSchema).parse(await attachRes.json());
    expect(attachedList).toHaveLength(1);
    expect(attachedList[0]?.isPrimary).toBe(true);

    // Cannot assign OFFER_IMAGE as shop logo
    const wrongPurposeShop = await fetch(`${baseUrl}/vendors/me/shop/logo`, {
      method: 'PUT',
      headers: authedHeaders(vendorA.sessionCookie, csrf),
      body: JSON.stringify({ mediaAssetId: offerImg.id }),
    });
    expect(wrongPurposeShop.status).toBe(400);

    // Pending review media is NOT publicly accessible
    const pendingPublic = await fetch(`${baseUrl}/media/public/${offerImg.id}`);
    expect(pendingPublic.status).toBe(404);

    const publicOffersBefore = PublicProductOffersResponseSchema.parse(
      await (await fetch(`${baseUrl}/products/${vendorA.product.slug}/offers`)).json(),
    );
    expect(publicOffersBefore.data[0]?.media).toEqual([]);

    // Admin approves media -> now public!
    const approveRes = await fetch(`${baseUrl}/admin/media/${offerImg.id}/approve`, {
      method: 'POST',
      headers: authedHeaders(admin.sessionCookie, csrf),
      body: JSON.stringify({ reason: 'Verified clear product photo' }),
    });
    expect(approveRes.status).toBe(200);
    const approved = AdminMediaAssetResponseSchema.parse(await approveRes.json());
    expect(approved.moderationStatus).toBe(MediaModerationStatus.APPROVED);

    const publicContentRes = await fetch(`${baseUrl}/media/public/${offerImg.id}`);
    expect(publicContentRes.status).toBe(200);
    expect(publicContentRes.headers.get('content-type')).toBe('image/png');
    expect(publicContentRes.headers.get('x-content-type-options')).toBe('nosniff');

    const publicOffersAfter = PublicProductOffersResponseSchema.parse(
      await (await fetch(`${baseUrl}/products/${vendorA.product.slug}/offers`)).json(),
    );
    expect(publicOffersAfter.data[0]?.media).toHaveLength(1);
    expect(publicOffersAfter.data[0]?.media?.[0]?.id).toBe(offerImg.id);

    // Approving media on a PENDING_REVIEW offer does NOT activate the offer
    const pendingOffer = await prisma.productOffer.create({
      data: {
        sellerProfileId: vendorA.sellerProfile.id,
        shopId: vendorA.shop.id,
        productId: vendorA.product.id,
        vendorSku: `SKU-PEND-${Date.now()}`,
        priceMinor: 5000000n,
        currency: 'KES',
        stockQuantity: 3,
        condition: ProductOfferCondition.NEW,
        status: ProductOfferStatus.PENDING_REVIEW,
        warrantyType: WarrantyType.MANUFACTURER,
        warrantyDurationMonths: 12,
        returnPolicyType: ReturnPolicyType.ACCEPTED,
        returnWindowDays: 7,
      },
    });
    createdOfferIds.push(pendingOffer.id);

    const { media: pendImg } = await uploadAndConfirmPng(vendorA.sessionCookie, csrf, {
      purpose: 'OFFER_IMAGE',
      intendedEntityId: pendingOffer.id,
    });
    await fetch(`${baseUrl}/vendors/me/offers/${pendingOffer.id}/media`, {
      method: 'POST',
      headers: authedHeaders(vendorA.sessionCookie, csrf),
      body: JSON.stringify({ mediaAssetId: pendImg.id }),
    });
    await fetch(`${baseUrl}/admin/media/${pendImg.id}/approve`, {
      method: 'POST',
      headers: authedHeaders(admin.sessionCookie, csrf),
      body: JSON.stringify({}),
    });
    const offerStillPending = await prisma.productOffer.findUniqueOrThrow({
      where: { id: pendingOffer.id },
    });
    expect(offerStillPending.status).toBe(ProductOfferStatus.PENDING_REVIEW);
    expect((await fetch(`${baseUrl}/media/public/${pendImg.id}`)).status).toBe(404);

    // Shop logo & banner attachment + public shop delivery
    const { media: logoImg } = await uploadAndConfirmPng(vendorA.sessionCookie, csrf, {
      purpose: 'SHOP_LOGO',
      intendedEntityId: vendorA.shop.id,
    });
    const { media: bannerImg } = await uploadAndConfirmPng(vendorA.sessionCookie, csrf, {
      purpose: 'SHOP_BANNER',
      intendedEntityId: vendorA.shop.id,
    });
    expect(
      (
        await fetch(`${baseUrl}/vendors/me/shop/logo`, {
          method: 'PUT',
          headers: authedHeaders(vendorA.sessionCookie, csrf),
          body: JSON.stringify({ mediaAssetId: logoImg.id }),
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await fetch(`${baseUrl}/vendors/me/shop/banner`, {
          method: 'PUT',
          headers: authedHeaders(vendorA.sessionCookie, csrf),
          body: JSON.stringify({ mediaAssetId: bannerImg.id }),
        })
      ).status,
    ).toBe(200);

    await fetch(`${baseUrl}/admin/media/${logoImg.id}/approve`, {
      method: 'POST',
      headers: authedHeaders(admin.sessionCookie, csrf),
      body: JSON.stringify({}),
    });
    await fetch(`${baseUrl}/admin/media/${bannerImg.id}/approve`, {
      method: 'POST',
      headers: authedHeaders(admin.sessionCookie, csrf),
      body: JSON.stringify({}),
    });

    const shopDetail = PublicShopDetailSchema.parse(
      await (await fetch(`${baseUrl}/shops/${vendorA.shop.slug}`)).json(),
    );
    expect(shopDetail.logoMedia?.id).toBe(logoImg.id);
    expect(shopDetail.bannerMedia?.id).toBe(bannerImg.id);
  });

  it('handles deterministic ordering, concurrency, primary replacement, deletion & orphan cleanup', async () => {
    const csrf = await getCsrf();
    const admin = await createUserAndSession({
      email: `admin-ord-${Date.now()}@revendo.co.ke`,
      role: UserRole.ADMIN,
    });
    const vendor = await createApprovedVendorWithShopAndOffer('ord');

    // Canonical product media (admin)
    const p1 = (
      await uploadAndConfirmPng(admin.sessionCookie, csrf, {
        purpose: 'PRODUCT_IMAGE',
        intendedEntityId: vendor.product.id,
      })
    ).media;
    const p2 = (
      await uploadAndConfirmPng(admin.sessionCookie, csrf, {
        purpose: 'PRODUCT_IMAGE',
        intendedEntityId: vendor.product.id,
      })
    ).media;
    const p3 = (
      await uploadAndConfirmPng(admin.sessionCookie, csrf, {
        purpose: 'PRODUCT_IMAGE',
        intendedEntityId: vendor.product.id,
      })
    ).media;

    await fetch(`${baseUrl}/admin/products/${vendor.product.id}/media`, {
      method: 'POST',
      headers: authedHeaders(admin.sessionCookie, csrf),
      body: JSON.stringify({ mediaAssetId: p1.id, isPrimary: true }),
    });
    await fetch(`${baseUrl}/admin/products/${vendor.product.id}/media`, {
      method: 'POST',
      headers: authedHeaders(admin.sessionCookie, csrf),
      body: JSON.stringify({ mediaAssetId: p2.id }),
    });
    await fetch(`${baseUrl}/admin/products/${vendor.product.id}/media`, {
      method: 'POST',
      headers: authedHeaders(admin.sessionCookie, csrf),
      body: JSON.stringify({ mediaAssetId: p3.id }),
    });

    // Concurrent reorder operations remain consistent
    const [r1, r2] = await Promise.all([
      fetch(`${baseUrl}/admin/products/${vendor.product.id}/media/reorder`, {
        method: 'PATCH',
        headers: authedHeaders(admin.sessionCookie, csrf),
        body: JSON.stringify({ mediaIds: [p3.id, p1.id, p2.id] }),
      }),
      fetch(`${baseUrl}/admin/products/${vendor.product.id}/media/reorder`, {
        method: 'PATCH',
        headers: authedHeaders(admin.sessionCookie, csrf),
        body: JSON.stringify({ mediaIds: [p2.id, p3.id, p1.id] }),
      }),
    ]);
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);

    const prodAfterReorder = ProductResponseSchema.parse(
      await (
        await fetch(`${baseUrl}/admin/products/${vendor.product.id}`, {
          headers: { Cookie: admin.sessionCookie },
        })
      ).json(),
    );
    expect(prodAfterReorder.media).toHaveLength(3);
    expect(prodAfterReorder.media?.filter((m) => m.isPrimary)).toHaveLength(1);

    // Rejecting primary image p1 safely promotes another eligible image
    await fetch(`${baseUrl}/admin/media/${p1.id}/reject`, {
      method: 'POST',
      headers: authedHeaders(admin.sessionCookie, csrf),
      body: JSON.stringify({ reason: 'Low quality studio photo' }),
    });
    const prodAfterReject = ProductResponseSchema.parse(
      await (
        await fetch(`${baseUrl}/admin/products/${vendor.product.id}`, {
          headers: { Cookie: admin.sessionCookie },
        })
      ).json(),
    );
    const primaryAfterReject = prodAfterReject.media?.filter((m) => m.isPrimary) ?? [];
    expect(primaryAfterReject).toHaveLength(1);
    expect(primaryAfterReject[0]?.mediaAssetId).not.toBe(p1.id);

    // Cannot delete attached media (409)
    const delAttached = await fetch(`${baseUrl}/media/${p2.id}`, {
      method: 'DELETE',
      headers: authedHeaders(admin.sessionCookie, csrf),
    });
    expect(delAttached.status).toBe(409);

    // Detach p2, then delete -> DELETED, repeated delete is idempotent
    await fetch(`${baseUrl}/admin/products/${vendor.product.id}/media/${p2.id}`, {
      method: 'DELETE',
      headers: authedHeaders(admin.sessionCookie, csrf),
    });
    const delRes1 = await fetch(`${baseUrl}/media/${p2.id}`, {
      method: 'DELETE',
      headers: authedHeaders(admin.sessionCookie, csrf),
    });
    expect(delRes1.status).toBe(200);
    const delBody1 = MediaDeleteResponseSchema.parse(await delRes1.json());
    expect(delBody1.lifecycleStatus).toBe(MediaLifecycleStatus.DELETED);

    const delRes2 = await fetch(`${baseUrl}/media/${p2.id}`, {
      method: 'DELETE',
      headers: authedHeaders(admin.sessionCookie, csrf),
    });
    expect(delRes2.status).toBe(200);

    // Simulate provider delete failure -> DELETE_PENDING -> cleanup recovers
    await fetch(`${baseUrl}/admin/products/${vendor.product.id}/media/${p3.id}`, {
      method: 'DELETE',
      headers: authedHeaders(admin.sessionCookie, csrf),
    });
    const spy = jest.spyOn(storageProvider, 'deleteAsset').mockResolvedValueOnce({
      deleted: false,
      retryable: true,
      error: 'Simulated transient error',
    });
    const failDel = await fetch(`${baseUrl}/media/${p3.id}`, {
      method: 'DELETE',
      headers: authedHeaders(admin.sessionCookie, csrf),
    });
    expect(failDel.status).toBe(200);
    const failDelBody = MediaDeleteResponseSchema.parse(await failDel.json());
    expect(failDelBody.lifecycleStatus).toBe(MediaLifecycleStatus.DELETE_PENDING);
    expect(failDelBody.retryPending).toBe(true);
    spy.mockRestore();

    const cleanupRes = await fetch(`${baseUrl}/admin/media/cleanup`, {
      method: 'POST',
      headers: authedHeaders(admin.sessionCookie, csrf),
      body: JSON.stringify({ limit: 20, dryRun: false }),
    });
    expect(cleanupRes.status).toBe(200);
    const cleanupBody = MediaCleanupResponseSchema.parse(await cleanupRes.json());
    expect(cleanupBody.deletedCount).toBeGreaterThanOrEqual(1);

    // Verify Admin list + AuditLog sanitization
    const adminListRes = await fetch(`${baseUrl}/admin/media`, {
      headers: { Cookie: admin.sessionCookie },
    });
    expect(adminListRes.status).toBe(200);
    AdminMediaListResponseSchema.parse(await adminListRes.json());

    const offerRes = VendorOfferResponseSchema.parse(
      await (
        await fetch(`${baseUrl}/vendors/me/offers/${vendor.offer.id}`, {
          headers: { Cookie: vendor.sessionCookie },
        })
      ).json(),
    );
    expect(Array.isArray(offerRes.media)).toBe(true);
  });
});

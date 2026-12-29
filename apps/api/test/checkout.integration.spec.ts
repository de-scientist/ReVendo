import 'reflect-metadata';
import fs from 'node:fs';
import path from 'node:path';
import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  BrandStatus,
  CartStatus,
  CategoryStatus,
  CheckoutQuoteStatus,
  CommissionRuleScope,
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
import { CheckoutQuoteListResponseSchema, CheckoutQuoteResponseSchema } from '@revendo/contracts';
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

describe('Phase 6.3 Checkout Preparation & Pricing Quotes (PostgreSQL + HTTP)', () => {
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
  const createdRuleIds: string[] = [];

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

    if (userIds.length > 0) {
      await prisma.checkoutQuote.deleteMany({ where: { buyerUserId: { in: userIds } } });
      await prisma.idempotencyKey.deleteMany({ where: { ownerId: { in: userIds } } });
      const carts = await prisma.cart.findMany({
        where: { userId: { in: userIds } },
        select: { id: true },
      });
      const cartIds = carts.map((c) => c.id);
      if (cartIds.length > 0) {
        await prisma.cartItem.deleteMany({ where: { cartId: { in: cartIds } } });
        await prisma.cart.deleteMany({ where: { id: { in: cartIds } } });
      }
    }

    if (createdRuleIds.length > 0) {
      await prisma.checkoutQuoteCommissionSnapshot.deleteMany({
        where: { commissionRuleId: { in: createdRuleIds } },
      });
      await prisma.commissionRule.deleteMany({ where: { id: { in: createdRuleIds } } });
    }

    if (createdOfferIds.length > 0) {
      await prisma.checkoutQuoteItem.deleteMany({ where: { productOfferId: { in: createdOfferIds } } });
      await prisma.cartItem.deleteMany({ where: { productOfferId: { in: createdOfferIds } } });
      await prisma.productOffer.deleteMany({ where: { id: { in: createdOfferIds } } });
    }

    if (createdProductIds.length > 0) {
      await prisma.product.deleteMany({ where: { id: { in: createdProductIds } } });
    }
    if (createdBrandIds.length > 0) {
      await prisma.brand.deleteMany({ where: { id: { in: createdBrandIds } } });
    }
    if (createdCategoryIds.length > 0) {
      await prisma.category.deleteMany({ where: { id: { in: createdCategoryIds } } });
    }

    if (userIds.length > 0) {
      const sellerProfiles = await prisma.sellerProfile.findMany({
        where: { userId: { in: userIds } },
        select: { id: true },
      });
      const sellerIds = sellerProfiles.map((s) => s.id);
      if (sellerIds.length > 0) {
        await prisma.shop.deleteMany({ where: { sellerProfileId: { in: sellerIds } } });
        await prisma.sellerProfile.deleteMany({ where: { id: { in: sellerIds } } });
      }
      await prisma.auditLog.deleteMany({ where: { actorId: { in: userIds } } });
      await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }

    createdEmails.length = 0;
    createdProductIds.length = 0;
    createdCategoryIds.length = 0;
    createdBrandIds.length = 0;
    createdOfferIds.length = 0;
    createdRuleIds.length = 0;
  });

  afterAll(async () => {
    await app.close();
  });

  async function getCsrf(): Promise<CsrfSession> {
    const res = await fetch(`${baseUrl}/auth/csrf`);
    const body = (await res.json()) as { csrfToken: string };
    const cookie = res.headers.get('set-cookie')?.split(';')[0] ?? '';
    return { csrfToken: body.csrfToken, csrfCookie: cookie };
  }

  async function createActiveUser(prefix: string) {
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const email = `${prefix}_${suffix}@revendo.ke`;
    createdEmails.push(email);
    const passwordHash = await passwordHasher.hash('BuyerPass123!');
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash,
        displayName: `${prefix} ${suffix}`,
        role: UserRole.USER,
        status: UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      },
    });
    const session = await sessionService.createSession(prisma, { userId: user.id });
    const sidCookie = `${env.SESSION_COOKIE_NAME}=${session.rawToken}`;
    return { user, sidCookie };
  }

  async function seedVendorAndOffer(options: {
    prefix: string;
    priceMinor: bigint;
    stockQuantity: number;
    categoryId: string;
    productId: string;
  }) {
    const { user } = await createActiveUser(options.prefix);
    const sellerProfile = await prisma.sellerProfile.create({
      data: {
        userId: user.id,
        shopName: `${options.prefix} Shop`,
        status: SellerStatus.APPROVED,
      },
    });
    const shop = await prisma.shop.create({
      data: {
        sellerProfileId: sellerProfile.id,
        name: `${options.prefix} Shop`,
        slug: `${options.prefix}-shop-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        county: 'Nairobi',
        town: 'Westlands',
        status: ShopStatus.ACTIVE,
        publishedAt: new Date(),
      },
    });
    const offer = await prisma.productOffer.create({
      data: {
        sellerProfileId: sellerProfile.id,
        shopId: shop.id,
        productId: options.productId,
        vendorSku: `SKU-${options.prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        priceMinor: options.priceMinor,
        currency: 'KES',
        stockQuantity: options.stockQuantity,
        condition: ProductOfferCondition.NEW,
        status: ProductOfferStatus.ACTIVE,
        warrantyType: WarrantyType.MANUFACTURER,
        warrantyDurationMonths: 12,
        returnPolicyType: ReturnPolicyType.ACCEPTED,
        returnWindowDays: 7,
      },
    });
    createdOfferIds.push(offer.id);
    return { user, sellerProfile, shop, offer };
  }

  async function seedCatalogue() {
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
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
        description: 'Business laptop',
        brandId: brand.id,
        model: `T14-${suffix}`,
        normalizedModel: `t14-${suffix}`,
        categoryId: category.id,
        status: ProductStatus.ACTIVE,
        publishedAt: new Date(),
      },
    });
    createdProductIds.push(product.id);

    return { category, brand, product };
  }

  async function addCartItemViaHttp(sidCookie: string, csrf: CsrfSession, productOfferId: string, quantity: number) {
    const res = await fetch(`${baseUrl}/cart/items`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${sidCookie}; ${csrf.csrfCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
      },
      body: JSON.stringify({ productOfferId, quantity }),
    });
    expect(res.status).toBe(200);
  }

  it('persists multi-vendor quote with immutable snapshots and enforces cross-buyer ownership', async () => {
    const { category, product } = await seedCatalogue();
    const v1 = await seedVendorAndOffer({
      prefix: 'v1',
      priceMinor: 85_000n,
      stockQuantity: 5,
      categoryId: category.id,
      productId: product.id,
    });
    const v2 = await seedVendorAndOffer({
      prefix: 'v2',
      priceMinor: 90_000n,
      stockQuantity: 4,
      categoryId: category.id,
      productId: product.id,
    });

    const buyer1 = await createActiveUser('buyer1');
    const buyer2 = await createActiveUser('buyer2');
    const csrf1 = await getCsrf();

    await addCartItemViaHttp(buyer1.sidCookie, csrf1, v1.offer.id, 2);
    await addCartItemViaHttp(buyer1.sidCookie, csrf1, v2.offer.id, 1);

    const createRes = await fetch(`${baseUrl}/checkout/quotes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${buyer1.sidCookie}; ${csrf1.csrfCookie}`,
        'X-CSRF-Token': csrf1.csrfToken,
        'Idempotency-Key': 'integ-quote-1',
      },
      body: JSON.stringify({}),
    });
    expect(createRes.status).toBe(201);
    const quote = await createRes.json();
    expect(CheckoutQuoteResponseSchema.safeParse(quote).success).toBe(true);
    expect(quote.vendorGroupCount).toBe(2);
    expect(quote.merchandiseSubtotalMinor).toBe('260000'); // 2*85k + 1*90k
    expect(quote.deliveryTotalMinor).toBeNull();
    expect(quote.taxTotalMinor).toBeNull();

    // Mutate live offer price after quote creation: historical quote snapshot must remain unchanged!
    await prisma.productOffer.update({
      where: { id: v1.offer.id },
      data: { priceMinor: 99_000n },
    });

    const getRes = await fetch(`${baseUrl}/checkout/quotes/${quote.id}`, {
      headers: { Cookie: buyer1.sidCookie },
    });
    expect(getRes.status).toBe(200);
    const retrieved = await getRes.json();
    expect(retrieved.merchandiseSubtotalMinor).toBe('260000');

    // Cross-buyer access must be rejected with 404
    const crossBuyerRes = await fetch(`${baseUrl}/checkout/quotes/${quote.id}`, {
      headers: { Cookie: buyer2.sidCookie },
    });
    expect(crossBuyerRes.status).toBe(404);

    // List quotes returns only buyer1's quotes
    const listRes = await fetch(`${baseUrl}/checkout/quotes`, {
      headers: { Cookie: buyer1.sidCookie },
    });
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    expect(CheckoutQuoteListResponseSchema.safeParse(listBody).success).toBe(true);
    expect(listBody.total).toBe(1);
  });

  it('handles concurrent idempotent quote creation without creating duplicates', async () => {
    const { category, product } = await seedCatalogue();
    const v1 = await seedVendorAndOffer({
      prefix: 'v_idem',
      priceMinor: 50_000n,
      stockQuantity: 10,
      categoryId: category.id,
      productId: product.id,
    });
    const buyer = await createActiveUser('buyer_idem');
    const csrf = await getCsrf();
    await addCartItemViaHttp(buyer.sidCookie, csrf, v1.offer.id, 1);

    const headers = {
      'Content-Type': 'application/json',
      Cookie: `${buyer.sidCookie}; ${csrf.csrfCookie}`,
      'X-CSRF-Token': csrf.csrfToken,
      'Idempotency-Key': 'concurrent-key-1',
    };

    const [r1, r2] = await Promise.all([
      fetch(`${baseUrl}/checkout/quotes`, { method: 'POST', headers, body: JSON.stringify({}) }),
      fetch(`${baseUrl}/checkout/quotes`, { method: 'POST', headers, body: JSON.stringify({}) }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    // Either both succeed with 201 (one cached) or one gets 409 in-progress while the other creates 201
    expect(statuses.includes(201)).toBe(true);
    expect(statuses.every((s) => s === 201 || s === 409)).toBe(true);

    const quotesInDb = await prisma.checkoutQuote.count({
      where: { buyerUserId: buyer.user.id },
    });
    expect(quotesInDb).toBe(1);

    // Retry with same key and different payload returns 409
    const conflictRes = await fetch(`${baseUrl}/checkout/quotes`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ cartId: 'other_cart_id' }),
    });
    expect(conflictRes.status).toBe(409);
  });

  it('enforces quote expiration and refreshes without mutating historical snapshot', async () => {
    const { category, product } = await seedCatalogue();
    const v1 = await seedVendorAndOffer({
      prefix: 'v_ref',
      priceMinor: 60_000n,
      stockQuantity: 5,
      categoryId: category.id,
      productId: product.id,
    });
    const buyer = await createActiveUser('buyer_ref');
    const csrf = await getCsrf();
    await addCartItemViaHttp(buyer.sidCookie, csrf, v1.offer.id, 1);

    const createRes = await fetch(`${baseUrl}/checkout/quotes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${buyer.sidCookie}; ${csrf.csrfCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
      },
      body: JSON.stringify({}),
    });
    expect(createRes.status).toBe(201);
    const oldQuote = await createRes.json();

    // Force quote expiry in DB
    await prisma.checkoutQuote.update({
      where: { id: oldQuote.id },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });

    const expiredRes = await fetch(`${baseUrl}/checkout/quotes/${oldQuote.id}`, {
      headers: { Cookie: buyer.sidCookie },
    });
    expect(expiredRes.status).toBe(200);
    const expiredBody = await expiredRes.json();
    expect(expiredBody.status).toBe('EXPIRED');

    // Refresh creates a new quote and marks old quote SUPERSEDED without altering its price snapshot
    const refreshRes = await fetch(`${baseUrl}/checkout/quotes/${oldQuote.id}/refresh`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${buyer.sidCookie}; ${csrf.csrfCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
      },
      body: JSON.stringify({}),
    });
    expect(refreshRes.status).toBe(201);
    const refreshedQuote = await refreshRes.json();
    expect(refreshedQuote.id).not.toBe(oldQuote.id);
    expect(refreshedQuote.supersedesQuoteId).toBe(oldQuote.id);
    expect(refreshedQuote.status).toBe('READY');

    const oldRow = await prisma.checkoutQuote.findUniqueOrThrow({ where: { id: oldQuote.id } });
    expect(oldRow.status).toBe(CheckoutQuoteStatus.SUPERSEDED);
    expect(oldRow.merchandiseSubtotalMinor).toBe(60_000n);
  });

  it('rejects quote preparation when stock drops or vendor is suspended, leaving no partial quote', async () => {
    const { category, product } = await seedCatalogue();
    const v1 = await seedVendorAndOffer({
      prefix: 'v_drop',
      priceMinor: 40_000n,
      stockQuantity: 3,
      categoryId: category.id,
      productId: product.id,
    });
    const buyer = await createActiveUser('buyer_drop');
    const csrf = await getCsrf();
    await addCartItemViaHttp(buyer.sidCookie, csrf, v1.offer.id, 3);

    // Concurrent stock reduction
    await prisma.productOffer.update({
      where: { id: v1.offer.id },
      data: { stockQuantity: 1 },
    });

    const failStockRes = await fetch(`${baseUrl}/checkout/quotes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${buyer.sidCookie}; ${csrf.csrfCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
      },
      body: JSON.stringify({}),
    });
    expect(failStockRes.status).toBe(409);
    expect(await prisma.checkoutQuote.count({ where: { buyerUserId: buyer.user.id } })).toBe(0);

    // Restore stock, suspend vendor
    await prisma.productOffer.update({
      where: { id: v1.offer.id },
      data: { stockQuantity: 5 },
    });
    await prisma.sellerProfile.update({
      where: { id: v1.sellerProfile.id },
      data: { status: SellerStatus.SUSPENDED },
    });

    const failVendorRes = await fetch(`${baseUrl}/checkout/quotes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${buyer.sidCookie}; ${csrf.csrfCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
      },
      body: JSON.stringify({}),
    });
    expect(failVendorRes.status).toBe(409);
    expect(await prisma.checkoutQuote.count({ where: { buyerUserId: buyer.user.id } })).toBe(0);
  });

  it('snapshots vendor-specific CommissionRule and preserves snapshot if rule changes later', async () => {
    const { category, product } = await seedCatalogue();
    const v1 = await seedVendorAndOffer({
      prefix: 'v_comm',
      priceMinor: 100_000n,
      stockQuantity: 5,
      categoryId: category.id,
      productId: product.id,
    });

    const customRule = await prisma.commissionRule.create({
      data: {
        scope: CommissionRuleScope.VENDOR,
        sellerProfileId: v1.sellerProfile.id,
        rateBps: 750, // 7.5%
        fixedFeeMinor: 0n,
        applyToDelivery: false,
        currency: 'KES',
        version: 1,
        priority: 10,
        isActive: true,
      },
    });
    createdRuleIds.push(customRule.id);

    const buyer = await createActiveUser('buyer_comm');
    const csrf = await getCsrf();
    await addCartItemViaHttp(buyer.sidCookie, csrf, v1.offer.id, 1);

    const res = await fetch(`${baseUrl}/checkout/quotes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${buyer.sidCookie}; ${csrf.csrfCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
      },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(201);
    const quote = await res.json();
    expect(quote.estimatedCommissionTotalMinor).toBe('7500');
    expect(quote.estimatedVendorProceedsTotalMinor).toBe('92500');

    // Deactivate rule after quote creation
    await prisma.commissionRule.update({
      where: { id: customRule.id },
      data: { isActive: false },
    });

    const getRes = await fetch(`${baseUrl}/checkout/quotes/${quote.id}`, {
      headers: { Cookie: buyer.sidCookie },
    });
    const retrieved = await getRes.json();
    expect(retrieved.estimatedCommissionTotalMinor).toBe('7500');
  });
});

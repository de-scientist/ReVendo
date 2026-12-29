import 'reflect-metadata';
import fs from 'node:fs';
import path from 'node:path';
import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  BrandStatus,
  CartStatus,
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
import { CartResponseSchema } from '@revendo/contracts';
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

describe('Phase 6.1 Cart Foundation (PostgreSQL + HTTP)', () => {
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

    if (userIds.length > 0) {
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

    if (createdOfferIds.length > 0) {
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
      const sellerProfileIds = sellerProfiles.map((s) => s.id);
      if (sellerProfileIds.length > 0) {
        await prisma.shop.deleteMany({ where: { sellerProfileId: { in: sellerProfileIds } } });
        await prisma.sellerProfile.deleteMany({ where: { id: { in: sellerProfileIds } } });
      }
      await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }

    createdEmails.length = 0;
    createdProductIds.length = 0;
    createdCategoryIds.length = 0;
    createdBrandIds.length = 0;
    createdOfferIds.length = 0;
  });

  afterAll(async () => {
    await app?.close();
  });

  async function issueCsrf(): Promise<CsrfSession> {
    const res = await fetch(`${baseUrl}/auth/csrf`, {
      headers: { Origin: 'http://localhost:3000' },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { csrfToken: string };
    const setCookie = res.headers.get('set-cookie') ?? '';
    const cookiePair = setCookie.split(';')[0] ?? '';
    return { csrfToken: body.csrfToken, csrfCookie: cookiePair };
  }

  async function createAuthenticatedUser(prefix: string, role: UserRole = UserRole.USER) {
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const email = `${prefix}_${suffix}@revendo.ke`;
    createdEmails.push(email);
    const passwordHash = await passwordHasher.hash('BuyerPass123!');
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash,
        displayName: `User ${prefix}`,
        role,
        status: UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      },
    });
    const session = await sessionService.createSession(prisma, { userId: user.id });
    const sessionCookie = `${env.SESSION_COOKIE_NAME}=${session.rawToken}`;
    return { user, sessionCookie };
  }

  async function createEligibleVendorAndOffer(options: {
    prefix: string;
    priceMinor?: bigint;
    stockQuantity?: number;
    offerStatus?: ProductOfferStatus;
    productStatus?: ProductStatus;
    brandStatus?: BrandStatus;
    categoryStatus?: CategoryStatus;
    shopStatus?: ShopStatus;
  }) {
    const { user: vendorUser, sessionCookie: vendorSessionCookie } = await createAuthenticatedUser(
      `${options.prefix}_vendor`,
    );
    const sellerProfile = await prisma.sellerProfile.create({
      data: {
        userId: vendorUser.id,
        shopName: `Shop ${options.prefix}`,
        status: SellerStatus.APPROVED,
      },
    });
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const shop = await prisma.shop.create({
      data: {
        sellerProfileId: sellerProfile.id,
        name: `Tech Shop ${suffix}`,
        slug: `tech-shop-${suffix}`,
        county: 'Nairobi',
        town: 'Westlands',
        status: options.shopStatus ?? ShopStatus.ACTIVE,
      },
    });
    const category = await prisma.category.create({
      data: {
        name: `Laptops ${suffix}`,
        slug: `laptops-${suffix}`,
        status: options.categoryStatus ?? CategoryStatus.ACTIVE,
      },
    });
    createdCategoryIds.push(category.id);

    const brand = await prisma.brand.create({
      data: {
        name: `Lenovo ${suffix}`,
        normalizedName: `lenovo-${suffix}`,
        slug: `lenovo-${suffix}`,
        status: options.brandStatus ?? BrandStatus.ACTIVE,
      },
    });
    createdBrandIds.push(brand.id);

    const product = await prisma.product.create({
      data: {
        name: `ThinkPad X1 ${suffix}`,
        slug: `thinkpad-x1-${suffix}`,
        description: 'Enterprise ultrabook for ReVendo testing.',
        brandId: brand.id,
        model: `X1-${suffix}`,
        normalizedModel: `x1-${suffix}`,
        categoryId: category.id,
        status: options.productStatus ?? ProductStatus.ACTIVE,
      },
    });
    createdProductIds.push(product.id);

    const offer = await prisma.productOffer.create({
      data: {
        sellerProfileId: sellerProfile.id,
        shopId: shop.id,
        productId: product.id,
        vendorSku: `SKU-${suffix}`.toUpperCase(),
        priceMinor: options.priceMinor ?? 12500000n,
        currency: 'KES',
        stockQuantity: options.stockQuantity ?? 5,
        condition: ProductOfferCondition.REFURBISHED,
        status: options.offerStatus ?? ProductOfferStatus.ACTIVE,
        warrantyType: WarrantyType.SELLER,
        warrantyDurationMonths: 6,
        returnPolicyType: ReturnPolicyType.ACCEPTED,
        returnWindowDays: 7,
      },
    });
    createdOfferIds.push(offer.id);

    return { vendorUser, vendorSessionCookie, shop, product, offer };
  }

  it('rejects unauthenticated access and enforces CSRF on mutations', async () => {
    const unauthGet = await fetch(`${baseUrl}/cart`);
    expect(unauthGet.status).toBe(401);

    const { sessionCookie } = await createAuthenticatedUser('csrf_buyer');
    const noCsrfPost = await fetch(`${baseUrl}/cart/items`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: sessionCookie,
        Origin: 'http://localhost:3000',
      },
      body: JSON.stringify({ productOfferId: 'offer_1', quantity: 1 }),
    });
    expect(noCsrfPost.status).toBe(403);
  });

  it('enforces single active cart per buyer under concurrent creation requests', async () => {
    const { user, sessionCookie } = await createAuthenticatedUser('concurrent_buyer');

    const responses = await Promise.all(
      Array.from({ length: 5 }, () =>
        fetch(`${baseUrl}/cart`, {
          headers: { Cookie: sessionCookie },
        }),
      ),
    );

    const bodies = await Promise.all(
      responses.map(async (r) => {
        expect(r.status).toBe(200);
        return CartResponseSchema.parse(await r.json());
      }),
    );

    const uniqueIds = new Set(bodies.map((b) => b.id));
    expect(uniqueIds.size).toBe(1);

    const activeCount = await prisma.cart.count({
      where: { userId: user.id, status: CartStatus.ACTIVE },
    });
    expect(activeCount).toBe(1);
  });

  it('supports multi-vendor cart CRUD, duplicate offer increment, BigInt serialization, and clear cart', async () => {
    const { sessionCookie } = await createAuthenticatedUser('multi_buyer');
    const csrf = await issueCsrf();
    const { offer: offerA } = await createEligibleVendorAndOffer({
      prefix: 'vendor_a',
      priceMinor: 90000000000000n, // Large BigInt value
      stockQuantity: 4,
    });
    const { offer: offerB } = await createEligibleVendorAndOffer({
      prefix: 'vendor_b',
      priceMinor: 350000n,
      stockQuantity: 3,
    });

    const headers = {
      'Content-Type': 'application/json',
      Cookie: `${sessionCookie}; ${csrf.csrfCookie}`,
      'X-CSRF-Token': csrf.csrfToken,
      Origin: 'http://localhost:3000',
    };

    const addA1 = await fetch(`${baseUrl}/cart/items`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ productOfferId: offerA.id, quantity: 1 }),
    });
    expect(addA1.status).toBe(200);

    // Duplicate offer addition increments quantity
    const addA2 = await fetch(`${baseUrl}/cart/items`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ productOfferId: offerA.id, quantity: 1 }),
    });
    expect(addA2.status).toBe(200);

    // Add second vendor's offer
    const addB = await fetch(`${baseUrl}/cart/items`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ productOfferId: offerB.id, quantity: 2 }),
    });
    expect(addB.status).toBe(200);
    const cartAfterAdd = CartResponseSchema.parse(await addB.json());

    expect(cartAfterAdd.itemCount).toBe(2);
    expect(cartAfterAdd.totalQuantity).toBe(4);
    // 2 * 90000000000000 + 2 * 350000 = 180000000700000
    expect(cartAfterAdd.merchandiseSubtotalMinor).toBe('180000000700000');

    const itemB = cartAfterAdd.items.find((i) => i.productOfferId === offerB.id)!;
    const patchRes = await fetch(`${baseUrl}/cart/items/${itemB.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ quantity: 3 }),
    });
    expect(patchRes.status).toBe(200);
    const cartAfterPatch = CartResponseSchema.parse(await patchRes.json());
    expect(cartAfterPatch.totalQuantity).toBe(5);

    // Remove item B
    const deleteItemRes = await fetch(`${baseUrl}/cart/items/${itemB.id}`, {
      method: 'DELETE',
      headers,
    });
    expect(deleteItemRes.status).toBe(200);
    const cartAfterRemove = CartResponseSchema.parse(await deleteItemRes.json());
    expect(cartAfterRemove.itemCount).toBe(1);

    // Clear cart
    const clearRes = await fetch(`${baseUrl}/cart/items`, {
      method: 'DELETE',
      headers,
    });
    expect(clearRes.status).toBe(200);
    const clearedCart = CartResponseSchema.parse(await clearRes.json());
    expect(clearedCart.itemCount).toBe(0);
    expect(clearedCart.totalQuantity).toBe(0);
    expect(clearedCart.merchandiseSubtotalMinor).toBe('0');
  });

  it('enforces strict ownership across buyers and vendors', async () => {
    const { sessionCookie: buyerACookie } = await createAuthenticatedUser('owner_a');
    const { sessionCookie: buyerBCookie } = await createAuthenticatedUser('owner_b');
    const { offer, vendorSessionCookie } = await createEligibleVendorAndOffer({
      prefix: 'own_v',
      stockQuantity: 5,
    });
    const csrf = await issueCsrf();

    const addA = await fetch(`${baseUrl}/cart/items`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${buyerACookie}; ${csrf.csrfCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
        Origin: 'http://localhost:3000',
      },
      body: JSON.stringify({ productOfferId: offer.id, quantity: 1 }),
    });
    expect(addA.status).toBe(200);
    const cartA = CartResponseSchema.parse(await addA.json());
    const itemAId = cartA.items[0].id;

    // Buyer B cannot update or delete Buyer A's item
    const patchB = await fetch(`${baseUrl}/cart/items/${itemAId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${buyerBCookie}; ${csrf.csrfCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
        Origin: 'http://localhost:3000',
      },
      body: JSON.stringify({ quantity: 2 }),
    });
    expect(patchB.status).toBe(404);

    const deleteB = await fetch(`${baseUrl}/cart/items/${itemAId}`, {
      method: 'DELETE',
      headers: {
        Cookie: `${buyerBCookie}; ${csrf.csrfCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
        Origin: 'http://localhost:3000',
      },
    });
    expect(deleteB.status).toBe(404);

    // Vendor cannot mutate Buyer A's cart item
    const vendorDelete = await fetch(`${baseUrl}/cart/items/${itemAId}`, {
      method: 'DELETE',
      headers: {
        Cookie: `${vendorSessionCookie}; ${csrf.csrfCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
        Origin: 'http://localhost:3000',
      },
    });
    expect(vendorDelete.status).toBe(404);
  });

  it('rejects ineligible offers and flags post-add unavailability while allowing removal', async () => {
    const { sessionCookie } = await createAuthenticatedUser('elig_buyer');
    const csrf = await issueCsrf();
    const { offer: suspendedOffer } = await createEligibleVendorAndOffer({
      prefix: 'susp',
      offerStatus: ProductOfferStatus.SUSPENDED,
    });
    const { offer: activeOffer } = await createEligibleVendorAndOffer({
      prefix: 'act',
      stockQuantity: 2,
    });

    const headers = {
      'Content-Type': 'application/json',
      Cookie: `${sessionCookie}; ${csrf.csrfCookie}`,
      'X-CSRF-Token': csrf.csrfToken,
      Origin: 'http://localhost:3000',
    };

    const addSusp = await fetch(`${baseUrl}/cart/items`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ productOfferId: suspendedOffer.id, quantity: 1 }),
    });
    expect(addSusp.status).toBe(404);

    const addActive = await fetch(`${baseUrl}/cart/items`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ productOfferId: activeOffer.id, quantity: 2 }),
    });
    expect(addActive.status).toBe(200);
    const added = CartResponseSchema.parse(await addActive.json());
    const itemId = added.items[0].id;

    // Suspend the offer after it was added
    await prisma.productOffer.update({
      where: { id: activeOffer.id },
      data: { status: ProductOfferStatus.SUSPENDED },
    });

    const getRes = await fetch(`${baseUrl}/cart`, { headers: { Cookie: sessionCookie } });
    expect(getRes.status).toBe(200);
    const staleCart = CartResponseSchema.parse(await getRes.json());
    expect(staleCart.requiresAttention).toBe(true);
    expect(staleCart.items[0].availabilityStatus).toBe('OFFER_UNAVAILABLE');
    expect(staleCart.merchandiseSubtotalMinor).toBe('0');

    // Updating quantity on unavailable offer fails
    const patchStale = await fetch(`${baseUrl}/cart/items/${itemId}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ quantity: 1 }),
    });
    expect(patchStale.status).toBe(409);

    // Removing unavailable item succeeds
    const removeStale = await fetch(`${baseUrl}/cart/items/${itemId}`, {
      method: 'DELETE',
      headers,
    });
    expect(removeStale.status).toBe(200);
  });

  it('prevents writes to expired carts and rotates expired carts on GET /cart', async () => {
    const { user, sessionCookie } = await createAuthenticatedUser('exp_buyer');
    const { offer } = await createEligibleVendorAndOffer({ prefix: 'exp_v', stockQuantity: 5 });
    const csrf = await issueCsrf();

    const expiredCart = await prisma.cart.create({
      data: {
        userId: user.id,
        currency: 'KES',
        status: CartStatus.ACTIVE,
        expiresAt: new Date(Date.now() - 60_000),
        items: {
          create: {
            productOfferId: offer.id,
            quantity: 1,
          },
        },
      },
      include: { items: true },
    });

    const patchExpired = await fetch(`${baseUrl}/cart/items/${expiredCart.items[0].id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${sessionCookie}; ${csrf.csrfCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
        Origin: 'http://localhost:3000',
      },
      body: JSON.stringify({ quantity: 2 }),
    });
    expect(patchExpired.status).toBe(409);

    const getRes = await fetch(`${baseUrl}/cart`, { headers: { Cookie: sessionCookie } });
    expect(getRes.status).toBe(200);
    const freshCart = CartResponseSchema.parse(await getRes.json());
    expect(freshCart.id).not.toBe(expiredCart.id);
    expect(freshCart.itemCount).toBe(0);

    const oldRow = await prisma.cart.findUnique({ where: { id: expiredCart.id } });
    expect(oldRow?.status).toBe(CartStatus.EXPIRED);
  });

  it('prevents concurrent addItem calls from exceeding available stock', async () => {
    const { sessionCookie } = await createAuthenticatedUser('race_buyer');
    const { offer } = await createEligibleVendorAndOffer({ prefix: 'race_v', stockQuantity: 2 });
    const csrf = await issueCsrf();

    const headers = {
      'Content-Type': 'application/json',
      Cookie: `${sessionCookie}; ${csrf.csrfCookie}`,
      'X-CSRF-Token': csrf.csrfToken,
      Origin: 'http://localhost:3000',
    };

    const results = await Promise.all(
      Array.from({ length: 4 }, () =>
        fetch(`${baseUrl}/cart/items`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ productOfferId: offer.id, quantity: 1 }),
        }),
      ),
    );

    const successes = results.filter((r) => r.status === 200).length;
    const conflicts = results.filter((r) => r.status === 409).length;
    expect(successes).toBe(2);
    expect(conflicts).toBe(2);
  });

  describe('Phase 6.2 Cart Validation & Price Acknowledgement (PostgreSQL + HTTP)', () => {
    it('detects price increase and decrease, excludes from subtotal, and persists acknowledgement with automatic invalidation on subsequent change', async () => {
      const { sessionCookie } = await createAuthenticatedUser('p62_price_buyer');
      const { offer } = await createEligibleVendorAndOffer({
        prefix: 'p62_price_v',
        stockQuantity: 5,
        priceMinor: 10000000n,
      });
      const csrf = await issueCsrf();
      const headers = {
        'Content-Type': 'application/json',
        Cookie: `${sessionCookie}; ${csrf.csrfCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
        Origin: 'http://localhost:3000',
      };

      const addRes = await fetch(`${baseUrl}/cart/items`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ productOfferId: offer.id, quantity: 2 }),
      });
      expect(addRes.status).toBe(200);
      const initialCart = CartResponseSchema.parse(await addRes.json());
      const itemId = initialCart.items[0].id;
      expect(initialCart.items[0].observedUnitPriceMinor).toBe('10000000');
      expect(initialCart.eligibleMerchandiseSubtotalMinor).toBe('20000000');

      // Price increases
      await prisma.productOffer.update({
        where: { id: offer.id },
        data: { priceMinor: 12000000n },
      });

      const validateIncRes = await fetch(`${baseUrl}/cart/validate`, {
        method: 'POST',
        headers,
        body: JSON.stringify({}),
      });
      expect(validateIncRes.status).toBe(200);
      const afterInc = CartResponseSchema.parse(await validateIncRes.json());
      expect(afterInc.items[0].validationStatus).toBe('PRICE_CHANGED');
      expect(afterInc.items[0].priceChangeDirection).toBe('INCREASED');
      expect(afterInc.items[0].previousUnitPriceMinor).toBe('10000000');
      expect(afterInc.items[0].currentUnitPriceMinor).toBe('12000000');
      expect(afterInc.eligibleMerchandiseSubtotalMinor).toBe('0');
      expect(afterInc.requiresBuyerAction).toBe(true);

      // Stale expectedUnitPriceMinor is rejected (409)
      const staleAckRes = await fetch(`${baseUrl}/cart/items/${itemId}/acknowledge-price`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ expectedUnitPriceMinor: '10000000' }),
      });
      expect(staleAckRes.status).toBe(409);

      // Valid acknowledgement
      const ackRes = await fetch(`${baseUrl}/cart/items/${itemId}/acknowledge-price`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ expectedUnitPriceMinor: '12000000' }),
      });
      expect(ackRes.status).toBe(200);
      const ackCart = CartResponseSchema.parse(await ackRes.json());
      expect(ackCart.items[0].validationStatus).toBe('VALID');
      expect(ackCart.items[0].priceChanged).toBe(false);
      expect(ackCart.items[0].observedUnitPriceMinor).toBe('12000000');
      expect(ackCart.items[0].priceAcknowledgedAt).not.toBeNull();
      expect(ackCart.eligibleMerchandiseSubtotalMinor).toBe('24000000');

      // Idempotent repeated acknowledgement
      const repeatAckRes = await fetch(`${baseUrl}/cart/items/${itemId}/acknowledge-price`, {
        method: 'POST',
        headers,
        body: JSON.stringify({}),
      });
      expect(repeatAckRes.status).toBe(200);

      // Subsequent price decrease automatically invalidates prior acknowledgement
      await prisma.productOffer.update({
        where: { id: offer.id },
        data: { priceMinor: 9500000n },
      });

      const getAfterDecRes = await fetch(`${baseUrl}/cart`, {
        headers: { Cookie: sessionCookie },
      });
      expect(getAfterDecRes.status).toBe(200);
      const afterDec = CartResponseSchema.parse(await getAfterDecRes.json());
      expect(afterDec.items[0].validationStatus).toBe('PRICE_CHANGED');
      expect(afterDec.items[0].priceChangeDirection).toBe('DECREASED');
      expect(afterDec.items[0].previousUnitPriceMinor).toBe('12000000');
      expect(afterDec.items[0].currentUnitPriceMinor).toBe('9500000');
      expect(afterDec.eligibleMerchandiseSubtotalMinor).toBe('0');
    });

    it('detects stock reduction and offer suspension, and blocks acknowledging suspended offers', async () => {
      const { sessionCookie } = await createAuthenticatedUser('p62_stock_buyer');
      const { offer } = await createEligibleVendorAndOffer({
        prefix: 'p62_stock_v',
        stockQuantity: 4,
        priceMinor: 8000000n,
      });
      const csrf = await issueCsrf();
      const headers = {
        'Content-Type': 'application/json',
        Cookie: `${sessionCookie}; ${csrf.csrfCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
        Origin: 'http://localhost:3000',
      };

      const addRes = await fetch(`${baseUrl}/cart/items`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ productOfferId: offer.id, quantity: 3 }),
      });
      const cart = CartResponseSchema.parse(await addRes.json());
      const itemId = cart.items[0].id;

      // Reduce stock below requested quantity
      await prisma.productOffer.update({
        where: { id: offer.id },
        data: { stockQuantity: 2 },
      });

      const validateStockRes = await fetch(`${baseUrl}/cart/validate`, {
        method: 'POST',
        headers,
        body: JSON.stringify({}),
      });
      const stockCart = CartResponseSchema.parse(await validateStockRes.json());
      expect(stockCart.items[0].validationStatus).toBe('INSUFFICIENT_STOCK');
      expect(stockCart.items[0].availableStock).toBe(2);
      expect(stockCart.eligibleMerchandiseSubtotalMinor).toBe('0');

      // Suspend offer
      await prisma.productOffer.update({
        where: { id: offer.id },
        data: { status: ProductOfferStatus.SUSPENDED },
      });

      const ackSuspendedRes = await fetch(`${baseUrl}/cart/items/${itemId}/acknowledge-price`, {
        method: 'POST',
        headers,
        body: JSON.stringify({}),
      });
      expect(ackSuspendedRes.status).toBe(409);

      const validateSuspendedRes = await fetch(`${baseUrl}/cart/validate`, {
        method: 'POST',
        headers,
        body: JSON.stringify({}),
      });
      const suspendedCart = CartResponseSchema.parse(await validateSuspendedRes.json());
      expect(suspendedCart.items[0].validationStatus).toBe('OFFER_UNAVAILABLE');
      expect(suspendedCart.items[0].issueCodes).toEqual(
        expect.arrayContaining(['OFFER_INACTIVE', 'INSUFFICIENT_STOCK']),
      );
    });

    it('enforces ownership, vendor capability boundaries, and CSRF on validation and acknowledgement endpoints', async () => {
      const buyerA = await createAuthenticatedUser('p62_owner_a');
      const buyerB = await createAuthenticatedUser('p62_owner_b');
      const { user: vendorUser, sessionCookie: vendorCookie } = await createAuthenticatedUser('p62_vendor_only');
      const { offer } = await createEligibleVendorAndOffer({
        prefix: 'p62_own_v',
        stockQuantity: 3,
      });

      const csrfA = await issueCsrf();
      const addRes = await fetch(`${baseUrl}/cart/items`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `${buyerA.sessionCookie}; ${csrfA.csrfCookie}`,
          'X-CSRF-Token': csrfA.csrfToken,
          Origin: 'http://localhost:3000',
        },
        body: JSON.stringify({ productOfferId: offer.id, quantity: 1 }),
      });
      const cartA = CartResponseSchema.parse(await addRes.json());
      const itemId = cartA.items[0].id;

      // Missing CSRF on validate -> 403
      const noCsrfValidate = await fetch(`${baseUrl}/cart/validate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: buyerA.sessionCookie,
        },
        body: JSON.stringify({}),
      });
      expect(noCsrfValidate.status).toBe(403);

      // Buyer B cannot acknowledge Buyer A's item -> 404
      const csrfB = await issueCsrf();
      const ackB = await fetch(`${baseUrl}/cart/items/${itemId}/acknowledge-price`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `${buyerB.sessionCookie}; ${csrfB.csrfCookie}`,
          'X-CSRF-Token': csrfB.csrfToken,
          Origin: 'http://localhost:3000',
        },
        body: JSON.stringify({}),
      });
      expect(ackB.status).toBe(404);

      // Vendor user cannot acknowledge or manipulate Buyer A's cart item -> 404
      const csrfV = await issueCsrf();
      const ackVendor = await fetch(`${baseUrl}/cart/items/${itemId}/acknowledge-price`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `${vendorCookie}; ${csrfV.csrfCookie}`,
          'X-CSRF-Token': csrfV.csrfToken,
          Origin: 'http://localhost:3000',
        },
        body: JSON.stringify({}),
      });
      expect(ackVendor.status).toBe(404);
      expect(vendorUser.id).not.toBe(buyerA.user.id);

      // Unauthenticated user cannot validate -> 401
      const unauthValidate = await fetch(`${baseUrl}/cart/validate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: csrfV.csrfCookie,
          'X-CSRF-Token': csrfV.csrfToken,
          Origin: 'http://localhost:3000',
        },
        body: JSON.stringify({}),
      });
      expect(unauthValidate.status).toBe(401);
    });
  });
});

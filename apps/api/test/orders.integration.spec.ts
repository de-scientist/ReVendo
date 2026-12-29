import 'reflect-metadata';
import fs from 'node:fs';
import path from 'node:path';
import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  BrandStatus,
  CategoryStatus,
  CheckoutGroupStatus,
  CheckoutQuoteStatus,
  CommissionRuleScope,
  InventoryReservationStatus,
  ProductOfferCondition,
  ProductOfferStatus,
  ProductStatus,
  ReturnPolicyType,
  SellerStatus,
  ShopStatus,
  UserRole,
  UserStatus,
  VendorOrderStatus,
  WarrantyType,
} from '@prisma/client';
import {
  BuyerVendorOrderResponseSchema,
  CheckoutGroupDetailSchema,
  CheckoutGroupListResponseSchema,
  VendorPortalOrderListResponseSchema,
} from '@revendo/contracts';
import { AppModule } from '../src/app.module';
import { configureHttpApp } from '../src/app.setup';
import { SessionService } from '../src/auth/session.service';
import { APP_ENV } from '../src/config/app-config.module';
import { AppEnv } from '../src/config/env';
import { PrismaService } from '../src/database/prisma.service';
import { PasswordHasherService } from '../src/identity/password-hasher.service';
import { InventoryService } from '../src/inventory/inventory.service';
import { ReservationExpirationService } from '../src/orders/reservation-expiration.service';

interface CsrfSession {
  csrfToken: string;
  csrfCookie: string;
}

describe('Phase 6.4 Multi-Vendor Orders & Inventory Reservations (PostgreSQL + HTTP)', () => {
  let app: INestApplication;
  let baseUrl: string;
  let prisma: PrismaService;
  let passwordHasher: PasswordHasherService;
  let sessionService: SessionService;
  let inventoryService: InventoryService;
  let expirationService: ReservationExpirationService;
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
    inventoryService = app.get(InventoryService);
    expirationService = app.get(ReservationExpirationService);

    await prisma.commissionRule.upsert({
      where: { id: 'cr_global_default_kes_v1' },
      update: {
        isActive: true,
        effectiveFrom: new Date('2025-01-01T00:00:00.000Z'),
        effectiveTo: null,
      },
      create: {
        id: 'cr_global_default_kes_v1',
        scope: CommissionRuleScope.GLOBAL_DEFAULT,
        rateBps: 1000,
        fixedFeeMinor: 0n,
        applyToDelivery: false,
        currency: 'KES',
        version: 1,
        priority: 0,
        effectiveFrom: new Date('2025-01-01T00:00:00.000Z'),
        isActive: true,
      },
    });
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
      const groups = await prisma.checkoutGroup.findMany({
        where: { buyerUserId: { in: userIds } },
        select: { id: true },
      });
      const groupIds = groups.map((g) => g.id);

      if (groupIds.length > 0) {
        const vendorOrders = await prisma.vendorOrder.findMany({
          where: { checkoutGroupId: { in: groupIds } },
          select: { id: true },
        });
        const voIds = vendorOrders.map((v) => v.id);

        await prisma.inventoryReservation.deleteMany({
          where: { checkoutGroupId: { in: groupIds } },
        });
        if (voIds.length > 0) {
          await prisma.orderCommissionSnapshot.deleteMany({
            where: { vendorOrderId: { in: voIds } },
          });
          await prisma.orderItem.deleteMany({
            where: { vendorOrderId: { in: voIds } },
          });
          await prisma.orderStatusHistory.deleteMany({
            where: { vendorOrderId: { in: voIds } },
          });
          await prisma.vendorOrder.deleteMany({
            where: { id: { in: voIds } },
          });
        }
        await prisma.checkoutGroupStatusHistory.deleteMany({
          where: { checkoutGroupId: { in: groupIds } },
        });
        await prisma.checkoutGroup.deleteMany({
          where: { id: { in: groupIds } },
        });
      }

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

  async function seedTwoVendorOffers(options?: {
    stock1?: number;
    stock2?: number;
    price1?: bigint;
    price2?: bigint;
  }) {
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const v1 = await createActiveUser(`v1_${suffix}`);
    const v2 = await createActiveUser(`v2_${suffix}`);

    const seller1 = await prisma.sellerProfile.create({
      data: { userId: v1.user.id, shopName: `Alpha ${suffix}`, status: SellerStatus.APPROVED },
    });
    const seller2 = await prisma.sellerProfile.create({
      data: { userId: v2.user.id, shopName: `Beta ${suffix}`, status: SellerStatus.APPROVED },
    });

    const shop1 = await prisma.shop.create({
      data: {
        sellerProfileId: seller1.id,
        name: `Alpha Shop ${suffix}`,
        slug: `alpha-shop-${suffix}`,
        county: 'Nairobi',
        town: 'Nairobi',
        status: ShopStatus.ACTIVE,
      },
    });
    const shop2 = await prisma.shop.create({
      data: {
        sellerProfileId: seller2.id,
        name: `Beta Shop ${suffix}`,
        slug: `beta-shop-${suffix}`,
        county: 'Mombasa',
        town: 'Mombasa',
        status: ShopStatus.ACTIVE,
      },
    });

    const brand = await prisma.brand.create({
      data: {
        name: `Brand ${suffix}`,
        normalizedName: `brand-${suffix}`,
        slug: `brand-${suffix}`,
        status: BrandStatus.ACTIVE,
      },
    });
    createdBrandIds.push(brand.id);

    const category = await prisma.category.create({
      data: {
        name: `Laptops ${suffix}`,
        slug: `laptops-${suffix}`,
        status: CategoryStatus.ACTIVE,
      },
    });
    createdCategoryIds.push(category.id);

    const product = await prisma.product.create({
      data: {
        name: `ThinkPad X1 ${suffix}`,
        slug: `thinkpad-x1-${suffix}`,
        description: 'Enterprise laptop',
        brandId: brand.id,
        model: `X1-${suffix}`,
        normalizedModel: `x1-${suffix}`,
        categoryId: category.id,
        status: ProductStatus.ACTIVE,
      },
    });
    createdProductIds.push(product.id);

    const offer1 = await prisma.productOffer.create({
      data: {
        sellerProfileId: seller1.id,
        shopId: shop1.id,
        productId: product.id,
        vendorSku: `SKU1-${suffix}`,
        priceMinor: options?.price1 ?? 100000n,
        currency: 'KES',
        stockQuantity: options?.stock1 ?? 5,
        reservedQuantity: 0,
        condition: ProductOfferCondition.NEW,
        status: ProductOfferStatus.ACTIVE,
        warrantyType: WarrantyType.MANUFACTURER,
        warrantyDurationMonths: 12,
        returnPolicyType: ReturnPolicyType.ACCEPTED,
        returnWindowDays: 7,
      },
    });
    const offer2 = await prisma.productOffer.create({
      data: {
        sellerProfileId: seller2.id,
        shopId: shop2.id,
        productId: product.id,
        vendorSku: `SKU2-${suffix}`,
        priceMinor: options?.price2 ?? 150000n,
        currency: 'KES',
        stockQuantity: options?.stock2 ?? 5,
        reservedQuantity: 0,
        condition: ProductOfferCondition.REFURBISHED,
        status: ProductOfferStatus.ACTIVE,
        warrantyType: WarrantyType.SELLER,
        warrantyDurationMonths: 6,
        returnPolicyType: ReturnPolicyType.ACCEPTED,
        returnWindowDays: 7,
      },
    });
    createdOfferIds.push(offer1.id, offer2.id);

    return { v1, v2, seller1, seller2, shop1, shop2, product, offer1, offer2 };
  }

  async function addAndPrepareQuote(
    buyerSidCookie: string,
    items: Array<{ productOfferId: string; quantity: number }>,
  ) {
    const csrf = await getCsrf();
    for (const item of items) {
      const addRes = await fetch(`${baseUrl}/cart/items`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `${buyerSidCookie}; ${csrf.csrfCookie}`,
          'X-CSRF-Token': csrf.csrfToken,
        },
        body: JSON.stringify(item),
      });
      expect(addRes.status).toBe(200);
    }

    const quoteRes = await fetch(`${baseUrl}/checkout/quotes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${buyerSidCookie}; ${csrf.csrfCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
        'Idempotency-Key': `q-${Date.now()}-${Math.random()}`,
      },
      body: JSON.stringify({}),
    });
    expect(quoteRes.status).toBe(201);
    const quote = (await quoteRes.json()) as { id: string; merchandiseSubtotalMinor: string };
    return { quote, csrf };
  }

  it('creates multi-vendor CheckoutGroup + VendorOrders, reserves stock, preserves snapshots, and enforces ownership/isolation', async () => {
    const seeded = await seedTwoVendorOffers({ stock1: 5, stock2: 4 });
    const buyer = await createActiveUser('buyer_mv');
    const otherBuyer = await createActiveUser('other_buyer');

    const { quote, csrf } = await addAndPrepareQuote(buyer.sidCookie, [
      { productOfferId: seeded.offer1.id, quantity: 2 },
      { productOfferId: seeded.offer2.id, quantity: 1 },
    ]);

    const convertRes = await fetch(`${baseUrl}/checkout/quotes/${quote.id}/convert`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${buyer.sidCookie}; ${csrf.csrfCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
        'Idempotency-Key': `ord-mv-${Date.now()}`,
      },
      body: JSON.stringify({}),
    });
    expect(convertRes.status).toBe(201);
    const groupBody = CheckoutGroupDetailSchema.parse(await convertRes.json());
    expect(groupBody.vendorOrderCount).toBe(2);
    expect(groupBody.merchandiseSubtotalMinor).toBe(quote.merchandiseSubtotalMinor);
    expect(groupBody.paymentStatus).toBe('UNPAID');
    expect(groupBody.paymentProcessed).toBe(false);

    // Verify DB reservedQuantity incremented, stockQuantity unchanged
    const [o1, o2] = await Promise.all([
      prisma.productOffer.findUniqueOrThrow({ where: { id: seeded.offer1.id } }),
      prisma.productOffer.findUniqueOrThrow({ where: { id: seeded.offer2.id } }),
    ]);
    expect(o1.stockQuantity).toBe(5);
    expect(o1.reservedQuantity).toBe(2);
    expect(o2.stockQuantity).toBe(4);
    expect(o2.reservedQuantity).toBe(1);

    // Verify quote marked CONVERTED
    const dbQuote = await prisma.checkoutQuote.findUniqueOrThrow({ where: { id: quote.id } });
    expect(dbQuote.status).toBe(CheckoutQuoteStatus.CONVERTED);

    // Verify snapshot immutability when live offer price changes
    await prisma.productOffer.update({
      where: { id: seeded.offer1.id },
      data: { priceMinor: 999999n },
    });

    const getGroupRes = await fetch(`${baseUrl}/orders/groups/${groupBody.id}`, {
      headers: { Cookie: buyer.sidCookie },
    });
    expect(getGroupRes.status).toBe(200);
    const fetchedGroup = CheckoutGroupDetailSchema.parse(await getGroupRes.json());
    const alphaVo = fetchedGroup.vendorOrders.find((v) => v.shopId === seeded.shop1.id)!;
    expect(alphaVo.items[0].unitPriceMinor).toBe('100000');

    // Buyer list & single vendorOrder retrieval
    const listRes = await fetch(`${baseUrl}/orders`, {
      headers: { Cookie: buyer.sidCookie },
    });
    expect(listRes.status).toBe(200);
    const listBody = CheckoutGroupListResponseSchema.parse(await listRes.json());
    expect(listBody.total).toBe(1);

    const voRes = await fetch(`${baseUrl}/orders/${alphaVo.id}`, {
      headers: { Cookie: buyer.sidCookie },
    });
    expect(voRes.status).toBe(200);
    BuyerVendorOrderResponseSchema.parse(await voRes.json());

    // Cross-buyer access rejected (404)
    const crossBuyerRes = await fetch(`${baseUrl}/orders/groups/${groupBody.id}`, {
      headers: { Cookie: otherBuyer.sidCookie },
    });
    expect(crossBuyerRes.status).toBe(404);

    // Cross-vendor isolation: v1 only sees shop1's VendorOrder
    const v1OrdersRes = await fetch(`${baseUrl}/vendors/me/orders`, {
      headers: { Cookie: seeded.v1.sidCookie },
    });
    expect(v1OrdersRes.status).toBe(200);
    const v1Orders = VendorPortalOrderListResponseSchema.parse(await v1OrdersRes.json());
    expect(v1Orders.data).toHaveLength(1);
    expect(v1Orders.data[0].shopId).toBe(seeded.shop1.id);
  });

  it('rolls back atomically if one vendor offer has insufficient stock during conversion', async () => {
    const seeded = await seedTwoVendorOffers({ stock1: 5, stock2: 2 });
    const buyer = await createActiveUser('buyer_atomic');

    const { quote, csrf } = await addAndPrepareQuote(buyer.sidCookie, [
      { productOfferId: seeded.offer1.id, quantity: 2 },
      { productOfferId: seeded.offer2.id, quantity: 2 },
    ]);

    // Reduce stock2 to 1 before conversion
    await prisma.productOffer.update({
      where: { id: seeded.offer2.id },
      data: { stockQuantity: 1 },
    });

    const convertRes = await fetch(`${baseUrl}/checkout/quotes/${quote.id}/convert`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${buyer.sidCookie}; ${csrf.csrfCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
      },
      body: JSON.stringify({}),
    });
    expect(convertRes.status).toBe(409);

    // Neither offer1 nor offer2 should have reservedQuantity > 0, and no CheckoutGroup exists
    const [o1, o2, groupsCount] = await Promise.all([
      prisma.productOffer.findUniqueOrThrow({ where: { id: seeded.offer1.id } }),
      prisma.productOffer.findUniqueOrThrow({ where: { id: seeded.offer2.id } }),
      prisma.checkoutGroup.count({ where: { sourceQuoteId: quote.id } }),
    ]);
    expect(o1.reservedQuantity).toBe(0);
    expect(o2.reservedQuantity).toBe(0);
    expect(groupsCount).toBe(0);
  });

  it('prevents overselling under concurrent buyers competing for the final units', async () => {
    const seeded = await seedTwoVendorOffers({ stock1: 2, stock2: 5 });
    const buyerA = await createActiveUser('buyer_conc_a');
    const buyerB = await createActiveUser('buyer_conc_b');

    const prepA = await addAndPrepareQuote(buyerA.sidCookie, [
      { productOfferId: seeded.offer1.id, quantity: 2 },
    ]);
    const prepB = await addAndPrepareQuote(buyerB.sidCookie, [
      { productOfferId: seeded.offer1.id, quantity: 2 },
    ]);

    const [resA, resB] = await Promise.all([
      fetch(`${baseUrl}/checkout/quotes/${prepA.quote.id}/convert`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `${buyerA.sidCookie}; ${prepA.csrf.csrfCookie}`,
          'X-CSRF-Token': prepA.csrf.csrfToken,
        },
        body: JSON.stringify({}),
      }),
      fetch(`${baseUrl}/checkout/quotes/${prepB.quote.id}/convert`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `${buyerB.sidCookie}; ${prepB.csrf.csrfCookie}`,
          'X-CSRF-Token': prepB.csrf.csrfToken,
        },
        body: JSON.stringify({}),
      }),
    ]);

    const statuses = [resA.status, resB.status].sort();
    expect(statuses).toEqual([201, 409]);

    const offer1After = await prisma.productOffer.findUniqueOrThrow({
      where: { id: seeded.offer1.id },
    });
    expect(offer1After.reservedQuantity).toBe(2);
    expect(offer1After.reservedQuantity).toBeLessThanOrEqual(offer1After.stockQuantity);
  });

  it('enforces quote conversion uniqueness under concurrent requests with different idempotency keys and supports idempotent retry', async () => {
    const seeded = await seedTwoVendorOffers({ stock1: 5, stock2: 5 });
    const buyer = await createActiveUser('buyer_idem');
    const { quote, csrf } = await addAndPrepareQuote(buyer.sidCookie, [
      { productOfferId: seeded.offer1.id, quantity: 1 },
    ]);

    const [r1, r2] = await Promise.all([
      fetch(`${baseUrl}/checkout/quotes/${quote.id}/convert`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `${buyer.sidCookie}; ${csrf.csrfCookie}`,
          'X-CSRF-Token': csrf.csrfToken,
          'Idempotency-Key': 'key-alpha',
        },
        body: JSON.stringify({}),
      }),
      fetch(`${baseUrl}/checkout/quotes/${quote.id}/convert`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `${buyer.sidCookie}; ${csrf.csrfCookie}`,
          'X-CSRF-Token': csrf.csrfToken,
          'Idempotency-Key': 'key-beta',
        },
        body: JSON.stringify({}),
      }),
    ]);

    expect([r1.status, r2.status].sort()).toEqual([201, 409]);
    const winningKey = r1.status === 201 ? 'key-alpha' : 'key-beta';

    // Retry with the winning idempotency key returns identical CheckoutGroup
    const retryRes = await fetch(`${baseUrl}/checkout/quotes/${quote.id}/convert`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${buyer.sidCookie}; ${csrf.csrfCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
        'Idempotency-Key': winningKey,
      },
      body: JSON.stringify({}),
    });
    expect(retryRes.status).toBe(201);
    const groupsCount = await prisma.checkoutGroup.count({
      where: { sourceQuoteId: quote.id },
    });
    expect(groupsCount).toBe(1);
  });

  it('releases inventory exactly once on cancellation and on expiration, and reconciles discrepancies', async () => {
    const seeded = await seedTwoVendorOffers({ stock1: 5, stock2: 5 });
    const buyer = await createActiveUser('buyer_cancel_exp');
    const { quote, csrf } = await addAndPrepareQuote(buyer.sidCookie, [
      { productOfferId: seeded.offer1.id, quantity: 2 },
      { productOfferId: seeded.offer2.id, quantity: 3 },
    ]);

    const convertRes = await fetch(`${baseUrl}/checkout/quotes/${quote.id}/convert`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${buyer.sidCookie}; ${csrf.csrfCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
      },
      body: JSON.stringify({}),
    });
    expect(convertRes.status).toBe(201);
    const group = CheckoutGroupDetailSchema.parse(await convertRes.json());
    const vo1 = group.vendorOrders.find((v) => v.shopId === seeded.shop1.id)!;
    const vo2 = group.vendorOrders.find((v) => v.shopId === seeded.shop2.id)!;

    // Cancel vo1 twice -> offer1 reservedQuantity drops 2 -> 0, never negative
    const c1 = await fetch(`${baseUrl}/orders/${vo1.id}/cancel`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${buyer.sidCookie}; ${csrf.csrfCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
      },
      body: JSON.stringify({ reason: 'Changed mind' }),
    });
    expect(c1.status).toBe(200);
    const c2 = await fetch(`${baseUrl}/orders/${vo1.id}/cancel`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${buyer.sidCookie}; ${csrf.csrfCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
      },
      body: JSON.stringify({ reason: 'Changed mind' }),
    });
    expect(c2.status).toBe(200);

    const o1AfterCancel = await prisma.productOffer.findUniqueOrThrow({
      where: { id: seeded.offer1.id },
    });
    expect(o1AfterCancel.reservedQuantity).toBe(0);

    // Expire vo2's reservation via ReservationExpirationService (run twice -> idempotent)
    await prisma.inventoryReservation.updateMany({
      where: { vendorOrderId: vo2.id },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });
    const exp1 = await expirationService.expireDueReservations({
      checkoutGroupId: group.id,
    });
    expect(exp1.expiredReservationCount).toBe(1);
    expect(exp1.expiredVendorOrderCount).toBe(1);

    const exp2 = await expirationService.expireDueReservations({
      checkoutGroupId: group.id,
    });
    expect(exp2.expiredReservationCount).toBe(0);

    const o2AfterExp = await prisma.productOffer.findUniqueOrThrow({
      where: { id: seeded.offer2.id },
    });
    expect(o2AfterExp.reservedQuantity).toBe(0);

    const vo2Db = await prisma.vendorOrder.findUniqueOrThrow({ where: { id: vo2.id } });
    expect(vo2Db.status).toBe(VendorOrderStatus.EXPIRED);

    // Reconcile check: inject a drift and verify safe deterministic correction
    await prisma.productOffer.update({
      where: { id: seeded.offer2.id },
      data: { reservedQuantity: 2 },
    });
    const rec = await inventoryService.reconcileReservedQuantities(buyer.user.id);
    expect(rec.discrepanciesFound).toBeGreaterThanOrEqual(1);
    expect(rec.correctedCount).toBeGreaterThanOrEqual(1);
    const o2Reconciled = await prisma.productOffer.findUniqueOrThrow({
      where: { id: seeded.offer2.id },
    });
    expect(o2Reconciled.reservedQuantity).toBe(0);

    // Verify PostgreSQL CHECK constraint rejects reservedQuantity > stockQuantity
    await expect(
      prisma.$executeRaw`UPDATE "ProductOffer" SET "reservedQuantity" = "stockQuantity" + 1 WHERE "id" = ${seeded.offer1.id}`,
    ).rejects.toThrow();
  });
});

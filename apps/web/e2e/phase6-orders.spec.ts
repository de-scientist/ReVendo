import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import {
  BrandStatus,
  CategoryStatus,
  CheckoutGroupStatus,
  CommissionRuleScope,
  PrismaClient,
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
import * as argon2 from 'argon2';

function loadDatabaseUrl(): string | undefined {
  if (process.env.DATABASE_URL) {
    return process.env.DATABASE_URL;
  }
  const envPath = path.resolve(__dirname, '../../../.env');
  if (!fs.existsSync(envPath)) {
    return undefined;
  }
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const match = /^DATABASE_URL=(.+)$/.exec(line.trim());
    if (match) {
      const value = match[1].replace(/^["']|["']$/g, '');
      process.env.DATABASE_URL = value;
      return value;
    }
  }
  return undefined;
}

test.describe('ReVendo Phase 6.4 Multi-Vendor Checkout & Orders E2E', () => {
  test('Journeys 1-5: Multi-vendor order creation, contention, cancellation, expiration, and isolation', async ({
    page,
    browser,
    request,
  }) => {
    const dbUrl = loadDatabaseUrl();
    let apiReady = false;
    try {
      const health = await request.get('/api/v1/health/ready');
      apiReady = health.ok();
    } catch {
      apiReady = false;
    }

    expect(apiReady, 'API server must be running at /api/v1/health/ready for Phase 6.4 E2E').toBe(
      true,
    );
    expect(dbUrl, 'DATABASE_URL must be configured for Phase 6.4 E2E').toBeTruthy();

    const prisma = new PrismaClient();
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const buyerEmail = `e2e_ord_buyer1_${suffix}@revendo.ke`;
    const buyer2Email = `e2e_ord_buyer2_${suffix}@revendo.ke`;
    const vendor1Email = `e2e_ord_v1_${suffix}@revendo.ke`;
    const vendor2Email = `e2e_ord_v2_${suffix}@revendo.ke`;
    const password = 'OrderE2ePass123!';

    const userIds: string[] = [];
    const sellerIds: string[] = [];
    const shopIds: string[] = [];
    let brandId = '';
    let categoryId = '';
    let productId = '';
    const offerIds: string[] = [];

    try {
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
      const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
      const [buyer1, buyer2, v1, v2] = await Promise.all([
        prisma.user.create({
          data: {
            email: buyerEmail,
            passwordHash,
            displayName: `Order Buyer 1 ${suffix}`,
            role: UserRole.USER,
            status: UserStatus.ACTIVE,
            emailVerifiedAt: new Date(),
          },
        }),
        prisma.user.create({
          data: {
            email: buyer2Email,
            passwordHash,
            displayName: `Order Buyer 2 ${suffix}`,
            role: UserRole.USER,
            status: UserStatus.ACTIVE,
            emailVerifiedAt: new Date(),
          },
        }),
        prisma.user.create({
          data: {
            email: vendor1Email,
            passwordHash,
            displayName: `Order Vendor 1 ${suffix}`,
            role: UserRole.USER,
            status: UserStatus.ACTIVE,
            emailVerifiedAt: new Date(),
          },
        }),
        prisma.user.create({
          data: {
            email: vendor2Email,
            passwordHash,
            displayName: `Order Vendor 2 ${suffix}`,
            role: UserRole.USER,
            status: UserStatus.ACTIVE,
            emailVerifiedAt: new Date(),
          },
        }),
      ]);
      userIds.push(buyer1.id, buyer2.id, v1.id, v2.id);

      const [sp1, sp2] = await Promise.all([
        prisma.sellerProfile.create({
          data: { userId: v1.id, shopName: `Alpha E2E ${suffix}`, status: SellerStatus.APPROVED },
        }),
        prisma.sellerProfile.create({
          data: { userId: v2.id, shopName: `Beta E2E ${suffix}`, status: SellerStatus.APPROVED },
        }),
      ]);
      sellerIds.push(sp1.id, sp2.id);

      const [shop1, shop2] = await Promise.all([
        prisma.shop.create({
          data: {
            sellerProfileId: sp1.id,
            name: `Alpha Shop ${suffix}`,
            slug: `alpha-ord-${suffix}`,
            county: 'Nairobi',
            town: 'Nairobi',
            status: ShopStatus.ACTIVE,
          },
        }),
        prisma.shop.create({
          data: {
            sellerProfileId: sp2.id,
            name: `Beta Shop ${suffix}`,
            slug: `beta-ord-${suffix}`,
            county: 'Mombasa',
            town: 'Mombasa',
            status: ShopStatus.ACTIVE,
          },
        }),
      ]);
      shopIds.push(shop1.id, shop2.id);

      const brand = await prisma.brand.create({
        data: {
          name: `BrandOrd ${suffix}`,
          normalizedName: `brandord-${suffix}`,
          slug: `brandord-${suffix}`,
          status: BrandStatus.ACTIVE,
        },
      });
      brandId = brand.id;

      const category = await prisma.category.create({
        data: {
          name: `CatOrd ${suffix}`,
          slug: `catord-${suffix}`,
          status: CategoryStatus.ACTIVE,
        },
      });
      categoryId = category.id;

      const product = await prisma.product.create({
        data: {
          name: `ProBook E2E ${suffix}`,
          slug: `probook-e2e-${suffix}`,
          description: 'Business laptop',
          brandId: brand.id,
          model: `PB-${suffix}`,
          normalizedModel: `pb-${suffix}`,
          categoryId: category.id,
          status: ProductStatus.ACTIVE,
        },
      });
      productId = product.id;

      const [offer1, offer2] = await Promise.all([
        prisma.productOffer.create({
          data: {
            sellerProfileId: sp1.id,
            shopId: shop1.id,
            productId: product.id,
            vendorSku: `E2E-O1-${suffix}`,
            priceMinor: 100000n,
            currency: 'KES',
            stockQuantity: 3,
            reservedQuantity: 0,
            condition: ProductOfferCondition.NEW,
            status: ProductOfferStatus.ACTIVE,
            warrantyType: WarrantyType.MANUFACTURER,
            warrantyDurationMonths: 12,
            returnPolicyType: ReturnPolicyType.ACCEPTED,
            returnWindowDays: 7,
          },
        }),
        prisma.productOffer.create({
          data: {
            sellerProfileId: sp2.id,
            shopId: shop2.id,
            productId: product.id,
            vendorSku: `E2E-O2-${suffix}`,
            priceMinor: 150000n,
            currency: 'KES',
            stockQuantity: 2,
            reservedQuantity: 0,
            condition: ProductOfferCondition.REFURBISHED,
            status: ProductOfferStatus.ACTIVE,
            warrantyType: WarrantyType.SELLER,
            warrantyDurationMonths: 6,
            returnPolicyType: ReturnPolicyType.ACCEPTED,
            returnWindowDays: 7,
          },
        }),
      ]);
      offerIds.push(offer1.id, offer2.id);

      // Journey 1: Buyer 1 logs in, adds items from 2 shops, prepares quote, converts to unpaid order
      await page.goto('/login');
      await page.getByLabel('Email').fill(buyerEmail);
      await page.getByLabel('Password').fill(password);
      await page.getByRole('button', { name: 'Sign in' }).click();
      await expect(page).not.toHaveURL(/\/login/);

      const csrfRes = await page.request.get('/api/v1/auth/csrf');
      const { csrfToken } = (await csrfRes.json()) as { csrfToken: string };

      await page.request.post('/api/v1/cart/items', {
        headers: { 'X-CSRF-Token': csrfToken },
        data: { productOfferId: offer1.id, quantity: 1 },
      });
      await page.request.post('/api/v1/cart/items', {
        headers: { 'X-CSRF-Token': csrfToken },
        data: { productOfferId: offer2.id, quantity: 2 },
      });

      await page.goto('/checkout');
      await page.getByRole('button', { name: 'Prepare Pricing Quote' }).click();
      await expect(page.getByText(/Authoritative pricing quote/i)).toBeVisible();

      await page.getByRole('button', { name: 'Place Unpaid Order & Reserve Inventory' }).click();
      await expect(page).toHaveURL(/\/orders\/[a-z0-9]+$/i);

      const groupId = page.url().split('/').pop()!;
      await expect(page.getByText(/Payment has not been processed\./i)).toBeVisible();
      await expect(page.getByText(new RegExp(shop1.name))).toBeVisible();
      await expect(page.getByText(new RegExp(shop2.name))).toBeVisible();
      await expect(page.getByText('KSh 4,000.00', { exact: true })).toBeVisible();

      // Verify inventory reserved
      const [o1AfterOrder, o2AfterOrder] = await Promise.all([
        prisma.productOffer.findUniqueOrThrow({ where: { id: offer1.id } }),
        prisma.productOffer.findUniqueOrThrow({ where: { id: offer2.id } }),
      ]);
      expect(o1AfterOrder.reservedQuantity).toBe(1);
      expect(o2AfterOrder.reservedQuantity).toBe(2);

      // Journey 2: Concurrent contention for remaining 2 units of offer1 (3 - 1 = 2 available)
      const ctx2 = await browser.newContext();
      const page2 = await ctx2.newPage();
      await page2.goto('/login');
      await page2.getByLabel('Email').fill(buyer2Email);
      await page2.getByLabel('Password').fill(password);
      await page2.getByRole('button', { name: 'Sign in' }).click();
      await expect(page2).not.toHaveURL(/\/login/);

      const csrf2Res = await page2.request.get('/api/v1/auth/csrf');
      const { csrfToken: csrf2 } = (await csrf2Res.json()) as { csrfToken: string };
      await page2.request.post('/api/v1/cart/items', {
        headers: { 'X-CSRF-Token': csrf2 },
        data: { productOfferId: offer1.id, quantity: 2 },
      });
      const q2Res = await page2.request.post('/api/v1/checkout/quotes', {
        headers: { 'X-CSRF-Token': csrf2, 'Idempotency-Key': `e2e-q2-${suffix}` },
        data: {},
      });
      const q2 = (await q2Res.json()) as { id: string };

      // Buyer 1 also prepares a quote for 2 units of offer1 (refresh CSRF after UI navigation)
      const freshCsrf1Res = await page.request.get('/api/v1/auth/csrf');
      const { csrfToken: freshCsrf1 } = (await freshCsrf1Res.json()) as { csrfToken: string };
      const add1bRes = await page.request.post('/api/v1/cart/items', {
        headers: { 'X-CSRF-Token': freshCsrf1 },
        data: { productOfferId: offer1.id, quantity: 2 },
      });
      expect(add1bRes.status()).toBe(200);
      const q1bRes = await page.request.post('/api/v1/checkout/quotes', {
        headers: { 'X-CSRF-Token': freshCsrf1, 'Idempotency-Key': `e2e-q1b-${suffix}` },
        data: {},
      });
      expect(q1bRes.status()).toBe(201);
      const q1b = (await q1bRes.json()) as { id: string };

      const [conv1, conv2] = await Promise.all([
        page.request.post(`/api/v1/checkout/quotes/${q1b.id}/convert`, {
          headers: { 'X-CSRF-Token': freshCsrf1 },
          data: {},
        }),
        page2.request.post(`/api/v1/checkout/quotes/${q2.id}/convert`, {
          headers: { 'X-CSRF-Token': csrf2 },
          data: {},
        }),
      ]);
      expect([conv1.status(), conv2.status()].sort()).toEqual([201, 409]);

      const o1Contended = await prisma.productOffer.findUniqueOrThrow({ where: { id: offer1.id } });
      expect(o1Contended.reservedQuantity).toBe(3);

      // Journey 5: Cross-buyer ownership check
      const crossRead = await page2.request.get(`/api/v1/orders/groups/${groupId}`);
      expect(crossRead.status()).toBe(404);
      const crossCancel = await page2.request.post(`/api/v1/orders/groups/${groupId}/cancel`, {
        headers: { 'X-CSRF-Token': csrf2 },
        data: {},
      });
      expect(crossCancel.status()).toBe(404);

      // Journey 3: Buyer 1 cancels the first CheckoutGroup via UI & retries via API
      await page.goto(`/orders/${groupId}`);
      await page.getByRole('button', { name: 'Cancel Entire Order Group' }).click();
      await page.getByRole('button', { name: 'Confirm Cancellation' }).click();
      await expect(page.getByText(/cancelled and reserved inventory released/i)).toBeVisible();

      // Retry cancellation via API -> idempotent, stock not double-released
      const retryCsrfRes = await page.request.get('/api/v1/auth/csrf');
      const { csrfToken: retryCsrf } = (await retryCsrfRes.json()) as { csrfToken: string };
      const retryCancel = await page.request.post(`/api/v1/orders/groups/${groupId}/cancel`, {
        headers: { 'X-CSRF-Token': retryCsrf },
        data: {},
      });
      expect(retryCancel.status()).toBe(200);

      const o2AfterCancel = await prisma.productOffer.findUniqueOrThrow({ where: { id: offer2.id } });
      expect(o2AfterCancel.reservedQuantity).toBe(0);

      // Journey 4: Reservation expiration on the winning contended order
      const winningGroupId =
        conv1.status() === 201
          ? ((await conv1.json()) as { id: string }).id
          : ((await conv2.json()) as { id: string }).id;

      await prisma.checkoutGroup.update({
        where: { id: winningGroupId },
        data: { reservationExpiresAt: new Date(Date.now() - 60_000) },
      });
      await prisma.inventoryReservation.updateMany({
        where: { checkoutGroupId: winningGroupId },
        data: { expiresAt: new Date(Date.now() - 60_000) },
      });

      const activeReader = conv1.status() === 201 ? page : page2;
      const expiredGet = await activeReader.request.get(`/api/v1/orders/groups/${winningGroupId}`);
      expect(expiredGet.status()).toBe(200);
      const expiredBody = (await expiredGet.json()) as { status: CheckoutGroupStatus };
      expect(expiredBody.status).toBe(CheckoutGroupStatus.EXPIRED);

      // Retry read -> still EXPIRED, reservedQuantity is 0
      const expiredGet2 = await activeReader.request.get(`/api/v1/orders/groups/${winningGroupId}`);
      expect(expiredGet2.status()).toBe(200);

      const o1AfterExpiry = await prisma.productOffer.findUniqueOrThrow({ where: { id: offer1.id } });
      expect(o1AfterExpiry.reservedQuantity).toBe(0);

      // Journey 5b: Vendor 1 portal isolation check
      const ctxV1 = await browser.newContext();
      const pageV1 = await ctxV1.newPage();
      await pageV1.goto('/login');
      await pageV1.getByLabel('Email').fill(vendor1Email);
      await pageV1.getByLabel('Password').fill(password);
      await pageV1.getByRole('button', { name: 'Sign in' }).click();
      await expect(pageV1).not.toHaveURL(/\/login/);

      await pageV1.goto('/vendor/orders');
      await expect(pageV1.getByRole('heading', { name: /Vendor Orders & Fulfillment/i })).toBeVisible();
      // Vendor 1 sees their own order item SKU, never Vendor 2's SKU
      await expect(pageV1.getByText(new RegExp(`E2E-O1-${suffix}`)).first()).toBeVisible();
      await expect(pageV1.getByText(new RegExp(`E2E-O2-${suffix}`))).toHaveCount(0);

      await ctxV1.close();
      await ctx2.close();
    } finally {
      // Cleanup in FK-safe order
      const groups = await prisma.checkoutGroup.findMany({
        where: { buyerUserId: { in: userIds } },
        select: { id: true },
      });
      const groupIds = groups.map((g) => g.id);
      if (groupIds.length > 0) {
        const vos = await prisma.vendorOrder.findMany({
          where: { checkoutGroupId: { in: groupIds } },
          select: { id: true },
        });
        const voIds = vos.map((v) => v.id);
        await prisma.inventoryReservation.deleteMany({
          where: { checkoutGroupId: { in: groupIds } },
        });
        if (voIds.length > 0) {
          await prisma.orderCommissionSnapshot.deleteMany({
            where: { vendorOrderId: { in: voIds } },
          });
          await prisma.orderItem.deleteMany({ where: { vendorOrderId: { in: voIds } } });
          await prisma.orderStatusHistory.deleteMany({ where: { vendorOrderId: { in: voIds } } });
          await prisma.vendorOrder.deleteMany({ where: { id: { in: voIds } } });
        }
        await prisma.checkoutGroupStatusHistory.deleteMany({
          where: { checkoutGroupId: { in: groupIds } },
        });
        await prisma.checkoutGroup.deleteMany({ where: { id: { in: groupIds } } });
      }
      await prisma.checkoutQuote.deleteMany({ where: { buyerUserId: { in: userIds } } });
      await prisma.idempotencyKey.deleteMany({ where: { ownerId: { in: userIds } } });
      const carts = await prisma.cart.findMany({
        where: { userId: { in: userIds } },
        select: { id: true },
      });
      if (carts.length > 0) {
        await prisma.cartItem.deleteMany({ where: { cartId: { in: carts.map((c) => c.id) } } });
        await prisma.cart.deleteMany({ where: { id: { in: carts.map((c) => c.id) } } });
      }
      if (offerIds.length > 0) {
        await prisma.productOffer.deleteMany({ where: { id: { in: offerIds } } });
      }
      if (productId) {
        await prisma.product.deleteMany({ where: { id: productId } });
      }
      if (brandId) {
        await prisma.brand.deleteMany({ where: { id: brandId } });
      }
      if (categoryId) {
        await prisma.category.deleteMany({ where: { id: categoryId } });
      }
      if (shopIds.length > 0) {
        await prisma.shop.deleteMany({ where: { id: { in: shopIds } } });
      }
      if (sellerIds.length > 0) {
        await prisma.sellerProfile.deleteMany({ where: { id: { in: sellerIds } } });
      }
      await prisma.auditLog.deleteMany({ where: { actorId: { in: userIds } } });
      await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      await prisma.$disconnect();
    }
  });
});

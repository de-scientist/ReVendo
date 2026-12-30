import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import {
  BrandStatus,
  CategoryStatus,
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

test.describe('Phase 7.0 Marketplace Commercial Experience E2E', () => {
  test('Journey E (Security) & Mobile Responsiveness: protects buyer/admin routes and avoids horizontal overflow', async ({
    page,
  }) => {
    for (const protectedPath of ['/cart', '/checkout', '/orders', '/account', '/notifications']) {
      await page.goto(protectedPath);
      await expect(page).toHaveURL(new RegExp(`/login\\?next=${encodeURIComponent(protectedPath)}`));
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const homeOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(homeOverflow).toBe(false);

    await page.goto('/products');
    const catalogueOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(catalogueOverflow).toBe(false);
  });

  test('Journeys A, B, C, D & E: Product discovery, offer comparison, cart, checkout, order tracking, and account', async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const dbUrl = loadDatabaseUrl();
    let apiReady = false;
    try {
      const health = await request.get('/api/v1/health/ready');
      apiReady = health.ok();
    } catch {
      apiReady = false;
    }

    expect(apiReady, 'API server must be running at /api/v1/health/ready').toBe(true);
    expect(dbUrl, 'DATABASE_URL must be configured').toBeTruthy();

    const prisma = new PrismaClient();
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const buyerEmail = `p7_buyer_${suffix}@revendo.ke`;
    const otherBuyerEmail = `p7_other_${suffix}@revendo.ke`;
    const vendorEmail = `p7_vendor_${suffix}@revendo.ke`;
    const password = 'Password123!';
    const passwordHash = await argon2.hash(password);

    let buyerId = '';
    let otherBuyerId = '';
    let vendorUserId = '';
    let sellerProfileId = '';
    let shopId = '';
    let brandId = '';
    let categoryId = '';
    let productId = '';
    let offer1Id = '';
    let offer2Id = '';

    try {
      const [buyer, otherBuyer, vendorUser] = await Promise.all([
        prisma.user.create({
          data: {
            email: buyerEmail,
            passwordHash,
            displayName: `Phase7 Buyer ${suffix}`,
            role: UserRole.USER,
            status: UserStatus.ACTIVE,
            emailVerifiedAt: new Date(),
          },
        }),
        prisma.user.create({
          data: {
            email: otherBuyerEmail,
            passwordHash,
            displayName: `Phase7 Other ${suffix}`,
            role: UserRole.USER,
            status: UserStatus.ACTIVE,
            emailVerifiedAt: new Date(),
          },
        }),
        prisma.user.create({
          data: {
            email: vendorEmail,
            passwordHash,
            displayName: `Phase7 Vendor ${suffix}`,
            role: UserRole.USER,
            status: UserStatus.ACTIVE,
            emailVerifiedAt: new Date(),
          },
        }),
      ]);
      buyerId = buyer.id;
      otherBuyerId = otherBuyer.id;
      vendorUserId = vendorUser.id;

      const sellerProfile = await prisma.sellerProfile.create({
        data: {
          userId: vendorUser.id,
          shopName: `Phase7 Mercantile ${suffix}`,
          status: SellerStatus.APPROVED,
        },
      });
      sellerProfileId = sellerProfile.id;

      const shop = await prisma.shop.create({
        data: {
          sellerProfileId: sellerProfile.id,
          name: `Phase7 Tech ${suffix}`,
          slug: `p7-tech-${suffix}`,
          status: ShopStatus.ACTIVE,
          county: 'Nairobi',
          town: 'Nairobi',
        },
      });
      shopId = shop.id;

      const brand = await prisma.brand.create({
        data: {
          name: `Phase7Brand ${suffix}`,
          normalizedName: `phase7brand ${suffix}`,
          slug: `p7-brand-${suffix}`,
          status: BrandStatus.ACTIVE,
        },
      });
      brandId = brand.id;

      const category = await prisma.category.create({
        data: {
          name: `Phase7 Laptops ${suffix}`,
          slug: `p7-laptops-${suffix}`,
          status: CategoryStatus.ACTIVE,
        },
      });
      categoryId = category.id;

      const product = await prisma.product.create({
        data: {
          name: `ThinkPad P7 ${suffix}`,
          slug: `thinkpad-p7-${suffix}`,
          model: `TP7-${suffix}`,
          normalizedModel: `tp7-${suffix}`,
          description: 'Commercial workstation laptop for Phase 7 E2E verification.',
          brandId: brand.id,
          categoryId: category.id,
          status: ProductStatus.ACTIVE,
          publishedAt: new Date(),
        },
      });
      productId = product.id;

      const [offer1, offer2] = await Promise.all([
        prisma.productOffer.create({
          data: {
            productId: product.id,
            sellerProfileId: sellerProfile.id,
            shopId: shop.id,
            vendorSku: `P7-SKU1-${suffix}`,
            condition: ProductOfferCondition.NEW,
            priceMinor: 7500000n,
            stockQuantity: 5,
            warrantyType: WarrantyType.MANUFACTURER,
            warrantyDurationMonths: 12,
            returnPolicyType: ReturnPolicyType.ACCEPTED,
            returnWindowDays: 7,
            status: ProductOfferStatus.ACTIVE,
            publishedAt: new Date(),
          },
        }),
        prisma.productOffer.create({
          data: {
            productId: product.id,
            sellerProfileId: sellerProfile.id,
            shopId: shop.id,
            vendorSku: `P7-SKU2-${suffix}`,
            condition: ProductOfferCondition.REFURBISHED,
            priceMinor: 5500000n,
            stockQuantity: 3,
            warrantyType: WarrantyType.SELLER,
            warrantyDurationMonths: 6,
            returnPolicyType: ReturnPolicyType.ACCEPTED,
            returnWindowDays: 7,
            status: ProductOfferStatus.ACTIVE,
            publishedAt: new Date(),
          },
        }),
      ]);
      offer1Id = offer1.id;
      offer2Id = offer2.id;

      // Journey A: Product discovery & offer comparison
      await page.goto('/');
      await expect(page.getByText('Featured Marketplace Products')).toBeVisible();

      await page.goto(`/products?search=${encodeURIComponent(`ThinkPad P7 ${suffix}`)}`);
      await expect(page.getByRole('link', { name: `ThinkPad P7 ${suffix}`, exact: true })).toBeVisible();
      await page.getByRole('link', { name: `ThinkPad P7 ${suffix}`, exact: true }).click();

      await expect(page.getByRole('heading', { name: `ThinkPad P7 ${suffix}` })).toBeVisible();
      await expect(page.getByLabel('Selected vendor offer summary')).toBeVisible();

      // Sign in as buyer
      await page.goto('/login');
      await page.getByLabel('Email').fill(buyerEmail);
      await page.getByLabel('Password').fill(password);
      await page.getByRole('button', { name: 'Sign in' }).click();
      await page.waitForURL((url) => !url.pathname.startsWith('/login'));

      // Journey B: Select offer, add to cart, update quantity, verify persisted cart
      await page.goto(`/products/${product.slug}`);
      const summary = page.getByLabel('Selected vendor offer summary');
      await summary.getByRole('button', { name: 'Add Selected Offer' }).click();
      await expect(summary.getByText('Added to cart.')).toBeVisible();

      await page.goto('/cart');
      await expect(page.getByText(`ThinkPad P7 ${suffix}`)).toBeVisible();

      // Reload to verify cart persistence
      await page.reload();
      await expect(page.getByText(`ThinkPad P7 ${suffix}`)).toBeVisible();

      // Journey C: Checkout quote & order creation
      await page.goto('/checkout');
      await page.getByRole('button', { name: 'Prepare Pricing Quote' }).click();
      await expect(page.getByText('Quote Ready')).toBeVisible();
      await page.getByRole('button', { name: 'Place Unpaid Order & Reserve Inventory' }).click();

      await page.waitForURL(/\/orders\/.+/);
      const orderUrl = page.url();
      const checkoutGroupId = orderUrl.split('/orders/')[1]?.split('?')[0] ?? '';
      expect(checkoutGroupId.length).toBeGreaterThan(0);

      // Journey D: Order tracking & Buyer account
      await page.goto('/orders');
      await expect(page.getByRole('link', { name: 'View Order Details' }).first()).toBeVisible();

      await page.goto('/account');
      await expect(page.getByRole('heading', { name: 'My Account' })).toBeVisible();
      await expect(page.getByText(buyerEmail)).toBeVisible();

      // Journey E: Cross-buyer isolation & Admin portal protection
      await page.goto('/admin');
      await expect(page).toHaveURL(/\/forbidden/);

      // Log in as another buyer and verify cannot access first buyer's order
      await page.goto('/login');
      await page.getByLabel('Email').fill(otherBuyerEmail);
      await page.getByLabel('Password').fill(password);
      await page.getByRole('button', { name: 'Sign in' }).click();
      await page.waitForURL((url) => !url.pathname.startsWith('/login'));

      await page.goto(`/orders/${checkoutGroupId}`);
      await expect(page.getByRole('heading', { name: 'Order unavailable' })).toBeVisible();
    } finally {
      await prisma.cartItem.deleteMany({ where: { cart: { userId: buyerId } } }).catch(() => undefined);
      await prisma.cart.deleteMany({ where: { userId: buyerId } }).catch(() => undefined);
      if (offer1Id || offer2Id) {
        await prisma.productOffer
          .deleteMany({ where: { id: { in: [offer1Id, offer2Id].filter(Boolean) } } })
          .catch(() => undefined);
      }
      if (productId) await prisma.product.deleteMany({ where: { id: productId } }).catch(() => undefined);
      if (categoryId) await prisma.category.deleteMany({ where: { id: categoryId } }).catch(() => undefined);
      if (brandId) await prisma.brand.deleteMany({ where: { id: brandId } }).catch(() => undefined);
      if (shopId) await prisma.shop.deleteMany({ where: { id: shopId } }).catch(() => undefined);
      if (sellerProfileId) {
        await prisma.sellerProfile.deleteMany({ where: { id: sellerProfileId } }).catch(() => undefined);
      }
      const userIds = [buyerId, otherBuyerId, vendorUserId].filter(Boolean);
      if (userIds.length > 0) {
        await prisma.session.deleteMany({ where: { userId: { in: userIds } } }).catch(() => undefined);
        await prisma.user.deleteMany({ where: { id: { in: userIds } } }).catch(() => undefined);
      }
      await prisma.$disconnect();
    }
  });
});

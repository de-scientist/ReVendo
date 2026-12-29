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

test.describe('ReVendo Phase 6.3 Checkout Preparation E2E', () => {
  test('1. Unauthenticated user visiting /checkout is redirected to login', async ({ page }) => {
    await page.goto('/checkout');
    await expect(page).toHaveURL(/\/login\?next=%2Fcheckout/);
  });

  test('2. Authenticated buyer prepares multi-vendor quote, verifies immutability on price change, and handles expiry/refresh', async ({
    page,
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

    expect(apiReady, 'API server must be running at /api/v1/health/ready for Phase 6.3 E2E').toBe(
      true,
    );
    expect(dbUrl, 'DATABASE_URL must be configured for Phase 6.3 E2E').toBeTruthy();

    const prisma = new PrismaClient();
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const buyerEmail = `e2e_co_buyer_${suffix}@revendo.ke`;
    const vendor1Email = `e2e_co_v1_${suffix}@revendo.ke`;
    const vendor2Email = `e2e_co_v2_${suffix}@revendo.ke`;
    const buyerPassword = 'BuyerE2ePass123!';

    let buyerId = '';
    const vendorUserIds: string[] = [];
    const sellerProfileIds: string[] = [];
    const shopIds: string[] = [];
    let brandId = '';
    let categoryId = '';
    let productId = '';
    const offerIds: string[] = [];

    try {
      const passwordHash = await argon2.hash(buyerPassword, { type: argon2.argon2id });

      const buyer = await prisma.user.create({
        data: {
          email: buyerEmail,
          passwordHash,
          displayName: `E2E Checkout Buyer ${suffix}`,
          role: UserRole.USER,
          status: UserStatus.ACTIVE,
          emailVerifiedAt: new Date(),
        },
      });
      buyerId = buyer.id;

      const brand = await prisma.brand.create({
        data: {
          name: `E2E Brand ${suffix}`,
          normalizedName: `e2e brand ${suffix}`,
          slug: `e2e-co-brand-${suffix}`,
          status: BrandStatus.ACTIVE,
        },
      });
      brandId = brand.id;

      const category = await prisma.category.create({
        data: {
          name: `E2E Category ${suffix}`,
          slug: `e2e-co-category-${suffix}`,
          status: CategoryStatus.ACTIVE,
        },
      });
      categoryId = category.id;

      const product = await prisma.product.create({
        data: {
          name: `E2E ThinkPad ${suffix}`,
          slug: `e2e-co-thinkpad-${suffix}`,
          description: 'E2E checkout product',
          brandId: brand.id,
          model: `T14-${suffix}`,
          normalizedModel: `t14-${suffix}`,
          categoryId: category.id,
          status: ProductStatus.ACTIVE,
          publishedAt: new Date(),
        },
      });
      productId = product.id;

      for (const [idx, email] of [vendor1Email, vendor2Email].entries()) {
        const vUser = await prisma.user.create({
          data: {
            email,
            passwordHash,
            displayName: `E2E Vendor ${idx + 1} ${suffix}`,
            role: UserRole.USER,
            status: UserStatus.ACTIVE,
            emailVerifiedAt: new Date(),
          },
        });
        vendorUserIds.push(vUser.id);

        const sp = await prisma.sellerProfile.create({
          data: {
            userId: vUser.id,
            shopName: `E2E Shop ${idx + 1} ${suffix}`,
            status: SellerStatus.APPROVED,
          },
        });
        sellerProfileIds.push(sp.id);

        const shop = await prisma.shop.create({
          data: {
            sellerProfileId: sp.id,
            name: `E2E Shop ${idx + 1} ${suffix}`,
            slug: `e2e-co-shop-${idx + 1}-${suffix}`,
            county: 'Nairobi',
            town: 'Westlands',
            status: ShopStatus.ACTIVE,
            publishedAt: new Date(),
          },
        });
        shopIds.push(shop.id);

        const offer = await prisma.productOffer.create({
          data: {
            sellerProfileId: sp.id,
            shopId: shop.id,
            productId: product.id,
            vendorSku: `E2E-CO-${idx + 1}-${suffix}`,
            priceMinor: idx === 0 ? 100_000n : 150_000n,
            currency: 'KES',
            stockQuantity: 5,
            condition: ProductOfferCondition.NEW,
            status: ProductOfferStatus.ACTIVE,
            warrantyType: WarrantyType.MANUFACTURER,
            warrantyDurationMonths: 12,
            returnPolicyType: ReturnPolicyType.ACCEPTED,
            returnWindowDays: 7,
          },
        });
        offerIds.push(offer.id);
      }

      // 1. Login
      await page.goto('/login');
      await page.getByLabel('Email').fill(buyerEmail);
      await page.getByLabel('Password').fill(buyerPassword);
      await page.getByRole('button', { name: 'Sign In' }).click();
      await page.waitForURL((url) => !url.pathname.startsWith('/login'));

      // 2. Add both vendor offers from product detail page
      await page.goto(`/products/${product.slug}`);
      const addButtons = page.getByRole('button', { name: 'Add to Cart' });
      await expect(addButtons).toHaveCount(2);
      await addButtons.nth(0).click();
      await expect(page.getByText(/Added to cart/i).first()).toBeVisible();
      await addButtons.nth(1).click();
      await expect(page.getByText(/Added to cart/i).first()).toBeVisible();

      // 3. Validate cart and proceed to /checkout
      await page.goto('/cart');
      await page.getByRole('button', { name: 'Revalidate Cart' }).click();
      await page.getByRole('link', { name: 'Prepare Checkout Quote' }).click();
      await expect(page).toHaveURL(/\/checkout/);

      // 4. Prepare quote
      await page.getByRole('button', { name: 'Prepare Pricing Quote' }).click();
      await expect(page.getByText(/Quote QT-/)).toBeVisible();
      await expect(page.getByText(`E2E Shop 1 ${suffix}`)).toBeVisible();
      await expect(page.getByText(`E2E Shop 2 ${suffix}`)).toBeVisible();
      await expect(page.getByText('KSh 2,500.00', { exact: true })).toBeVisible();

      // 5. Mutate offer 1 price in DB, reload /checkout, verify historical quote snapshot is immutable
      await prisma.productOffer.update({
        where: { id: offerIds[0] },
        data: { priceMinor: 120_000n },
      });

      await page.reload();
      await expect(page.getByText('KSh 2,500.00', { exact: true })).toBeVisible();

      // 6. Refresh quote while price change is unacknowledged -> reports validation error
      await page.getByRole('button', { name: 'Refresh Quote' }).click();
      await expect(page.getByText(/must be valid and price-acknowledged/i)).toBeVisible();

      // 7. Acknowledge price in cart, return to /checkout, and refresh
      await page.goto('/cart');
      await page.getByRole('button', { name: 'Accept New Price' }).click();
      await expect(page.getByText('KSh 2,700.00', { exact: true })).toBeVisible();
      await page.getByRole('link', { name: 'Prepare Checkout Quote' }).click();

      // Mark previous quote expired in DB and verify expired notice + refresh
      const latestQuote = await prisma.checkoutQuote.findFirstOrThrow({
        where: { buyerUserId: buyerId },
        orderBy: { createdAt: 'desc' },
      });
      await prisma.checkoutQuote.update({
        where: { id: latestQuote.id },
        data: { expiresAt: new Date(Date.now() - 60_000) },
      });

      await page.reload();
      await expect(page.getByText(/Quote expired\. This quote is preserved/)).toBeVisible();
      await page.getByRole('button', { name: 'Refresh Quote' }).click();
      await expect(page.getByText('KSh 2,700.00', { exact: true })).toBeVisible();
    } finally {
      if (buyerId) {
        await prisma.checkoutQuote.deleteMany({ where: { buyerUserId: buyerId } });
        await prisma.idempotencyKey.deleteMany({ where: { ownerId: buyerId } });
        const carts = await prisma.cart.findMany({
          where: { userId: buyerId },
          select: { id: true },
        });
        const cartIds = carts.map((c) => c.id);
        if (cartIds.length > 0) {
          await prisma.cartItem.deleteMany({ where: { cartId: { in: cartIds } } });
          await prisma.cart.deleteMany({ where: { id: { in: cartIds } } });
        }
      }
      if (offerIds.length > 0) {
        await prisma.checkoutQuoteItem.deleteMany({ where: { productOfferId: { in: offerIds } } });
        await prisma.cartItem.deleteMany({ where: { productOfferId: { in: offerIds } } });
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
      if (sellerProfileIds.length > 0) {
        await prisma.sellerProfile.deleteMany({ where: { id: { in: sellerProfileIds } } });
      }
      const allUsers = [buyerId, ...vendorUserIds].filter(Boolean);
      if (allUsers.length > 0) {
        await prisma.auditLog.deleteMany({ where: { actorId: { in: allUsers } } });
        await prisma.session.deleteMany({ where: { userId: { in: allUsers } } });
        await prisma.user.deleteMany({ where: { id: { in: allUsers } } });
      }
      await prisma.$disconnect();
    }
  });
});

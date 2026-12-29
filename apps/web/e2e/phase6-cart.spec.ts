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

test.describe('ReVendo Phase 6.2 Cart Validation E2E', () => {
  test('1. Unauthenticated user visiting /cart is redirected to login', async ({ page }) => {
    await page.goto('/cart');
    await expect(page).toHaveURL(/\/login\?next=%2Fcart/);
  });

  test('2. Cart header link is present in site navigation without horizontal overflow on mobile', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/products');
    await expect(page.getByRole('link', { name: /Cart/ })).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow).toBe(false);
  });

  test('3. Authenticated buyer completes price change acknowledgement, stock reduction correction, and unavailable offer removal', async ({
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

    expect(apiReady, 'API server must be running at /api/v1/health/ready for Phase 6.2 E2E').toBe(
      true,
    );
    expect(dbUrl, 'DATABASE_URL must be configured for Phase 6.2 E2E').toBeTruthy();

    const prisma = new PrismaClient();
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const buyerEmail = `e2e_buyer_${suffix}@revendo.ke`;
    const vendorEmail = `e2e_vendor_${suffix}@revendo.ke`;
    const buyerPassword = 'BuyerE2ePass123!';

    let buyerId = '';
    let vendorUserId = '';
    let sellerProfileId = '';
    let shopId = '';
    let brandId = '';
    let categoryId = '';
    let productId = '';
    let offerId = '';

    try {
      const passwordHash = await argon2.hash(buyerPassword, { type: argon2.argon2id });

      const buyer = await prisma.user.create({
        data: {
          email: buyerEmail,
          passwordHash,
          displayName: `E2E Buyer ${suffix}`,
          role: UserRole.USER,
          status: UserStatus.ACTIVE,
          emailVerifiedAt: new Date(),
        },
      });
      buyerId = buyer.id;

      const vendorUser = await prisma.user.create({
        data: {
          email: vendorEmail,
          passwordHash,
          displayName: `E2E Vendor ${suffix}`,
          role: UserRole.USER,
          status: UserStatus.ACTIVE,
          emailVerifiedAt: new Date(),
        },
      });
      vendorUserId = vendorUser.id;

      const sellerProfile = await prisma.sellerProfile.create({
        data: {
          userId: vendorUser.id,
          shopName: `E2E Mercantile ${suffix}`,
          status: SellerStatus.APPROVED,
        },
      });
      sellerProfileId = sellerProfile.id;

      const shop = await prisma.shop.create({
        data: {
          sellerProfileId: sellerProfile.id,
          name: `E2E Shop ${suffix}`,
          slug: `e2e-shop-${suffix}`,
          county: 'Nairobi',
          town: 'Westlands',
          status: ShopStatus.ACTIVE,
        },
      });
      shopId = shop.id;

      const brand = await prisma.brand.create({
        data: {
          name: `E2E Brand ${suffix}`,
          normalizedName: `e2e-brand-${suffix}`,
          slug: `e2e-brand-${suffix}`,
          status: BrandStatus.ACTIVE,
        },
      });
      brandId = brand.id;

      const category = await prisma.category.create({
        data: {
          name: `E2E Category ${suffix}`,
          slug: `e2e-cat-${suffix}`,
          status: CategoryStatus.ACTIVE,
        },
      });
      categoryId = category.id;

      const product = await prisma.product.create({
        data: {
          name: `E2E ThinkPad ${suffix}`,
          slug: `e2e-thinkpad-${suffix}`,
          description: 'Enterprise ultrabook for ReVendo E2E testing.',
          model: `TP-${suffix}`,
          normalizedModel: `tp-${suffix}`,
          brandId: brand.id,
          categoryId: category.id,
          status: ProductStatus.ACTIVE,
        },
      });
      productId = product.id;

      const offer = await prisma.productOffer.create({
        data: {
          productId: product.id,
          shopId: shop.id,
          sellerProfileId: sellerProfile.id,
          vendorSku: `SKU-${suffix}`.toUpperCase(),
          condition: ProductOfferCondition.REFURBISHED,
          priceMinor: 10000000n,
          currency: 'KES',
          stockQuantity: 5,
          warrantyType: WarrantyType.SELLER,
          warrantyDurationMonths: 6,
          returnPolicyType: ReturnPolicyType.ACCEPTED,
          returnWindowDays: 7,
          status: ProductOfferStatus.ACTIVE,
        },
      });
      offerId = offer.id;

      // 1. Authenticate buyer
      await page.goto(`/login?next=${encodeURIComponent(`/products/${product.slug}`)}`);
      await page.getByLabel(/Email address/).fill(buyerEmail);
      await page.getByLabel(/Password/).fill(buyerPassword);
      await page.getByRole('button', { name: 'Sign in' }).click();
      await expect(page).toHaveURL(new RegExp(`/products/${product.slug}`));

      // 2. Add offer and open cart
      const addButton = page.getByRole('button', { name: 'Add to Cart' }).first();
      await expect(addButton).toBeVisible();
      await addButton.click();

      await expect(page.getByRole('link', { name: 'View Cart' })).toBeVisible();
      await page.getByRole('link', { name: 'View Cart' }).click();
      await expect(page).toHaveURL(/\/cart/);

      // Increase quantity to 3
      const increaseBtn = page.getByRole('button', {
        name: new RegExp(`Increase quantity for E2E ThinkPad ${suffix}`),
      });
      await increaseBtn.click();
      await expect(page.getByText('KSh 200,000.00').first()).toBeVisible();
      await increaseBtn.click();
      await expect(page.getByText('KSh 300,000.00').first()).toBeVisible();

      // 4. Controlled fixture: offer price increases to KSh 120,000.00
      await prisma.productOffer.update({
        where: { id: offerId },
        data: { priceMinor: 12000000n },
      });

      // 5. Revalidate cart and verify price change warning + subtotal exclusion
      await page.getByRole('button', { name: 'Revalidate Cart' }).click();
      await expect(page.getByText('Price increased')).toBeVisible();
      await expect(page.getByText('Previously KSh 100,000.00')).toBeVisible();
      await expect(page.getByText('KSh 0.00').first()).toBeVisible();

      // 6. Acknowledge new price -> subtotal updates to KSh 360,000.00
      await page.getByRole('button', { name: 'Accept New Price' }).click();
      await expect(page.getByText('Ready')).toBeVisible();
      await expect(page.getByText('KSh 360,000.00').first()).toBeVisible();

      // 7. Controlled fixture: stock reduced to 2
      await prisma.productOffer.update({
        where: { id: offerId },
        data: { stockQuantity: 2 },
      });

      // 8. Revalidate cart and verify insufficient stock
      await page.getByRole('button', { name: 'Revalidate Cart' }).click();
      await expect(page.getByText('Insufficient stock')).toBeVisible();
      await expect(page.getByText('Only 2 available (requested 3)')).toBeVisible();

      // 9. Buyer adjusts quantity to 2 -> subtotal updates to KSh 240,000.00
      await page.getByRole('button', { name: 'Set to 2' }).click();
      await expect(page.getByText('Ready')).toBeVisible();
      await expect(page.getByText('KSh 240,000.00').first()).toBeVisible();

      // 10. Unavailable offer scenario: offer is suspended -> buyer sees unavailable state and removes item
      await prisma.productOffer.update({
        where: { id: offerId },
        data: { status: ProductOfferStatus.SUSPENDED },
      });

      await page.getByRole('button', { name: 'Revalidate Cart' }).click();
      await expect(page.getByText('Offer unavailable').first()).toBeVisible();
      await expect(page.getByText('This offer is no longer active.')).toBeVisible();

      await page.getByRole('button', { name: 'Remove' }).first().click();
      await expect(page.getByText('Your cart is empty')).toBeVisible();
    } finally {
      if (buyerId) {
        await prisma.cartItem.deleteMany({ where: { cart: { userId: buyerId } } });
        await prisma.cart.deleteMany({ where: { userId: buyerId } });
        await prisma.session.deleteMany({ where: { userId: buyerId } });
      }
      if (offerId) {
        await prisma.productOffer.deleteMany({ where: { id: offerId } });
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
      if (shopId) {
        await prisma.shop.deleteMany({ where: { id: shopId } });
      }
      if (sellerProfileId) {
        await prisma.sellerProfile.deleteMany({ where: { id: sellerProfileId } });
      }
      if (vendorUserId || buyerId) {
        await prisma.user.deleteMany({
          where: { id: { in: [vendorUserId, buyerId].filter(Boolean) } },
        });
      }
      await prisma.$disconnect();
    }
  });
});

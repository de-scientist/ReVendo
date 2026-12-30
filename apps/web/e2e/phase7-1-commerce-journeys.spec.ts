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

test.describe('Phase 7.1 Complete Buyer Commerce Journeys (A–H)', () => {
  test('Journey H (Responsive & A11y): verifies viewports 390x844, 375x812, 768x1024, 1366x768, 1440x900 without overflow', async ({
    page,
  }) => {
    const viewports = [
      { width: 390, height: 844 },
      { width: 375, height: 812 },
      { width: 768, height: 1024 },
      { width: 1366, height: 768 },
      { width: 1440, height: 900 },
    ];

    for (const vp of viewports) {
      await page.setViewportSize(vp);
      for (const route of ['/', '/products']) {
        await page.goto(route);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        await expect(page.locator('a[href="#main-content"]')).toBeAttached();
        const hasOverflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth,
        );
        expect(hasOverflow, `Horizontal overflow on ${route} at ${vp.width}x${vp.height}`).toBe(
          false,
        );
      }
    }
  });

  test('Journeys A–G & Security: discovery, offer selection, cart validation, multi-vendor checkout, simulation payment, delivery & pickup, account, and isolation', async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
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
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const buyerEmail = `p71_buyer_${suffix}@revendo.ke`;
    const otherBuyerEmail = `p71_other_${suffix}@revendo.ke`;
    const vendor1Email = `p71_vendor1_${suffix}@revendo.ke`;
    const vendor2Email = `p71_vendor2_${suffix}@revendo.ke`;
    const password = 'Password123!';
    const passwordHash = await argon2.hash(password);

    let buyerId = '';
    let otherBuyerId = '';
    let vendor1UserId = '';
    let vendor2UserId = '';
    let seller1Id = '';
    let seller2Id = '';
    let shop1Id = '';
    let shop2Id = '';
    let brand1Id = '';
    let brand2Id = '';
    let categoryId = '';
    let product1Id = '';
    let product2Id = '';
    let offer1AId = '';
    let offer1BId = '';
    let offer2AId = '';

    try {
      const [buyer, otherBuyer, vendor1, vendor2] = await Promise.all([
        prisma.user.create({
          data: {
            email: buyerEmail,
            passwordHash,
            displayName: `Phase71 Buyer ${suffix}`,
            role: UserRole.USER,
            status: UserStatus.ACTIVE,
            emailVerifiedAt: new Date(),
          },
        }),
        prisma.user.create({
          data: {
            email: otherBuyerEmail,
            passwordHash,
            displayName: `Phase71 Other ${suffix}`,
            role: UserRole.USER,
            status: UserStatus.ACTIVE,
            emailVerifiedAt: new Date(),
          },
        }),
        prisma.user.create({
          data: {
            email: vendor1Email,
            passwordHash,
            displayName: `Phase71 Vendor1 ${suffix}`,
            role: UserRole.USER,
            status: UserStatus.ACTIVE,
            emailVerifiedAt: new Date(),
          },
        }),
        prisma.user.create({
          data: {
            email: vendor2Email,
            passwordHash,
            displayName: `Phase71 Vendor2 ${suffix}`,
            role: UserRole.USER,
            status: UserStatus.ACTIVE,
            emailVerifiedAt: new Date(),
          },
        }),
      ]);
      buyerId = buyer.id;
      otherBuyerId = otherBuyer.id;
      vendor1UserId = vendor1.id;
      vendor2UserId = vendor2.id;

      const [seller1, seller2] = await Promise.all([
        prisma.sellerProfile.create({
          data: {
            userId: vendor1.id,
            shopName: `Nairobi Mercantile ${suffix}`,
            status: SellerStatus.APPROVED,
          },
        }),
        prisma.sellerProfile.create({
          data: {
            userId: vendor2.id,
            shopName: `Coast Hardware ${suffix}`,
            status: SellerStatus.APPROVED,
          },
        }),
      ]);
      seller1Id = seller1.id;
      seller2Id = seller2.id;

      const [shop1, shop2] = await Promise.all([
        prisma.shop.create({
          data: {
            sellerProfileId: seller1.id,
            name: `Nairobi Tech ${suffix}`,
            slug: `nairobi-tech-${suffix}`,
            status: ShopStatus.ACTIVE,
            county: 'Nairobi',
            town: 'Westlands',
          },
        }),
        prisma.shop.create({
          data: {
            sellerProfileId: seller2.id,
            name: `Coast Tech ${suffix}`,
            slug: `coast-tech-${suffix}`,
            status: ShopStatus.ACTIVE,
            county: 'Mombasa',
            town: 'Nyali',
          },
        }),
      ]);
      shop1Id = shop1.id;
      shop2Id = shop2.id;

      const [brand1, brand2, category] = await Promise.all([
        prisma.brand.create({
          data: {
            name: `P71Lenovo ${suffix}`,
            normalizedName: `p71lenovo ${suffix}`,
            slug: `p71-lenovo-${suffix}`,
            status: BrandStatus.ACTIVE,
          },
        }),
        prisma.brand.create({
          data: {
            name: `P71Dell ${suffix}`,
            normalizedName: `p71dell ${suffix}`,
            slug: `p71-dell-${suffix}`,
            status: BrandStatus.ACTIVE,
          },
        }),
        prisma.category.create({
          data: {
            name: `P71 Workstations ${suffix}`,
            slug: `p71-workstations-${suffix}`,
            status: CategoryStatus.ACTIVE,
          },
        }),
      ]);
      brand1Id = brand1.id;
      brand2Id = brand2.id;
      categoryId = category.id;

      const [product1, product2] = await Promise.all([
        prisma.product.create({
          data: {
            name: `ThinkPad P71 ${suffix}`,
            slug: `thinkpad-p71-${suffix}`,
            model: `TP71-${suffix}`,
            normalizedModel: `tp71-${suffix}`,
            description: 'Workstation laptop for Phase 7.1 multi-vendor E2E verification.',
            brandId: brand1.id,
            categoryId: category.id,
            status: ProductStatus.ACTIVE,
            publishedAt: new Date(),
          },
        }),
        prisma.product.create({
          data: {
            name: `Latitude P71 ${suffix}`,
            slug: `latitude-p71-${suffix}`,
            model: `LAT71-${suffix}`,
            normalizedModel: `lat71-${suffix}`,
            description: 'Business laptop for Phase 7.1 multi-vendor E2E verification.',
            brandId: brand2.id,
            categoryId: category.id,
            status: ProductStatus.ACTIVE,
            publishedAt: new Date(),
          },
        }),
      ]);
      product1Id = product1.id;
      product2Id = product2.id;

      const [offer1A, offer1B, offer2A] = await Promise.all([
        prisma.productOffer.create({
          data: {
            productId: product1.id,
            sellerProfileId: seller1.id,
            shopId: shop1.id,
            vendorSku: `P71-1A-${suffix}`,
            condition: ProductOfferCondition.NEW,
            priceMinor: 4500000n,
            stockQuantity: 4,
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
            productId: product1.id,
            sellerProfileId: seller2.id,
            shopId: shop2.id,
            vendorSku: `P71-1B-${suffix}`,
            condition: ProductOfferCondition.REFURBISHED,
            priceMinor: 5000000n,
            stockQuantity: 5,
            warrantyType: WarrantyType.SELLER,
            warrantyDurationMonths: 6,
            returnPolicyType: ReturnPolicyType.ACCEPTED,
            returnWindowDays: 7,
            status: ProductOfferStatus.ACTIVE,
            publishedAt: new Date(),
          },
        }),
        prisma.productOffer.create({
          data: {
            productId: product2.id,
            sellerProfileId: seller1.id,
            shopId: shop1.id,
            vendorSku: `P71-2A-${suffix}`,
            condition: ProductOfferCondition.OPEN_BOX,
            priceMinor: 3200000n,
            stockQuantity: 6,
            warrantyType: WarrantyType.SELLER,
            warrantyDurationMonths: 6,
            returnPolicyType: ReturnPolicyType.ACCEPTED,
            returnWindowDays: 7,
            status: ProductOfferStatus.ACTIVE,
            publishedAt: new Date(),
          },
        }),
      ]);
      offer1AId = offer1A.id;
      offer1BId = offer1B.id;
      offer2AId = offer2A.id;

      // Journey A: Discovery (search, category, brand filter, sort, remove filter chip)
      await page.goto(
        `/products?category=${encodeURIComponent(category.slug)}&brand=${encodeURIComponent(brand1.slug)}&sort=price_asc`,
      );
      await expect(page.getByRole('link', { name: product1.name, exact: true })).toBeVisible();
      await expect(page.getByRole('link', { name: product2.name, exact: true })).toHaveCount(0);

      // Remove active brand filter chip and verify both products appear
      await page.getByRole('link', { name: new RegExp(`Brand: ${brand1.name}`, 'i') }).click();
      await expect(page.getByRole('link', { name: product2.name, exact: true })).toBeVisible();

      // Sign in as buyer
      await page.goto('/login');
      await page.getByLabel('Email').fill(buyerEmail);
      await page.getByLabel('Password').fill(password);
      await page.getByRole('button', { name: 'Sign in' }).click();
      await page.waitForURL((url) => !url.pathname.startsWith('/login'));

      // Journey B: Vendor offer selection (select Coast Tech offer specifically, not Nairobi Tech)
      await page.goto(`/products/${product1.slug}`);
      await expect(page.getByRole('heading', { name: product1.name })).toBeVisible();

      const selectCoastBtn = page
        .locator('article.offer-row')
        .filter({ hasText: shop2.name })
        .getByRole('button', { name: /Select Offer|Selected/i });
      await selectCoastBtn.click();

      const summary = page.getByLabel('Selected vendor offer summary');
      await expect(summary).toContainText(shop2.name);
      await expect(summary).toContainText('50,000');
      await summary.getByRole('button', { name: 'Add Selected Offer' }).click();
      await expect(summary.getByText('Added to cart.')).toBeVisible();

      // Also add product2 (from Nairobi Tech) so checkout is multi-vendor
      await page.goto(`/products/${product2.slug}`);
      const summary2 = page.getByLabel('Selected vendor offer summary');
      await summary2.getByRole('button', { name: 'Add Selected Offer' }).click();
      await expect(summary2.getByText('Added to cart.')).toBeVisible();

      // Journey C: Cart persistence, quantity update, and changed-price acknowledgement
      await page.goto('/cart');
      await expect(page.getByText(product1.name)).toBeVisible();
      await expect(page.getByText(shop2.name)).toBeVisible();
      await expect(page.getByText(product2.name)).toBeVisible();

      await page.getByRole('button', { name: `Increase quantity for ${product2.name}` }).click();
      await expect(page.getByText(`Updated quantity for ${product2.name}.`)).toBeVisible();

      await page.reload();
      await expect(page.getByText(product1.name)).toBeVisible();
      await expect(page.getByText(product2.name)).toBeVisible();

      // Trigger price change on offer2A and verify changed-price acknowledgement
      await prisma.productOffer.update({
        where: { id: offer2A.id },
        data: { priceMinor: 3400000n },
      });
      await page.getByRole('button', { name: 'Revalidate Cart' }).click();
      await expect(page.getByText('Price increased')).toBeVisible();
      await page.getByRole('button', { name: 'Accept New Price' }).click();
      await expect(page.getByText(/Acknowledged updated price/i)).toBeVisible();

      // Journey D: Multi-vendor Checkout Quote & Order Creation
      await page.goto('/checkout');
      await page.getByRole('button', { name: 'Prepare Pricing Quote' }).click();
      const quoteDetails = page.getByRole('region', { name: 'Checkout quote details' });
      await expect(quoteDetails.getByText('Quote Ready')).toBeVisible();
      await expect(quoteDetails.getByText(shop1.name)).toBeVisible();
      await expect(quoteDetails.getByText(shop2.name)).toBeVisible();
      await page
        .getByText(/Delivery or shop pickup is configured individually per vendor order/i)
        .waitFor({ state: 'visible' });

      await page.getByRole('button', { name: 'Place Unpaid Order & Reserve Inventory' }).click();
      await page.waitForURL(/\/orders\/.+/);
      const checkoutGroupId = page.url().split('/orders/')[1]?.split('?')[0] ?? '';
      expect(checkoutGroupId.length).toBeGreaterThan(0);

      // Journey E: Payment presentation & supported SIMULATION workflow
      await expect(page.getByText(/Payment has not been processed/i)).toBeVisible();
      const simBtn = page.getByRole('button', { name: /Run Simulated Payment/i });
      await simBtn.click();
      await expect(page.getByText(/Payment confirmed/i).first()).toBeVisible({ timeout: 15_000 });

      // Journey F: Per-VendorOrder Delivery & Shop Pickup Selection
      const vendorCards = page.locator('article.checkout-vendor-card');
      await expect(vendorCards).toHaveCount(2);

      // Card for Nairobi Tech (shop1): configure DELIVERY
      const card1 = vendorCards.filter({ hasText: shop1.name });
      await card1.getByLabel('Recipient full name').fill('Wanjiku Kamau');
      await card1.getByLabel('Recipient phone').fill('+254712345678');
      await card1.getByLabel('County').fill('Nairobi');
      await card1.getByLabel('Town / Estate').fill('Kilimani');
      await card1.getByLabel('Street / Building / Apartment').fill('Argwings Kodhek Rd, Suite 4');
      await card1.getByRole('button', { name: 'Save Fulfillment Preference' }).click();
      await expect(card1.getByText(/Delivery to:/i)).toBeVisible();
      await expect(card1.getByText(/Wanjiku Kamau/)).toBeVisible();

      // Card for Coast Tech (shop2): configure PICKUP (Shop Pickup)
      const card2 = vendorCards.filter({ hasText: shop2.name });
      await card2.getByLabel('Shop Pickup').click();
      await expect(card2.getByRole('note')).toContainText(/Collection location:/i);
      await expect(card2.getByRole('note')).toContainText(/Nyali, Mombasa/i);
      await card2.getByRole('button', { name: 'Save Fulfillment Preference' }).click();
      await expect(card2.getByText(/Pickup at:/i)).toBeVisible();
      await expect(card2.getByText(/Pickup at:/i).locator('..')).toContainText(/Nyali, Mombasa/i);

      // Journey G: Buyer Account & Notifications
      await page.goto('/account');
      await expect(page.getByRole('heading', { name: 'My Account' })).toBeVisible();
      await page.getByLabel('Display Name').fill(`Updated Buyer ${suffix}`);
      await page.getByRole('button', { name: 'Save Profile' }).click();
      await expect(page.getByText('Profile updated successfully.')).toBeVisible();

      await page.goto('/notifications');
      await expect(page.getByRole('heading', { name: 'Notifications' })).toBeVisible();

      // Security: Cross-buyer isolation
      await page.goto('/login');
      await page.getByLabel('Email').fill(otherBuyerEmail);
      await page.getByLabel('Password').fill(password);
      await page.getByRole('button', { name: 'Sign in' }).click();
      await page.waitForURL((url) => !url.pathname.startsWith('/login'));

      await page.goto(`/orders/${checkoutGroupId}`);
      await expect(page.getByRole('heading', { name: 'Order unavailable' })).toBeVisible();
    } finally {
      const userIds = [buyerId, otherBuyerId, vendor1UserId, vendor2UserId].filter(Boolean);
      const shopIds = [shop1Id, shop2Id].filter(Boolean);
      const sellerIds = [seller1Id, seller2Id].filter(Boolean);
      const offerIds = [offer1AId, offer1BId, offer2AId].filter(Boolean);
      const productIds = [product1Id, product2Id].filter(Boolean);
      const brandIds = [brand1Id, brand2Id].filter(Boolean);

      if (buyerId) {
        await prisma.notification?.deleteMany({ where: { recipientUserId: { in: userIds } } }).catch(() => undefined);
        await prisma.fulfillmentEvent?.deleteMany({ where: { fulfillment: { buyerUserId: buyerId } } }).catch(() => undefined);
        await prisma.fulfillment?.deleteMany({ where: { buyerUserId: buyerId } }).catch(() => undefined);
        await prisma.paymentEvent?.deleteMany({ where: { paymentAttempt: { paymentIntent: { buyerUserId: buyerId } } } }).catch(() => undefined);
        await prisma.paymentAttempt?.deleteMany({ where: { paymentIntent: { buyerUserId: buyerId } } }).catch(() => undefined);
        await prisma.paymentIntent?.deleteMany({ where: { buyerUserId: buyerId } }).catch(() => undefined);
        await prisma.inventoryReservation?.deleteMany({ where: { vendorOrder: { buyerUserId: buyerId } } }).catch(() => undefined);
        await prisma.orderItem?.deleteMany({ where: { vendorOrder: { buyerUserId: buyerId } } }).catch(() => undefined);
        await prisma.vendorOrder?.deleteMany({ where: { buyerUserId: buyerId } }).catch(() => undefined);
        await prisma.checkoutGroup?.deleteMany({ where: { buyerUserId: buyerId } }).catch(() => undefined);
        await prisma.checkoutQuoteItem?.deleteMany({ where: { quote: { buyerUserId: buyerId } } }).catch(() => undefined);
        await prisma.checkoutVendorGroup?.deleteMany({ where: { quote: { buyerUserId: buyerId } } }).catch(() => undefined);
        await prisma.checkoutQuote?.deleteMany({ where: { buyerUserId: buyerId } }).catch(() => undefined);
        await prisma.cartItem?.deleteMany({ where: { cart: { userId: buyerId } } }).catch(() => undefined);
        await prisma.cart?.deleteMany({ where: { userId: buyerId } }).catch(() => undefined);
      }
      if (offerIds.length > 0) {
        await prisma.productOffer.deleteMany({ where: { id: { in: offerIds } } }).catch(() => undefined);
      }
      if (productIds.length > 0) {
        await prisma.product.deleteMany({ where: { id: { in: productIds } } }).catch(() => undefined);
      }
      if (categoryId) {
        await prisma.category.deleteMany({ where: { id: categoryId } }).catch(() => undefined);
      }
      if (brandIds.length > 0) {
        await prisma.brand.deleteMany({ where: { id: { in: brandIds } } }).catch(() => undefined);
      }
      if (shopIds.length > 0) {
        await prisma.shop.deleteMany({ where: { id: { in: shopIds } } }).catch(() => undefined);
      }
      if (sellerIds.length > 0) {
        await prisma.sellerProfile.deleteMany({ where: { id: { in: sellerIds } } }).catch(() => undefined);
      }
      if (userIds.length > 0) {
        await prisma.session.deleteMany({ where: { userId: { in: userIds } } }).catch(() => undefined);
        await prisma.user.deleteMany({ where: { id: { in: userIds } } }).catch(() => undefined);
      }
      await prisma.$disconnect();
    }
  });
});

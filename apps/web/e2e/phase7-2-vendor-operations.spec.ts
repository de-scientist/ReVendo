import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import {
  BrandStatus,
  CategoryStatus,
  CheckoutGroupStatus,
  InventoryReservationStatus,
  PrismaClient,
  ProductOfferCondition,
  ProductOfferStatus,
  ProductStatus,
  ReturnPolicyType,
  ReturnReason,
  SellerStatus,
  ShopStatus,
  UserRole,
  UserStatus,
  VendorApplicationStatus,
  VendorOrderStatus,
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

test.use({ actionTimeout: 10_000, navigationTimeout: 15_000 });

test.describe('Phase 7.2 Vendor Operations, Shop Management & Inventory Control (Journeys A–J)', () => {
  test('Journey J (Responsive & A11y): verifies vendor portal viewports 390x844, 375x812, 768x1024, 1366x768, 1440x900 without horizontal overflow', async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    const dbUrl = loadDatabaseUrl();
    const health = await request.get('/api/v1/health/ready').catch(() => null);
    test.skip(!health?.ok() || !dbUrl, 'Live API and DATABASE_URL required for responsive vendor E2E.');

    const prisma = new PrismaClient();
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const email = `p72_resp_${suffix}@revendo.ke`;
    const password = 'VendorPassword123!';
    const passwordHash = await argon2.hash(password);

    const user = await prisma.user.create({
      data: {
        email,
        passwordHash,
        displayName: 'Responsive Vendor',
        role: UserRole.USER,
        status: UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      },
    });
    const seller = await prisma.sellerProfile.create({
      data: {
        userId: user.id,
        shopName: `Resp Shop ${suffix}`,
        status: SellerStatus.APPROVED,
      },
    });
    await prisma.shop.create({
      data: {
        sellerProfileId: seller.id,
        name: `Resp Shop ${suffix}`,
        slug: `resp-shop-${suffix}`,
        status: ShopStatus.ACTIVE,
        publishedAt: new Date(),
      },
    });

    try {
      await page.goto('/login');
      await page.getByLabel('Email').fill(email);
      await page.getByLabel('Password').fill(password);
      await page.getByRole('button', { name: /sign in/i }).click();
      await page.waitForURL((url) => !url.pathname.startsWith('/login'));

      const viewports = [
        { width: 390, height: 844 },
        { width: 375, height: 812 },
        { width: 768, height: 1024 },
        { width: 1366, height: 768 },
        { width: 1440, height: 900 },
      ];

      for (const vp of viewports) {
        await page.setViewportSize(vp);
        const routes =
          vp.width === 390 || vp.width === 1440
            ? ['/vendor', '/vendor/shop', '/vendor/inventory', '/vendor/orders', '/vendor/finance']
            : ['/vendor', '/vendor/inventory'];
        for (const route of routes) {
          await page.goto(route, { waitUntil: 'domcontentloaded' });
          await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
          const hasOverflow = await page.evaluate(
            () => document.documentElement.scrollWidth > window.innerWidth,
          );
          expect(hasOverflow, `Horizontal overflow on ${route} at ${vp.width}x${vp.height}`).toBe(false);
        }
      }
    } finally {
      await prisma.cart.deleteMany({ where: { userId: user.id } });
      await prisma.shop.deleteMany({ where: { sellerProfileId: seller.id } });
      await prisma.sellerProfile.deleteMany({ where: { id: seller.id } });
      await prisma.user.deleteMany({ where: { id: user.id } });
      await prisma.$disconnect();
    }
  });

  test('Journeys A–I: dashboard, shop management, offers, inventory, orders, fulfillment, returns, finance, and security isolation', async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    const dbUrl = loadDatabaseUrl();
    const health = await request.get('/api/v1/health/ready').catch(() => null);
    test.skip(!health?.ok() || !dbUrl, 'Live API and DATABASE_URL required for Phase 7.2 E2E.');

    const prisma = new PrismaClient();
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const vendor1Email = `p72_v1_${suffix}@revendo.ke`;
    const vendor2Email = `p72_v2_${suffix}@revendo.ke`;
    const buyerEmail = `p72_buyer_${suffix}@revendo.ke`;
    const password = 'VendorPassword123!';
    const passwordHash = await argon2.hash(password);

    const [v1User, v2User, buyerUser] = await Promise.all([
      prisma.user.create({
        data: {
          email: vendor1Email,
          passwordHash,
          displayName: 'Vendor One',
          role: UserRole.USER,
          status: UserStatus.ACTIVE,
          emailVerifiedAt: new Date(),
        },
      }),
      prisma.user.create({
        data: {
          email: vendor2Email,
          passwordHash,
          displayName: 'Vendor Two',
          role: UserRole.USER,
          status: UserStatus.ACTIVE,
          emailVerifiedAt: new Date(),
        },
      }),
      prisma.user.create({
        data: {
          email: buyerEmail,
          passwordHash,
          displayName: 'Buyer One',
          role: UserRole.USER,
          status: UserStatus.ACTIVE,
          emailVerifiedAt: new Date(),
        },
      }),
    ]);

    await prisma.vendorApplication.create({
      data: {
        userId: v1User.id,
        businessName: `Nairobi Devices Ltd ${suffix}`,
        businessDescription: 'Refurbished enterprise hardware',
        businessLocation: 'Westlands Commercial Centre',
        county: 'Nairobi',
        town: 'Westlands',
        status: VendorApplicationStatus.APPROVED,
        submittedAt: new Date(),
        reviewedAt: new Date(),
      },
    });

    const [seller1, seller2] = await Promise.all([
      prisma.sellerProfile.create({
        data: { userId: v1User.id, shopName: `Shop One ${suffix}`, status: SellerStatus.APPROVED },
      }),
      prisma.sellerProfile.create({
        data: { userId: v2User.id, shopName: `Shop Two ${suffix}`, status: SellerStatus.APPROVED },
      }),
    ]);

    const [shop1, shop2] = await Promise.all([
      prisma.shop.create({
        data: {
          sellerProfileId: seller1.id,
          name: `Shop One ${suffix}`,
          slug: `shop-one-${suffix}`,
          county: 'Nairobi',
          town: 'Westlands',
          status: ShopStatus.ACTIVE,
          publishedAt: new Date(),
        },
      }),
      prisma.shop.create({
        data: {
          sellerProfileId: seller2.id,
          name: `Shop Two ${suffix}`,
          slug: `shop-two-${suffix}`,
          county: 'Mombasa',
          town: 'Nyali',
          status: ShopStatus.ACTIVE,
          publishedAt: new Date(),
        },
      }),
    ]);

    const brand = await prisma.brand.create({
      data: {
        name: `Brand ${suffix}`,
        normalizedName: `brand ${suffix}`,
        slug: `brand-${suffix}`,
        status: BrandStatus.ACTIVE,
      },
    });
    const category = await prisma.category.create({
      data: { name: `Category ${suffix}`, slug: `cat-${suffix}`, status: CategoryStatus.ACTIVE },
    });
    const product = await prisma.product.create({
      data: {
        name: `ThinkPad P72 ${suffix}`,
        slug: `thinkpad-p72-${suffix}`,
        description: 'Enterprise laptop for Phase 7.2 verification.',
        model: 'T14',
        normalizedModel: 't14',
        brandId: brand.id,
        categoryId: category.id,
        status: ProductStatus.ACTIVE,
      },
    });

    const [offer1, offer2] = await Promise.all([
      prisma.productOffer.create({
        data: {
          sellerProfileId: seller1.id,
          shopId: shop1.id,
          productId: product.id,
          vendorSku: `P72-V1-${suffix}`.toUpperCase(),
          priceMinor: 9500000n,
          currency: 'KES',
          stockQuantity: 8,
          reservedQuantity: 2,
          condition: ProductOfferCondition.NEW,
          status: ProductOfferStatus.ACTIVE,
          warrantyType: WarrantyType.SELLER,
          warrantyDurationMonths: 6,
          returnPolicyType: ReturnPolicyType.ACCEPTED,
          returnWindowDays: 7,
          publishedAt: new Date(),
        },
      }),
      prisma.productOffer.create({
        data: {
          sellerProfileId: seller2.id,
          shopId: shop2.id,
          productId: product.id,
          vendorSku: `P72-V2-${suffix}`.toUpperCase(),
          priceMinor: 9900000n,
          currency: 'KES',
          stockQuantity: 5,
          reservedQuantity: 0,
          condition: ProductOfferCondition.NEW,
          status: ProductOfferStatus.ACTIVE,
          warrantyType: WarrantyType.SELLER,
          warrantyDurationMonths: 6,
          returnPolicyType: ReturnPolicyType.ACCEPTED,
          returnWindowDays: 7,
          publishedAt: new Date(),
        },
      }),
    ]);

    const cart = await prisma.cart.create({
      data: {
        userId: buyerUser.id,
        currency: 'KES',
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });

    const quote = await prisma.checkoutQuote.create({
      data: {
        quoteNumber: `QT-P72-${suffix}`,
        buyerUserId: buyerUser.id,
        cartId: cart.id,
        currency: 'KES',
        itemCount: 1,
        totalQuantity: 2,
        vendorGroupCount: 1,
        merchandiseSubtotalMinor: 19000000n,
        pricingReady: true,
        deliveryPricingReady: false,
        taxPricingReady: false,
        paymentMethodReady: true,
        commissionReady: true,
        readyForOrderCreation: true,
        policySnapshot: {},
        issues: [],
        expiresAt: new Date(Date.now() + 3_600_000),
      },
    });

    const checkoutGroup = await prisma.checkoutGroup.create({
      data: {
        orderNumber: `CG-P72-${suffix}`,
        sourceQuoteId: quote.id,
        buyerUserId: buyerUser.id,
        status: CheckoutGroupStatus.PAID,
        paymentStatus: 'PAID',
        currency: 'KES',
        itemCount: 1,
        totalQuantity: 2,
        vendorOrderCount: 1,
        merchandiseSubtotalMinor: 19000000n,
        policySnapshot: {},
        reservationExpiresAt: new Date(Date.now() + 3_600_000),
      },
    });

    const vendorOrder = await prisma.vendorOrder.create({
      data: {
        vendorOrderNumber: `VO-P72-${suffix}`,
        checkoutGroupId: checkoutGroup.id,
        buyerUserId: buyerUser.id,
        sellerProfileId: seller1.id,
        shopId: shop1.id,
        shopName: shop1.name,
        shopSlug: shop1.slug,
        status: VendorOrderStatus.PAID,
        currency: 'KES',
        itemCount: 1,
        totalQuantity: 2,
        merchandiseSubtotalMinor: 19000000n,
        commissionTotalMinor: 950000n,
        vendorProceedsTotalMinor: 18050000n,
        reservationExpiresAt: new Date(Date.now() + 3_600_000),
      },
    });

    const orderItem = await prisma.orderItem.create({
      data: {
        vendorOrderId: vendorOrder.id,
        productId: product.id,
        productOfferId: offer1.id,
        shopId: shop1.id,
        sellerProfileId: seller1.id,
        categoryId: category.id,
        productName: product.name,
        productSlug: product.slug,
        productModel: product.model,
        brandName: brand.name,
        shopName: shop1.name,
        vendorSku: offer1.vendorSku,
        condition: ProductOfferCondition.NEW,
        warrantyType: WarrantyType.SELLER,
        warrantyDurationMonths: 6,
        returnPolicyType: ReturnPolicyType.ACCEPTED,
        returnWindowDays: 7,
        quantity: 2,
        unitPriceMinor: 9500000n,
        lineSubtotalMinor: 19000000n,
        currency: 'KES',
      },
    });

    await prisma.inventoryReservation.create({
      data: {
        reservationRef: `RES-P72-${suffix}`,
        checkoutGroupId: checkoutGroup.id,
        vendorOrderId: vendorOrder.id,
        orderItemId: orderItem.id,
        productOfferId: offer1.id,
        quantity: 2,
        status: InventoryReservationStatus.COMMITTED,
        expiresAt: new Date(Date.now() + 3_600_000),
        committedAt: new Date(),
      },
    });

    await prisma.returnRequest.create({
      data: {
        returnNumber: `RET-P72-${suffix}`,
        vendorOrderId: vendorOrder.id,
        checkoutGroupId: checkoutGroup.id,
        buyerUserId: buyerUser.id,
        sellerProfileId: seller1.id,
        shopId: shop1.id,
        reason: ReturnReason.DEFECTIVE_PRODUCT,
        requestedResolution: 'FULL_REFUND',
        explanation: 'Display backlight flicker observed on arrival.',
        eligibilitySnapshot: {},
      },
    });

    try {
      // Journey I: Unauthenticated access redirects to login
      await page.goto('/vendor');
      await expect(page).toHaveURL(/\/login/);

      // Login as Vendor 1
      await page.goto('/login');
      await page.getByLabel('Email').fill(vendor1Email);
      await page.getByLabel('Password').fill(password);
      await page.getByRole('button', { name: /sign in/i }).click();
      await page.waitForURL((url) => !url.pathname.startsWith('/login'));

      // Journey A: Vendor Dashboard
      await page.goto('/vendor', { waitUntil: 'domcontentloaded' });
      await expect(page.getByRole('heading', { name: 'Vendor Operations Dashboard' })).toBeVisible();
      await expect(page.getByText(shop1.name)).toBeVisible();
      await expect(page.getByText('Operational Action Center')).toBeVisible();

      // Journey B: Shop Management & Public Preview
      await page.goto('/vendor/shop', { waitUntil: 'domcontentloaded' });
      await expect(page.getByText('Approved Business Profile')).toBeVisible();
      await expect(page.getByText(`Nairobi Devices Ltd ${suffix}`)).toBeVisible();
      await expect(page.getByText('Public Shop Preview').first()).toBeVisible();
      await page.getByLabel('Short Tagline').fill('Enterprise hardware specialists');
      await page.getByRole('button', { name: 'Save Draft Changes' }).click();
      await expect(page.getByText('Shop changes saved.')).toBeVisible();

      // Journey C & D: Offer Management & Inventory Control
      await page.goto('/vendor/inventory');
      await expect(page.getByRole('heading', { name: 'Inventory Control' })).toBeVisible();
      await expect(page.getByRole('cell', { name: '8', exact: true })).toBeVisible();
      await expect(page.getByRole('cell', { name: '2', exact: true })).toBeVisible();
      await expect(page.getByRole('cell', { name: '6', exact: true })).toBeVisible();
      const stockInput = page.getByLabel(`Physical stock for ${offer1.vendorSku}`);
      await stockInput.fill('12');
      await page.getByRole('button', { name: 'Update' }).click();
      await expect(page.getByText(/Updated physical stock/)).toBeVisible();

      // Journey E & F: Orders & Fulfillment
      await page.goto('/vendor/orders');
      await expect(page.getByText(`VO-P72-${suffix}`)).toBeVisible();
      await expect(page.getByText(/Reservation RES-P72-/)).toBeVisible();
      await page.getByRole('button', { name: 'Start Preparation' }).click();
      await expect(page.getByText('Order marked as preparing.')).toBeVisible();

      // Journey G: Returns & Disputes
      await page.goto('/vendor/returns');
      await expect(page.getByText(`RET-P72-${suffix}`)).toBeVisible();

      // Journey H: Finance
      await page.goto('/vendor/finance');
      await expect(page.getByText('Settlement Notice:')).toBeVisible();

      // Journey I: Cross-vendor isolation (Vendor 1 cannot access Vendor 2's offer)
      await page.goto(`/vendor/products/${offer2.id}`);
      await expect(page.getByText(/not found|forbidden|unable to load/i)).toBeVisible();
    } finally {
      await prisma.fulfillmentEvent.deleteMany({ where: { fulfillment: { vendorOrderId: vendorOrder.id } } });
      await prisma.fulfillment.deleteMany({ where: { vendorOrderId: vendorOrder.id } });
      await prisma.orderStatusHistory.deleteMany({ where: { vendorOrderId: vendorOrder.id } });
      await prisma.returnRequest.deleteMany({ where: { sellerProfileId: seller1.id } });
      await prisma.inventoryReservation.deleteMany({ where: { checkoutGroupId: checkoutGroup.id } });
      await prisma.orderItem.deleteMany({ where: { vendorOrderId: vendorOrder.id } });
      await prisma.vendorOrder.deleteMany({ where: { id: vendorOrder.id } });
      await prisma.checkoutGroup.deleteMany({ where: { id: checkoutGroup.id } });
      await prisma.checkoutQuote.deleteMany({ where: { id: quote.id } });
      await prisma.cart.deleteMany({ where: { userId: { in: [v1User.id, v2User.id, buyerUser.id] } } });
      await prisma.productOffer.deleteMany({ where: { id: { in: [offer1.id, offer2.id] } } });
      await prisma.product.deleteMany({ where: { id: product.id } });
      await prisma.category.deleteMany({ where: { id: category.id } });
      await prisma.brand.deleteMany({ where: { id: brand.id } });
      await prisma.shop.deleteMany({ where: { id: { in: [shop1.id, shop2.id] } } });
      await prisma.sellerProfile.deleteMany({ where: { id: { in: [seller1.id, seller2.id] } } });
      await prisma.vendorApplication.deleteMany({ where: { userId: v1User.id } });
      await prisma.user.deleteMany({ where: { id: { in: [v1User.id, v2User.id, buyerUser.id] } } });
      await prisma.$disconnect();
    }
  });
});

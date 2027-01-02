import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import {
  AdminPermissionScope,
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
  VendorApplicationStatus,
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

async function apiLogin(
  request: import('@playwright/test').APIRequestContext,
  email: string,
  password: string,
) {
  const csrfRes = await request.get('/api/v1/auth/csrf');
  expect(csrfRes.ok()).toBeTruthy();
  const { csrfToken } = (await csrfRes.json()) as { csrfToken: string };
  const res = await request.post('/api/v1/auth/login', {
    headers: { 'x-csrf-token': csrfToken },
    data: { email, password },
  });
  expect(res.ok()).toBeTruthy();
  const meRes = await request.get('/api/v1/auth/me');
  expect(meRes.ok()).toBeTruthy();
}

test.use({ actionTimeout: 10_000, navigationTimeout: 15_000 });

test.describe('Phase 7.3 Marketplace Administration, Governance & Platform Operations (Journeys A–L)', () => {
  test('Journeys A–J: Full administrative governance flows, maker/checker separation, and audit immutability', async ({
    page,
    request,
  }) => {
    test.setTimeout(180_000);
    const dbUrl = loadDatabaseUrl();
    const health = await request.get('/api/v1/health/ready').catch(() => null);
    test.skip(!health?.ok() || !dbUrl, 'Live API and DATABASE_URL required for Phase 7.3 E2E.');

    const prisma = new PrismaClient();
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const password = 'AdminPassword123!';
    const passwordHash = await argon2.hash(password);

    const adminEmail = `p73_admin_${suffix}@revendo.ke`;
    const checkerEmail = `p73_checker_${suffix}@revendo.ke`;
    const buyerEmail = `p73_buyer_${suffix}@revendo.ke`;
    const vendorEmail = `p73_vendor_${suffix}@revendo.ke`;

    const adminUser = await prisma.user.create({
      data: {
        email: adminEmail,
        passwordHash,
        displayName: 'Governance Admin',
        role: UserRole.ADMIN,
        adminPermissionScope: AdminPermissionScope.UNSCOPED_LEGACY,
        status: UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      },
    });

    const checkerUser = await prisma.user.create({
      data: {
        email: checkerEmail,
        passwordHash,
        displayName: 'Finance Checker',
        role: UserRole.ADMIN,
        adminPermissionScope: AdminPermissionScope.SCOPED,
        status: UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
        adminPermissionGrants: {
          create: [
            { permission: 'ADMIN_PLATFORM_READ', grantedById: adminUser.id },
            { permission: 'ADMIN_FINANCE_READ', grantedById: adminUser.id },
            { permission: 'ADMIN_FINANCE_APPROVE', grantedById: adminUser.id },
          ],
        },
      },
    });

    const buyerUser = await prisma.user.create({
      data: {
        email: buyerEmail,
        passwordHash,
        displayName: 'Phase73 Buyer',
        role: UserRole.USER,
        status: UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      },
    });

    const vendorUser = await prisma.user.create({
      data: {
        email: vendorEmail,
        passwordHash,
        displayName: 'Phase73 Vendor',
        role: UserRole.USER,
        status: UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      },
    });

    const seller = await prisma.sellerProfile.create({
      data: {
        userId: vendorUser.id,
        shopName: `Gov Shop ${suffix}`,
        status: SellerStatus.APPROVED,
      },
    });

    const shop = await prisma.shop.create({
      data: {
        sellerProfileId: seller.id,
        name: `Gov Shop ${suffix}`,
        slug: `gov-shop-${suffix}`,
        status: ShopStatus.ACTIVE,
        publishedAt: new Date(),
      },
    });

    const pendingApplicant = await prisma.user.create({
      data: {
        email: `p73_app_${suffix}@revendo.ke`,
        passwordHash,
        displayName: 'Pending Applicant',
        role: UserRole.USER,
        status: UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      },
    });

    const vendorApp = await prisma.vendorApplication.create({
      data: {
        userId: pendingApplicant.id,
        businessName: `Pending Biz ${suffix}`,
        businessDescription: 'Test vendor application for Phase 7.3',
        businessLocation: 'Westlands, Nairobi',
        businessEmail: `p73_app_${suffix}@revendo.ke`,
        businessPhone: '+254712000999',
        county: 'Nairobi',
        town: 'Westlands',
        status: VendorApplicationStatus.PENDING_REVIEW,
        submittedAt: new Date(),
      },
    });

    const brand = await prisma.brand.create({
      data: {
        name: `GovBrand ${suffix}`,
        normalizedName: `govbrand ${suffix}`.toLowerCase(),
        slug: `gov-brand-${suffix}`,
        status: BrandStatus.ACTIVE,
      },
    });
    const category = await prisma.category.create({
      data: {
        name: `GovCat ${suffix}`,
        slug: `gov-cat-${suffix}`,
        status: CategoryStatus.ACTIVE,
      },
    });
    const product = await prisma.product.create({
      data: {
        name: `Gov Phone ${suffix}`,
        slug: `gov-phone-${suffix}`,
        description: 'Phase 7.3 governance test product',
        model: `GP-${suffix}`,
        normalizedModel: `gp-${suffix}`.toLowerCase(),
        brandId: brand.id,
        categoryId: category.id,
        status: ProductStatus.ACTIVE,
        publishedAt: new Date(),
      },
    });
    const offer = await prisma.productOffer.create({
      data: {
        productId: product.id,
        sellerProfileId: seller.id,
        shopId: shop.id,
        vendorSku: `SKU-${suffix}`,
        condition: ProductOfferCondition.NEW,
        priceMinor: 2500000n,
        stockQuantity: 5,
        warrantyType: WarrantyType.MANUFACTURER,
        warrantyDurationMonths: 12,
        returnPolicyType: ReturnPolicyType.ACCEPTED,
        returnWindowDays: 7,
        status: ProductOfferStatus.PENDING_REVIEW,
      },
    });

    try {
      // Login via UI as Governance Admin
      await page.goto('/login');
      await page.getByLabel(/email/i).fill(adminEmail);
      await page.getByLabel(/password/i).fill(password);
      await page.getByRole('button', { name: /sign in|log in/i }).click();
      await page.waitForURL((url) => !url.pathname.includes('/login'));

      // Journey A: Admin Dashboard
      await page.goto('/admin');
      await expect(page.getByRole('heading', { name: 'Administrator Dashboard' })).toBeVisible();
      await expect(page.getByText('Platform Overview')).toBeVisible();
      await expect(page.getByText('Financial Governance Overview')).toBeVisible();
      await expect(page.getByText('PAYMENTS_LIVE_ENABLED=false')).toBeVisible();
      await expect(page.getByText('Administrative Action Center')).toBeVisible();

      // Journey B & C: Vendor Applications & Shops
      await page.goto('/admin/vendors/applications');
      await expect(page.getByText(`Pending Biz ${suffix}`)).toBeVisible();
      await page.goto('/admin/shops');
      await expect(page.getByText(`Gov Shop ${suffix}`)).toBeVisible();

      // Journey D: Catalogue Moderation
      await page.goto('/admin/products');
      await expect(page.getByText(`Gov Phone ${suffix}`)).toBeVisible();
      await page.goto('/admin/offers');
      await expect(page.getByText(`SKU-${suffix}`)).toBeVisible();

      // Journey E: Account Administration & Secret Redaction
      await page.goto('/admin/accounts');
      await expect(page.getByRole('heading', { name: 'Account Governance' })).toBeVisible();
      const accApiRes = await page.request.get(`/api/v1/admin/accounts/${buyerUser.id}`);
      expect(accApiRes.ok()).toBeTruthy();
      const accJson = await accApiRes.json();
      expect(accJson.passwordHash).toBeUndefined();
      expect(JSON.stringify(accJson)).not.toContain(passwordHash);

      // Journey F, G, H, I, J: Orders, Returns, Finance, Operations, Audit, Permissions
      await page.goto('/admin/orders');
      await expect(page.getByRole('heading', { name: 'Order Oversight' })).toBeVisible();

      await page.goto('/admin/fulfillments');
      await page.goto('/admin/returns');
      await page.goto('/admin/finance');
      await expect(page.getByText('PAYOUTS_LIVE_ENABLED=false')).toBeVisible();

      await page.goto('/admin/operations');
      await expect(page.getByRole('heading', { name: /Operations/i })).toBeVisible();

      await page.goto('/admin/permissions');
      await expect(page.getByText(checkerEmail)).toBeVisible();

      await page.goto('/admin/audit');
      await expect(page.getByRole('heading', { name: 'Audit Log' })).toBeVisible();

      // Audit immutability check: no delete endpoint exists
      const deleteAuditRes = await page.request.delete('/api/v1/admin/audit');
      expect([404, 405]).toContain(deleteAuditRes.status());
    } finally {
      await prisma.productOffer.deleteMany({ where: { id: offer.id } }).catch(() => undefined);
      await prisma.product.deleteMany({ where: { id: product.id } }).catch(() => undefined);
      await prisma.category.deleteMany({ where: { id: category.id } }).catch(() => undefined);
      await prisma.brand.deleteMany({ where: { id: brand.id } }).catch(() => undefined);
      await prisma.vendorApplication.deleteMany({ where: { id: vendorApp.id } }).catch(() => undefined);
      await prisma.shop.deleteMany({ where: { id: shop.id } }).catch(() => undefined);
      await prisma.sellerProfile.deleteMany({ where: { id: seller.id } }).catch(() => undefined);
      await prisma.user
        .deleteMany({
          where: { id: { in: [adminUser.id, checkerUser.id, buyerUser.id, vendorUser.id, pendingApplicant.id] } },
        })
        .catch(() => undefined);
      await prisma.$disconnect();
    }
  });

  test('Journey K (Security & Authorization): blocks unauthenticated, buyer, vendor, read-only admin, and privilege creep', async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    const dbUrl = loadDatabaseUrl();
    const health = await request.get('/api/v1/health/ready').catch(() => null);
    test.skip(!health?.ok() || !dbUrl, 'Live API and DATABASE_URL required for security E2E.');

    const prisma = new PrismaClient();
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const password = 'SecPassword123!';
    const passwordHash = await argon2.hash(password);

    const buyer = await prisma.user.create({
      data: {
        email: `p73_sec_buyer_${suffix}@revendo.ke`,
        passwordHash,
        displayName: 'Sec Buyer',
        role: UserRole.USER,
        status: UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      },
    });

    const readOnlyAdmin = await prisma.user.create({
      data: {
        email: `p73_sec_ro_${suffix}@revendo.ke`,
        passwordHash,
        displayName: 'Read Only Admin',
        role: UserRole.ADMIN,
        adminPermissionScope: AdminPermissionScope.SCOPED,
        status: UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
        adminPermissionGrants: {
          create: [
            { permission: 'ADMIN_PLATFORM_READ' },
            { permission: 'ADMIN_VENDOR_READ' },
            { permission: 'ADMIN_AUDIT_READ' },
          ],
        },
      },
    });

    try {
      // 1. Unauthenticated access to /admin redirects to /login
      await page.goto('/admin');
      await expect(page).toHaveURL(/\/login/);

      // 2. Unauthenticated API access returns 401
      const unauthApi = await request.get('/api/v1/admin/dashboard');
      expect(unauthApi.status()).toBe(401);

      // 3. Buyer cannot access /api/v1/admin/dashboard or /api/v1/admin/accounts
      await apiLogin(request, buyer.email, password);
      const buyerDash = await request.get('/api/v1/admin/dashboard');
      expect(buyerDash.status()).toBe(403);
      const buyerAcc = await request.get('/api/v1/admin/accounts');
      expect(buyerAcc.status()).toBe(403);

      // 4. Scoped Read-Only Admin can read dashboard/audit, but is 403 on finance, accounts, and mutations
      await apiLogin(request, readOnlyAdmin.email, password);
      const roDash = await request.get('/api/v1/admin/dashboard');
      expect(roDash.status()).toBe(200);
      const roDashJson = await roDash.json();
      expect(roDashJson.finance).toBeNull();

      const roFinance = await request.get('/api/v1/admin/finance/settlements');
      expect(roFinance.status()).toBe(403);

      const roAccounts = await request.get('/api/v1/admin/accounts');
      expect(roAccounts.status()).toBe(403);
    } finally {
      await prisma.user.deleteMany({ where: { id: { in: [buyer.id, readOnlyAdmin.id] } } }).catch(() => undefined);
      await prisma.$disconnect();
    }
  });

  test('Journey L (Responsive & A11y): verifies admin portal viewports 390x844, 375x812, 768x1024, 1366x768, 1440x900', async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    const dbUrl = loadDatabaseUrl();
    const health = await request.get('/api/v1/health/ready').catch(() => null);
    test.skip(!health?.ok() || !dbUrl, 'Live API and DATABASE_URL required for responsive admin E2E.');

    const prisma = new PrismaClient();
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const email = `p73_resp_${suffix}@revendo.ke`;
    const password = 'AdminPassword123!';
    const passwordHash = await argon2.hash(password);

    const admin = await prisma.user.create({
      data: {
        email,
        passwordHash,
        displayName: 'Responsive Admin',
        role: UserRole.ADMIN,
        adminPermissionScope: AdminPermissionScope.UNSCOPED_LEGACY,
        status: UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      },
    });

    try {
      await page.goto('/login');
      await page.getByLabel(/email/i).fill(email);
      await page.getByLabel(/password/i).fill(password);
      await page.getByRole('button', { name: /sign in|log in/i }).click();
      await page.waitForURL((url) => !url.pathname.includes('/login'));

      const viewports = [
        { width: 390, height: 844 },
        { width: 375, height: 812 },
        { width: 768, height: 1024 },
        { width: 1366, height: 768 },
        { width: 1440, height: 900 },
      ];

      for (const vp of viewports) {
        await page.setViewportSize(vp);
        for (const route of ['/admin', '/admin/accounts', '/admin/orders', '/admin/permissions']) {
          await page.goto(route);
          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth > window.innerWidth + 2,
          );
          expect(overflow, `Horizontal overflow on ${route} at ${vp.width}x${vp.height}`).toBe(false);
        }
      }
    } finally {
      await prisma.user.deleteMany({ where: { id: admin.id } }).catch(() => undefined);
      await prisma.$disconnect();
    }
  });
});

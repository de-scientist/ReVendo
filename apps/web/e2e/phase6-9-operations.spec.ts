import fs from 'node:fs';
import path from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import {
  JobExecutionStatus,
  OutboxEventStatus,
  PrismaClient,
  SellerStatus,
  ShopStatus,
  UserRole,
  UserStatus,
} from '@prisma/client';
import * as argon2 from 'argon2';

const API_BASE = process.env.PLAYWRIGHT_API_URL ?? 'http://localhost:3001/api/v1';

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

async function loginThroughUi(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/login');
  await page.getByLabel(/Email address/i).fill(email);
  await page.getByLabel(/Password/i).fill(password);
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

test.describe('Phase 6.9 Operations & Notifications E2E', () => {
  test('unauthenticated user is redirected from protected notification and operations routes', async ({
    page,
    request,
  }) => {
    await page.goto('/notifications');
    await expect(page).toHaveURL(/\/login/);

    await page.goto('/vendor/notifications');
    await expect(page).toHaveURL(/\/login/);

    await page.goto('/admin/operations');
    await expect(page).toHaveURL(/\/login/);

    const res = await request.get(`${API_BASE}/admin/operations/health`);
    expect([401, 403]).toContain(res.status());
  });

  test('authenticated buyer, vendor, and admin notification & operations workflows with access control', async ({
    browser,
    request,
  }) => {
    const dbUrl = loadDatabaseUrl();
    expect(dbUrl, 'DATABASE_URL must be configured for Phase 6.9 E2E').toBeTruthy();

    const healthRes = await request.get(`${API_BASE}/health/ready`);
    expect(healthRes.ok(), 'API server must be running at /api/v1/health/ready').toBe(true);

    const prisma = new PrismaClient();
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const password = 'Phase69E2ePassword!';
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });

    const adminEmail = `e2e_p69_admin_${suffix}@revendo.test`;
    const buyer1Email = `e2e_p69_buyer1_${suffix}@revendo.test`;
    const buyer2Email = `e2e_p69_buyer2_${suffix}@revendo.test`;
    const vendor1Email = `e2e_p69_vendor1_${suffix}@revendo.test`;
    const vendor2Email = `e2e_p69_vendor2_${suffix}@revendo.test`;

    const userIds: string[] = [];
    const sellerIds: string[] = [];
    const shopIds: string[] = [];
    let outboxId = '';
    let jobExecId = '';

    try {
      const [admin, buyer1, buyer2, vendor1, vendor2] = await Promise.all([
        prisma.user.create({
          data: {
            email: adminEmail,
            passwordHash,
            displayName: 'E2E Admin',
            role: UserRole.ADMIN,
            status: UserStatus.ACTIVE,
            emailVerifiedAt: new Date(),
          },
        }),
        prisma.user.create({
          data: {
            email: buyer1Email,
            passwordHash,
            displayName: 'E2E Buyer 1',
            role: UserRole.USER,
            status: UserStatus.ACTIVE,
            emailVerifiedAt: new Date(),
          },
        }),
        prisma.user.create({
          data: {
            email: buyer2Email,
            passwordHash,
            displayName: 'E2E Buyer 2',
            role: UserRole.USER,
            status: UserStatus.ACTIVE,
            emailVerifiedAt: new Date(),
          },
        }),
        prisma.user.create({
          data: {
            email: vendor1Email,
            passwordHash,
            displayName: 'E2E Vendor 1',
            role: UserRole.USER,
            status: UserStatus.ACTIVE,
            emailVerifiedAt: new Date(),
          },
        }),
        prisma.user.create({
          data: {
            email: vendor2Email,
            passwordHash,
            displayName: 'E2E Vendor 2',
            role: UserRole.USER,
            status: UserStatus.ACTIVE,
            emailVerifiedAt: new Date(),
          },
        }),
      ]);
      userIds.push(admin.id, buyer1.id, buyer2.id, vendor1.id, vendor2.id);

      const [sp1, sp2] = await Promise.all([
        prisma.sellerProfile.create({
          data: {
            userId: vendor1.id,
            shopName: `E2E Shop 1 ${suffix}`,
            status: SellerStatus.APPROVED,
          },
        }),
        prisma.sellerProfile.create({
          data: {
            userId: vendor2.id,
            shopName: `E2E Shop 2 ${suffix}`,
            status: SellerStatus.APPROVED,
          },
        }),
      ]);
      sellerIds.push(sp1.id, sp2.id);

      const [shop1, shop2] = await Promise.all([
        prisma.shop.create({
          data: {
            sellerProfileId: sp1.id,
            name: `E2E Shop 1 ${suffix}`,
            slug: `e2e-shop1-${suffix}`,
            status: ShopStatus.ACTIVE,
          },
        }),
        prisma.shop.create({
          data: {
            sellerProfileId: sp2.id,
            name: `E2E Shop 2 ${suffix}`,
            slug: `e2e-shop2-${suffix}`,
            status: ShopStatus.ACTIVE,
          },
        }),
      ]);
      shopIds.push(shop1.id, shop2.id);

      const buyerNotif = await prisma.notification.create({
        data: {
          recipientUserId: buyer1.id,
          recipientRole: 'BUYER',
          type: 'ORDER_CREATED',
          title: `Order Confirmed ${suffix}`,
          body: 'Your test order has been confirmed.',
          entityType: 'VendorOrder',
          entityId: `vo_buyer_${suffix}`,
          dedupeKey: `e2e_buyer_notif_${suffix}`,
        },
      });

      const vendorNotif = await prisma.notification.create({
        data: {
          recipientUserId: vendor1.id,
          recipientRole: 'VENDOR',
          type: 'VENDOR_NEW_ORDER',
          title: `New Vendor Order ${suffix}`,
          body: 'A buyer placed a new order in your shop.',
          entityType: 'VendorOrder',
          entityId: `vo_vendor_${suffix}`,
          dedupeKey: `e2e_vendor_notif_${suffix}`,
        },
      });

      const ob = await prisma.outboxEvent.create({
        data: {
          eventType: 'notification.e2e_retry',
          aggregateType: 'Notification',
          aggregateId: `e2e_${suffix}`,
          queueName: 'notifications',
          status: OutboxEventStatus.PUBLISHED,
          publishedAt: new Date(),
          payload: {
            recipientUserId: buyer1.id,
            recipientRole: 'BUYER',
            type: 'E2E_RETRY',
            title: `Retried Notification ${suffix}`,
            body: 'Delivered after admin E2E retry.',
            dedupeKey: `e2e_retried_notif_${suffix}`,
          },
          dedupeKey: `e2e_ob_${suffix}`,
        },
      });
      outboxId = ob.id;

      const je = await prisma.jobExecution.create({
        data: {
          jobKey: `outbox-${ob.id}`,
          queueName: 'notifications',
          jobName: 'notification.e2e_retry',
          outboxEventId: ob.id,
          status: JobExecutionStatus.DEAD_LETTER,
          attemptCount: 3,
          failedAt: new Date(),
          lastError: `Simulated E2E failure ${suffix}`,
        },
      });
      jobExecId = je.id;

      // 1. Buyer 1 notifications, unread badge, mark read, persistence, and non-admin access block
      const buyer1Ctx = await browser.newContext();
      const buyer1Page = await buyer1Ctx.newPage();
      await loginThroughUi(buyer1Page, buyer1Email, password);

      await expect(
        buyer1Page.getByRole('link', { name: /Notifications \(1 unread\)/i }),
      ).toBeVisible();
      await buyer1Page.goto('/notifications');
      await expect(buyer1Page.getByText(`Order Confirmed ${suffix}`)).toBeVisible();
      await buyer1Page.getByRole('button', { name: 'Mark Read' }).first().click();
      await expect(buyer1Page.getByText('Read', { exact: true }).first()).toBeVisible();

      await buyer1Page.reload();
      await expect(buyer1Page.getByText(`Order Confirmed ${suffix}`)).toBeVisible();
      await expect(buyer1Page.getByRole('button', { name: 'Mark Read' })).toHaveCount(0);

      // Ordinary buyer cannot access admin operations API or trigger reconciliation
      const buyerAdminRes = await buyer1Page.request.get(`${API_BASE}/admin/operations/health`);
      expect(buyerAdminRes.status()).toBe(403);
      const buyerReconRes = await buyer1Page.request.post(
        `${API_BASE}/admin/operations/reconciliations/trigger`,
        { data: { runType: 'PAYMENT' } },
      );
      expect([401, 403]).toContain(buyerReconRes.status());
      await buyer1Ctx.close();

      // 2. Buyer 2 empty state and cross-buyer isolation
      const buyer2Ctx = await browser.newContext();
      const buyer2Page = await buyer2Ctx.newPage();
      await loginThroughUi(buyer2Page, buyer2Email, password);
      await buyer2Page.goto('/notifications');
      await expect(buyer2Page.getByText('No notifications')).toBeVisible();
      const crossBuyerRes = await buyer2Page.request.get(
        `${API_BASE}/notifications/${buyerNotif.id}`,
      );
      expect(crossBuyerRes.status()).toBe(404);
      await buyer2Ctx.close();

      // 3. Vendor 1 notifications, navigation to /vendor/orders, mark read, persistence
      const vendor1Ctx = await browser.newContext();
      const vendor1Page = await vendor1Ctx.newPage();
      await loginThroughUi(vendor1Page, vendor1Email, password);
      await vendor1Page.goto('/vendor/notifications');
      await expect(vendor1Page.getByText(`New Vendor Order ${suffix}`)).toBeVisible();
      await expect(vendor1Page.getByRole('link', { name: 'View', exact: true })).toHaveAttribute(
        'href',
        '/vendor/orders',
      );
      await vendor1Page.getByRole('button', { name: 'Mark Read' }).first().click();
      await vendor1Page.reload();
      await expect(vendor1Page.getByRole('button', { name: 'Mark Read' })).toHaveCount(0);
      await vendor1Ctx.close();

      // 4. Vendor 2 cross-vendor isolation
      const vendor2Ctx = await browser.newContext();
      const vendor2Page = await vendor2Ctx.newPage();
      await loginThroughUi(vendor2Page, vendor2Email, password);
      const crossVendorRes = await vendor2Page.request.get(
        `${API_BASE}/notifications/${vendorNotif.id}`,
      );
      expect(crossVendorRes.status()).toBe(404);
      await vendor2Ctx.close();

      // 5. Admin operations dashboard, real Redis/Queue health, failed job inspection & retry + audit
      const adminCtx = await browser.newContext();
      const adminPage = await adminCtx.newPage();
      await loginThroughUi(adminPage, adminEmail, password);
      await adminPage.goto('/admin/operations');

      await expect(
        adminPage.getByRole('heading', { name: 'Operations, Queues & Outbox Reliability' }),
      ).toBeVisible();
      await expect(adminPage.getByText('PostgreSQL: ok')).toBeVisible();
      await expect(adminPage.getByText('Redis: ok')).toBeVisible();
      await expect(adminPage.getByText('BullMQ Queue Health')).toBeVisible();
      await expect(adminPage.getByText(`Simulated E2E failure ${suffix}`)).toBeVisible();

      const jobRow = adminPage.locator('div', {
        hasText: `Simulated E2E failure ${suffix}`,
      });
      await jobRow.getByRole('button', { name: 'Retry Job' }).first().click();
      await expect(adminPage.getByText('Retry job execution succeeded.')).toBeVisible();

      const audit = await prisma.auditLog.findFirst({
        where: {
          actorId: admin.id,
          action: 'ADMIN_JOB_EXECUTION_RETRY_REQUESTED',
          entityId: jobExecId,
        },
      });
      expect(audit).not.toBeNull();
      await adminCtx.close();
    } finally {
      await prisma.notification.deleteMany({
        where: {
          OR: [
            { recipientUserId: { in: userIds } },
            { dedupeKey: { contains: suffix } },
          ],
        },
      });
      if (jobExecId) {
        await prisma.jobExecution.deleteMany({ where: { id: jobExecId } });
      }
      if (outboxId) {
        await prisma.outboxEvent.deleteMany({ where: { id: outboxId } });
      }
      await prisma.auditLog.deleteMany({ where: { actorId: { in: userIds } } });
      await prisma.cart.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.shop.deleteMany({ where: { id: { in: shopIds } } });
      await prisma.sellerProfile.deleteMany({ where: { id: { in: sellerIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      await prisma.$disconnect();
    }
  });
});

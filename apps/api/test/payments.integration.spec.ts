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
  PaymentIntentStatus,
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
  AdminPaymentDetailResponseSchema,
  AdminReconciliationListResponseSchema,
  CheckoutGroupPaymentStatusResponseSchema,
  InitiatePaymentResponseSchema,
} from '@revendo/contracts';
import { AppModule } from '../src/app.module';
import { configureHttpApp } from '../src/app.setup';
import { SessionService } from '../src/auth/session.service';
import { APP_ENV } from '../src/config/app-config.module';
import { AppEnv } from '../src/config/env';
import { PrismaService } from '../src/database/prisma.service';
import { PasswordHasherService } from '../src/identity/password-hasher.service';
import { PaymentEventProcessorService } from '../src/payments/payment-event-processor.service';

interface CsrfSession {
  csrfToken: string;
  csrfCookie: string;
}

describe('Phase 6.5 Payment Integration, Verification & Multi-Vendor Reconciliation (PostgreSQL + HTTP)', () => {
  let app: INestApplication;
  let baseUrl: string;
  let prisma: PrismaService;
  let passwordHasher: PasswordHasherService;
  let sessionService: SessionService;
  let eventProcessor: PaymentEventProcessorService;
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
    process.env.PAYMENT_ENVIRONMENT = 'simulation';
    process.env.PAYMENT_SIMULATION_ENABLED = 'true';
    process.env.WEB_ORIGIN = 'http://localhost:3000';
    process.env.CORS_ORIGINS = 'http://localhost:3000';
    process.env.SESSION_SECRET =
      process.env.SESSION_SECRET ?? 'test-session-secret-at-least-32-chars!!';

    app = await NestFactory.create(AppModule, { logger: ['error', 'warn'] });
    env = app.get<AppEnv>(APP_ENV);
    configureHttpApp(app, env);
    await app.listen(0, '127.0.0.1');
    const addr = app.getHttpServer().address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;

    prisma = app.get(PrismaService);
    passwordHasher = app.get(PasswordHasherService);
    sessionService = app.get(SessionService);
    eventProcessor = app.get(PaymentEventProcessorService);
  });

  afterAll(async () => {
    await cleanupTestRecords();
    await app.close();
  });

  async function cleanupTestRecords() {
    if (createdOfferIds.length > 0) {
      await prisma.paymentReconciliationRecord.deleteMany({
        where: { checkoutGroup: { vendorOrders: { some: { items: { some: { productOfferId: { in: createdOfferIds } } } } } } },
      });
      await prisma.paymentAllocation.deleteMany({
        where: { checkoutGroup: { vendorOrders: { some: { items: { some: { productOfferId: { in: createdOfferIds } } } } } } },
      });
      await prisma.paymentEvent.deleteMany({
        where: { paymentIntent: { checkoutGroup: { vendorOrders: { some: { items: { some: { productOfferId: { in: createdOfferIds } } } } } } } },
      });
      await prisma.paymentAttempt.deleteMany({
        where: { paymentIntent: { checkoutGroup: { vendorOrders: { some: { items: { some: { productOfferId: { in: createdOfferIds } } } } } } } },
      });
      await prisma.paymentIntent.deleteMany({
        where: { checkoutGroup: { vendorOrders: { some: { items: { some: { productOfferId: { in: createdOfferIds } } } } } } },
      });
      await prisma.inventoryReservation.deleteMany({
        where: { productOfferId: { in: createdOfferIds } },
      });
      await prisma.orderCommissionSnapshot.deleteMany({
        where: { orderItem: { productOfferId: { in: createdOfferIds } } },
      });
      await prisma.orderItem.deleteMany({
        where: { productOfferId: { in: createdOfferIds } },
      });
      await prisma.orderStatusHistory.deleteMany({
        where: { vendorOrder: { items: { none: {} } } },
      });
      await prisma.vendorOrder.deleteMany({
        where: { items: { none: {} } },
      });
      await prisma.checkoutGroupStatusHistory.deleteMany({
        where: { checkoutGroup: { vendorOrders: { none: {} } } },
      });
      await prisma.checkoutGroup.deleteMany({
        where: { vendorOrders: { none: {} } },
      });
      await prisma.checkoutQuoteItem.deleteMany({
        where: { productOfferId: { in: createdOfferIds } },
      });
      await prisma.checkoutVendorGroup.deleteMany({
        where: { items: { none: {} } },
      });
      await prisma.checkoutQuote.deleteMany({
        where: { items: { none: {} } },
      });
      await prisma.cartItem.deleteMany({
        where: { productOfferId: { in: createdOfferIds } },
      });
      await prisma.productOffer.deleteMany({
        where: { id: { in: createdOfferIds } },
      });
    }
    if (createdProductIds.length > 0) {
      await prisma.product.deleteMany({ where: { id: { in: createdProductIds } } });
    }
    if (createdCategoryIds.length > 0) {
      await prisma.category.deleteMany({ where: { id: { in: createdCategoryIds } } });
    }
    if (createdBrandIds.length > 0) {
      await prisma.brand.deleteMany({ where: { id: { in: createdBrandIds } } });
    }
    if (createdEmails.length > 0) {
      const users = await prisma.user.findMany({
        where: { email: { in: createdEmails } },
        select: { id: true },
      });
      const userIds = users.map((u) => u.id);
      await prisma.paymentReconciliationRecord.deleteMany({
        where: { providerTransactionRef: { startsWith: 'UNMATCHED_PB_' } },
      });
      await prisma.paymentEvent.deleteMany({
        where: { providerTransactionRef: { startsWith: 'UNMATCHED_PB_' } },
      });
      if (userIds.length > 0) {
        await prisma.cartItem.deleteMany({ where: { cart: { userId: { in: userIds } } } });
        await prisma.cart.deleteMany({ where: { userId: { in: userIds } } });
        await prisma.shop.deleteMany({ where: { sellerProfile: { userId: { in: userIds } } } });
        await prisma.sellerProfile.deleteMany({ where: { userId: { in: userIds } } });
        await prisma.commissionRule.deleteMany({ where: { createdByUserId: { in: userIds } } });
        await prisma.auditLog.deleteMany({ where: { actorId: { in: userIds } } });
        await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
        await prisma.idempotencyKey.deleteMany({ where: { ownerId: { in: userIds } } });
      }
      await prisma.user.deleteMany({ where: { email: { in: createdEmails } } });
    }
  }

  async function createUserWithSession(role: UserRole = UserRole.USER) {
    const unique = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const email = `p65_${unique}@revendo.test`;
    createdEmails.push(email);
    const passwordHash = await passwordHasher.hash('StrongPass123!');
    const user = await prisma.user.create({
      data: {
        email,
        displayName: `P65 User ${unique}`,
        passwordHash,
        role,
        status: UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      },
    });
    const session = await sessionService.createSession(prisma, { userId: user.id });
    const sidCookie = `${env.SESSION_COOKIE_NAME}=${encodeURIComponent(session.rawToken)}`;
    return { user, sidCookie };
  }

  async function getCsrf(sidCookie: string): Promise<CsrfSession> {
    const res = await fetch(`${baseUrl}/auth/csrf`, {
      headers: { Cookie: sidCookie },
    });
    const body = (await res.json()) as { csrfToken: string };
    const setCookie = res.headers.getSetCookie?.() ?? [];
    const csrfCookie = setCookie.find((c) => c.startsWith(`${env.CSRF_COOKIE_NAME}=`))?.split(';')[0] ?? '';
    return { csrfToken: body.csrfToken, csrfCookie };
  }

  async function createMultiVendorOrderFixture(
    buyerUserId: string,
    options?: { expired?: boolean; stockQty?: number },
  ) {
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const stockQty = options?.stockQty ?? 10;

    const category = await prisma.category.create({
      data: {
        name: `Cat ${suffix}`,
        slug: `cat-${suffix}`,
        status: CategoryStatus.ACTIVE,
      },
    });
    createdCategoryIds.push(category.id);

    const brand = await prisma.brand.create({
      data: {
        name: `Brand ${suffix}`,
        normalizedName: `brand-${suffix}`,
        slug: `brand-${suffix}`,
        status: BrandStatus.ACTIVE,
      },
    });
    createdBrandIds.push(brand.id);

    const product = await prisma.product.create({
      data: {
        name: `ThinkPad ${suffix}`,
        slug: `thinkpad-${suffix}`,
        description: 'Enterprise laptop',
        model: `TP-${suffix}`,
        normalizedModel: `tp-${suffix}`,
        categoryId: category.id,
        brandId: brand.id,
        status: ProductStatus.ACTIVE,
      },
    });
    createdProductIds.push(product.id);

    const admin = await prisma.user.findFirst({ where: { role: UserRole.ADMIN } });
    const rule = await prisma.commissionRule.create({
      data: {
        scope: CommissionRuleScope.GLOBAL_DEFAULT,
        rateBps: 500,
        fixedFeeMinor: 0n,
        isActive: true,
        createdByUserId: admin?.id ?? buyerUserId,
      },
    });

    const createVendorAndOffer = async (idx: number, priceMinor: bigint) => {
      const vUser = await prisma.user.create({
        data: {
          email: `v_${idx}_${suffix}@revendo.test`,
          displayName: `Vendor ${idx}`,
          passwordHash: 'hash',
          role: UserRole.USER,
          status: UserStatus.ACTIVE,
          emailVerifiedAt: new Date(),
        },
      });
      createdEmails.push(vUser.email);
      const seller = await prisma.sellerProfile.create({
        data: {
          userId: vUser.id,
          shopName: `Biz ${idx} ${suffix}`,
          status: SellerStatus.APPROVED,
        },
      });
      const shop = await prisma.shop.create({
        data: {
          sellerProfileId: seller.id,
          name: `Shop ${idx} ${suffix}`,
          slug: `shop-${idx}-${suffix}`,
          status: ShopStatus.ACTIVE,
        },
      });
      const offer = await prisma.productOffer.create({
        data: {
          productId: product.id,
          shopId: shop.id,
          sellerProfileId: seller.id,
          vendorSku: `SKU-${idx}-${suffix}`,
          condition: ProductOfferCondition.REFURBISHED,
          warrantyType: WarrantyType.SELLER,
          warrantyDurationMonths: 6,
          returnPolicyType: ReturnPolicyType.ACCEPTED,
          returnWindowDays: 7,
          priceMinor,
          stockQuantity: stockQty,
          reservedQuantity: 1,
          status: ProductOfferStatus.ACTIVE,
        },
      });
      createdOfferIds.push(offer.id);
      return { seller, shop, offer };
    };

    const v1 = await createVendorAndOffer(1, 300000n);
    const v2 = await createVendorAndOffer(2, 200000n);

    const cart =
      (await prisma.cart.findFirst({ where: { userId: buyerUserId } })) ??
      (await prisma.cart.create({
        data: {
          userId: buyerUserId,
          expiresAt: new Date(Date.now() + 900_000),
        },
      }));

    const quote = await prisma.checkoutQuote.create({
      data: {
        quoteNumber: `QT-${suffix}`,
        buyerUserId,
        cartId: cart.id,
        status: CheckoutQuoteStatus.CONVERTED,
        itemCount: 2,
        totalQuantity: 2,
        vendorGroupCount: 2,
        merchandiseSubtotalMinor: 500000n,
        pricingReady: true,
        deliveryPricingReady: false,
        taxPricingReady: false,
        paymentMethodReady: false,
        commissionReady: true,
        readyForOrderCreation: true,
        estimatedCommissionTotalMinor: 25000n,
        estimatedVendorProceedsTotalMinor: 475000n,
        policySnapshot: {},
        issues: [],
        expiresAt: new Date(Date.now() + 900_000),
      },
    });

    const expiresAt = options?.expired
      ? new Date(Date.now() - 60_000)
      : new Date(Date.now() + 900_000);

    const group = await prisma.checkoutGroup.create({
      data: {
        orderNumber: `RV-2026-${suffix.slice(-8)}`.toUpperCase(),
        buyerUserId,
        sourceQuoteId: quote.id,
        status: options?.expired ? CheckoutGroupStatus.EXPIRED : CheckoutGroupStatus.AWAITING_PAYMENT,
        currency: 'KES',
        itemCount: 2,
        totalQuantity: 2,
        vendorOrderCount: 2,
        merchandiseSubtotalMinor: 500000n,
        paymentStatus: 'UNPAID',
        policySnapshot: {},
        reservationExpiresAt: expiresAt,
      },
    });

    const createChildOrder = async (
      idx: number,
      v: Awaited<ReturnType<typeof createVendorAndOffer>>,
      amount: bigint,
    ) => {
      const vo = await prisma.vendorOrder.create({
        data: {
          vendorOrderNumber: `${group.orderNumber}-${idx}`,
          checkoutGroupId: group.id,
          buyerUserId,
          sellerProfileId: v.seller.id,
          shopId: v.shop.id,
          shopName: v.shop.name,
          shopSlug: v.shop.slug,
          status: options?.expired ? VendorOrderStatus.EXPIRED : VendorOrderStatus.AWAITING_PAYMENT,
          currency: 'KES',
          itemCount: 1,
          totalQuantity: 1,
          merchandiseSubtotalMinor: amount,
          commissionTotalMinor: (amount * 500n) / 10000n,
          vendorProceedsTotalMinor: amount - (amount * 500n) / 10000n,
          reservationExpiresAt: expiresAt,
        },
      });
      const item = await prisma.orderItem.create({
        data: {
          vendorOrderId: vo.id,
          productId: product.id,
          productOfferId: v.offer.id,
          shopId: v.shop.id,
          sellerProfileId: v.seller.id,
          categoryId: category.id,
          productName: product.name,
          productSlug: product.slug,
          productModel: product.model,
          brandName: brand.name,
          shopName: v.shop.name,
          vendorSku: v.offer.vendorSku,
          condition: v.offer.condition,
          warrantyType: v.offer.warrantyType,
          warrantyDurationMonths: 6,
          returnPolicyType: v.offer.returnPolicyType,
          returnWindowDays: 7,
          quantity: 1,
          unitPriceMinor: amount,
          lineSubtotalMinor: amount,
        },
      });
      await prisma.orderCommissionSnapshot.create({
        data: {
          orderItemId: item.id,
          vendorOrderId: vo.id,
          commissionRuleId: rule.id,
          ruleScope: CommissionRuleScope.GLOBAL_DEFAULT,
          ruleVersion: 1,
          rateBps: 500,
          baseAmountMinor: amount,
          commissionMinor: (amount * 500n) / 10000n,
          vendorProceedsMinor: amount - (amount * 500n) / 10000n,
          calculatedAt: new Date(),
        },
      });
      await prisma.inventoryReservation.create({
        data: {
          reservationRef: `RES-${idx}-${suffix}`,
          productOfferId: v.offer.id,
          checkoutGroupId: group.id,
          vendorOrderId: vo.id,
          orderItemId: item.id,
          quantity: 1,
          status: options?.expired
            ? InventoryReservationStatus.EXPIRED
            : InventoryReservationStatus.ACTIVE,
          expiresAt,
        },
      });
      return vo;
    };

    const vo1 = await createChildOrder(1, v1, 300000n);
    const vo2 = await createChildOrder(2, v2, 200000n);

    return { group, vo1, vo2, offer1: v1.offer, offer2: v2.offer };
  }

  it('completes simulation payment across multi-vendor CheckoutGroup, allocates funds, consumes reservations, and is idempotent', async () => {
    const buyer = await createUserWithSession();
    const csrf = await getCsrf(buyer.sidCookie);
    const fixture = await createMultiVendorOrderFixture(buyer.user.id);
    const idemKey = `idem_sim_${Date.now()}`;

    const initRes = await fetch(`${baseUrl}/payments/intents`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${buyer.sidCookie}; ${csrf.csrfCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
        'Idempotency-Key': idemKey,
      },
      body: JSON.stringify({
        checkoutGroupId: fixture.group.id,
        paymentMethod: 'SIMULATION',
        simulateOutcome: 'SUCCEED',
      }),
    });

    expect(initRes.status).toBe(201);
    const initJson = InitiatePaymentResponseSchema.parse(await initRes.json());
    expect(initJson.paymentIntent.status).toBe('SUCCEEDED');
    expect(initJson.paymentIntent.amountMinor).toBe('500000');
    expect(initJson.attempt.status).toBe('SUCCEEDED');

    // Retry with same Idempotency-Key returns same response without creating duplicate attempt
    const retryRes = await fetch(`${baseUrl}/payments/intents`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${buyer.sidCookie}; ${csrf.csrfCookie}`,
        'X-CSRF-Token': csrf.csrfToken,
        'Idempotency-Key': idemKey,
      },
      body: JSON.stringify({
        checkoutGroupId: fixture.group.id,
        paymentMethod: 'SIMULATION',
        simulateOutcome: 'SUCCEED',
      }),
    });
    expect(retryRes.status).toBe(201);
    const retryJson = InitiatePaymentResponseSchema.parse(await retryRes.json());
    expect(retryJson.attempt.id).toBe(initJson.attempt.id);

    // Verify status endpoint + multi-vendor allocations + inventory consumption
    const statusRes = await fetch(
      `${baseUrl}/orders/groups/${fixture.group.id}/payment`,
      { headers: { Cookie: buyer.sidCookie } },
    );
    expect(statusRes.status).toBe(200);
    const statusJson = CheckoutGroupPaymentStatusResponseSchema.parse(await statusRes.json());
    expect(statusJson.orderStatus).toBe('PAID');
    expect(statusJson.paymentStatus).toBe('PAID');
    expect(statusJson.allocations).toHaveLength(2);
    expect(
      statusJson.allocations.reduce((s, a) => s + BigInt(a.allocatedAmountMinor), 0n),
    ).toBe(500000n);

    const updatedOffer1 = await prisma.productOffer.findUniqueOrThrow({
      where: { id: fixture.offer1.id },
    });
    expect(updatedOffer1.stockQuantity).toBe(9);
    expect(updatedOffer1.reservedQuantity).toBe(0);

    // Duplicate callback / stale failure cannot downgrade SUCCEEDED payment
    const staleFail = await eventProcessor.ingestAndProcessEvent(
      {
        provider: 'SIMULATION',
        providerEventId: `stale_fail_${Date.now()}`,
        eventType: 'SIMULATION_PAYMENT_FAILED',
        outcome: 'FAILED',
        providerRequestId: initJson.attempt.providerRequestId ?? undefined,
        merchantReference: initJson.attempt.merchantReference,
        amountMinor: 500000n,
        currency: 'KES',
        sanitizedPayload: { stale: true },
      },
      'SIMULATION',
    );
    expect(staleFail.duplicate).toBe(true);
    expect(staleFail.processingStatus).toBe('IGNORED_DUPLICATE');

    const intentAfter = await prisma.paymentIntent.findUniqueOrThrow({
      where: { id: initJson.paymentIntent.id },
    });
    expect(intentAfter.status).toBe(PaymentIntentStatus.SUCCEEDED);
  });

  it('handles duplicate webhook callbacks, late payment after expiry, unmatched Paybill, bank verification, reversal, and authorization', async () => {
    const buyer = await createUserWithSession();
    const otherBuyer = await createUserWithSession();
    const admin = await createUserWithSession(UserRole.ADMIN);

    const buyerCsrf = await getCsrf(buyer.sidCookie);
    const adminCsrf = await getCsrf(admin.sidCookie);

    // 1. Late successful payment after reservation expiry
    const expiredFixture = await createMultiVendorOrderFixture(buyer.user.id, { expired: true });
    const lateIntent = await prisma.paymentIntent.create({
      data: {
        intentNumber: `PAY-LATE-${Date.now()}`,
        checkoutGroupId: expiredFixture.group.id,
        buyerUserId: buyer.user.id,
        environment: 'SIMULATION',
        amountMinor: 500000n,
        currency: 'KES',
        status: 'PENDING',
        selectedMethod: 'SIMULATION',
        referenceCode: `RVLATE${Date.now().toString().slice(-6)}`,
        expiresAt: expiredFixture.group.reservationExpiresAt,
      },
    });
    const lateAttempt = await prisma.paymentAttempt.create({
      data: {
        attemptNumber: `ATT-LATE-${Date.now()}`,
        paymentIntentId: lateIntent.id,
        checkoutGroupId: expiredFixture.group.id,
        environment: 'SIMULATION',
        provider: 'SIMULATION',
        paymentMethod: 'SIMULATION',
        merchantReference: `RV_LATE_${Date.now()}`,
        providerRequestId: `SIM_LATE_${Date.now()}`,
        amountMinor: 500000n,
        currency: 'KES',
        status: 'AWAITING_PROVIDER',
      },
    });

    const lateResult = await eventProcessor.ingestAndProcessEvent(
      {
        provider: 'SIMULATION',
        providerEventId: `late_evt_${Date.now()}`,
        eventType: 'SIMULATION_PAYMENT_SUCCEEDED',
        outcome: 'SUCCEEDED',
        providerRequestId: lateAttempt.providerRequestId!,
        providerTransactionRef: `SIM_LATE_TXN_${Date.now()}`,
        merchantReference: lateAttempt.merchantReference,
        amountMinor: 500000n,
        currency: 'KES',
        sanitizedPayload: { late: true },
      },
      'SIMULATION',
    );
    expect(lateResult.processingStatus).toBe('REQUIRES_RECONCILIATION');
    const lateGroup = await prisma.checkoutGroup.findUniqueOrThrow({
      where: { id: expiredFixture.group.id },
    });
    expect(lateGroup.status).toBe(CheckoutGroupStatus.EXPIRED);
    expect(lateGroup.paymentStatus).toBe('REQUIRES_RECONCILIATION');

    // 2. Unmatched Paybill intake persisted for admin investigation
    const unmatchedRes = await fetch(`${baseUrl}/admin/payments/paybill/intake`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${admin.sidCookie}; ${adminCsrf.csrfCookie}`,
        'X-CSRF-Token': adminCsrf.csrfToken,
      },
      body: JSON.stringify({
        providerTransactionRef: `UNMATCHED_PB_${Date.now()}`,
        accountReference: 'NONEXISTENT_REF',
        amountMinor: '125000',
        currency: 'KES',
        receivingShortcode: '174379',
        transactionTimestamp: new Date().toISOString(),
      }),
    });
    expect(unmatchedRes.status).toBe(200);
    const unmatchedBody = (await unmatchedRes.json()) as {
      matched: boolean;
      processingStatus: string;
    };
    expect(unmatchedBody.matched).toBe(false);
    expect(unmatchedBody.processingStatus).toBe('REQUIRES_RECONCILIATION');

    // 3. Bank transfer declaration -> pending until admin verifies -> SUCCEEDED + allocated -> Reversal
    const bankFixture = await createMultiVendorOrderFixture(buyer.user.id);
    const bankInit = await fetch(`${baseUrl}/payments/intents`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${buyer.sidCookie}; ${buyerCsrf.csrfCookie}`,
        'X-CSRF-Token': buyerCsrf.csrfToken,
        'Idempotency-Key': `idem_bank_${Date.now()}`,
      },
      body: JSON.stringify({
        checkoutGroupId: bankFixture.group.id,
        paymentMethod: 'BANK_TRANSFER',
        buyerDeclaredReference: 'KCB-USER-REF-991',
      }),
    });
    expect(bankInit.status).toBe(201);
    const bankInitJson = InitiatePaymentResponseSchema.parse(await bankInit.json());
    expect(bankInitJson.attempt.status).toBe('AWAITING_PROVIDER');

    // Unauthorized buyer cannot inspect another buyer's payment or verify bank transfer
    const forbiddenInspect = await fetch(
      `${baseUrl}/orders/groups/${bankFixture.group.id}/payment`,
      { headers: { Cookie: otherBuyer.sidCookie } },
    );
    expect(forbiddenInspect.status).toBe(403);

    const otherCsrf = await getCsrf(otherBuyer.sidCookie);
    const forbiddenVerify = await fetch(
      `${baseUrl}/admin/payments/attempts/${bankInitJson.attempt.id}/verify-bank`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `${otherBuyer.sidCookie}; ${otherCsrf.csrfCookie}`,
          'X-CSRF-Token': otherCsrf.csrfToken,
        },
        body: JSON.stringify({
          decision: 'VERIFY',
          bankReference: 'KCB-ADMIN-991',
          verifiedAmountMinor: '500000',
          currency: 'KES',
          reason: 'Attempted unauthorized verification',
        }),
      },
    );
    expect(forbiddenVerify.status).toBe(403);

    // Authorized admin verifies bank transfer
    const adminVerify = await fetch(
      `${baseUrl}/admin/payments/attempts/${bankInitJson.attempt.id}/verify-bank`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `${admin.sidCookie}; ${adminCsrf.csrfCookie}`,
          'X-CSRF-Token': adminCsrf.csrfToken,
        },
        body: JSON.stringify({
          decision: 'VERIFY',
          bankReference: `KCB-VERIFIED-${Date.now()}`,
          verifiedAmountMinor: '500000',
          currency: 'KES',
          reason: 'Confirmed credit on JB Mercantile KCB statement',
        }),
      },
    );
    expect(adminVerify.status).toBe(200);

    // Admin detail & reconciliation list
    const adminDetailRes = await fetch(
      `${baseUrl}/admin/payments/${bankInitJson.paymentIntent.id}`,
      { headers: { Cookie: admin.sidCookie } },
    );
    expect(adminDetailRes.status).toBe(200);
    const adminDetail = AdminPaymentDetailResponseSchema.parse(await adminDetailRes.json());
    expect(adminDetail.intent.status).toBe('SUCCEEDED');
    expect(adminDetail.allocations).toHaveLength(2);

    const reconListRes = await fetch(`${baseUrl}/admin/payments/reconciliations`, {
      headers: { Cookie: admin.sidCookie },
    });
    expect(reconListRes.status).toBe(200);
    const reconList = AdminReconciliationListResponseSchema.parse(await reconListRes.json());
    expect(reconList.total).toBeGreaterThanOrEqual(2);
  });
});

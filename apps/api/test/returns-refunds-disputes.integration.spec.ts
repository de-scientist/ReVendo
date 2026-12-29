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
  FulfillmentMethod,
  FulfillmentStatus,
  InventoryReservationStatus,
  PaymentAllocationStatus,
  PaymentAttemptStatus,
  PaymentEnvironment,
  PaymentIntentStatus,
  PaymentMethod,
  PaymentProvider,
  ProductOfferCondition,
  ProductOfferStatus,
  ProductStatus,
  ReturnInspectionOutcome,
  ReturnPolicyType,
  ReturnRequestStatus,
  SellerStatus,
  ShopStatus,
  UserRole,
  UserStatus,
  VendorOrderStatus,
  WarrantyType,
} from '@prisma/client';
import { AppModule } from '../src/app.module';
import { configureHttpApp } from '../src/app.setup';
import { SessionService } from '../src/auth/session.service';
import { APP_ENV } from '../src/config/app-config.module';
import { AppEnv } from '../src/config/env';
import { PrismaService } from '../src/database/prisma.service';
import { InventoryService } from '../src/inventory/inventory.service';

interface CsrfSession {
  csrfToken: string;
  csrfCookie: string;
}

describe('Phase 6.7 Returns, Refunds, Disputes & Controlled Restocking (PostgreSQL + HTTP)', () => {
  let app: INestApplication;
  let baseUrl: string;
  let prisma: PrismaService;
  let sessionService: SessionService;
  let inventoryService: InventoryService;
  let env: AppEnv;

  const createdUserIds: string[] = [];
  const createdProductIds: string[] = [];
  const createdCategoryIds: string[] = [];
  const createdBrandIds: string[] = [];
  const createdOfferIds: string[] = [];
  const createdGroupIds: string[] = [];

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
    process.env.REFUNDS_LIVE_ENABLED = 'false';
    process.env.REFUND_ENVIRONMENT = 'simulation';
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
    sessionService = app.get(SessionService);
    inventoryService = app.get(InventoryService);
  }, 30_000);

  afterAll(async () => {
    if (prisma) {
      try {
        if (createdGroupIds.length > 0) {
        await prisma.inventoryAdjustment.deleteMany({
          where: { returnRequest: { checkoutGroupId: { in: createdGroupIds } } },
        });
        await prisma.disputeResolution.deleteMany({
          where: { dispute: { checkoutGroupId: { in: createdGroupIds } } },
        });
        await prisma.disputeEvent.deleteMany({
          where: { dispute: { checkoutGroupId: { in: createdGroupIds } } },
        });
        await prisma.disputeEvidence.deleteMany({
          where: { dispute: { checkoutGroupId: { in: createdGroupIds } } },
        });
        await prisma.dispute.deleteMany({
          where: { checkoutGroupId: { in: createdGroupIds } },
        });
        await prisma.refundReconciliationRecord.deleteMany({
          where: { refund: { checkoutGroupId: { in: createdGroupIds } } },
        });
        await prisma.refundEvent.deleteMany({
          where: { refund: { checkoutGroupId: { in: createdGroupIds } } },
        });
        await prisma.refundAttempt.deleteMany({
          where: { refund: { checkoutGroupId: { in: createdGroupIds } } },
        });
        await prisma.refundAuthorization.deleteMany({
          where: { refund: { checkoutGroupId: { in: createdGroupIds } } },
        });
        await prisma.refundItem.deleteMany({
          where: { refund: { checkoutGroupId: { in: createdGroupIds } } },
        });
        await prisma.refund.deleteMany({
          where: { checkoutGroupId: { in: createdGroupIds } },
        });
        await prisma.returnEvidence.deleteMany({
          where: { returnRequest: { checkoutGroupId: { in: createdGroupIds } } },
        });
        await prisma.returnEvent.deleteMany({
          where: { returnRequest: { checkoutGroupId: { in: createdGroupIds } } },
        });
        await prisma.returnItem.deleteMany({
          where: { returnRequest: { checkoutGroupId: { in: createdGroupIds } } },
        });
        await prisma.returnRequest.deleteMany({
          where: { checkoutGroupId: { in: createdGroupIds } },
        });
        await prisma.fulfillmentEvent.deleteMany({
          where: { fulfillment: { checkoutGroupId: { in: createdGroupIds } } },
        });
        await prisma.fulfillment.deleteMany({
          where: { checkoutGroupId: { in: createdGroupIds } },
        });
        await prisma.paymentAllocation.deleteMany({
          where: { checkoutGroupId: { in: createdGroupIds } },
        });
        await prisma.paymentEvent.deleteMany({
          where: { paymentIntent: { checkoutGroupId: { in: createdGroupIds } } },
        });
        await prisma.paymentAttempt.deleteMany({
          where: { checkoutGroupId: { in: createdGroupIds } },
        });
        await prisma.paymentIntent.deleteMany({
          where: { checkoutGroupId: { in: createdGroupIds } },
        });
        await prisma.inventoryReservation.deleteMany({
          where: { checkoutGroupId: { in: createdGroupIds } },
        });
        await prisma.orderItem.deleteMany({
          where: { vendorOrder: { checkoutGroupId: { in: createdGroupIds } } },
        });
        await prisma.orderStatusHistory.deleteMany({
          where: { vendorOrder: { checkoutGroupId: { in: createdGroupIds } } },
        });
        await prisma.vendorOrder.deleteMany({
          where: { checkoutGroupId: { in: createdGroupIds } },
        });
        await prisma.checkoutGroupStatusHistory.deleteMany({
          where: { checkoutGroupId: { in: createdGroupIds } },
        });
        await prisma.checkoutGroup.deleteMany({
          where: { id: { in: createdGroupIds } },
        });
      }
      if (createdUserIds.length > 0) {
        await prisma.auditLog.deleteMany({ where: { actorId: { in: createdUserIds } } });
        await prisma.checkoutQuoteItem.deleteMany({
          where: { quote: { buyerUserId: { in: createdUserIds } } },
        });
        await prisma.checkoutVendorGroup.deleteMany({
          where: { quote: { buyerUserId: { in: createdUserIds } } },
        });
        await prisma.checkoutQuote.deleteMany({
          where: { buyerUserId: { in: createdUserIds } },
        });
        await prisma.cart.deleteMany({ where: { userId: { in: createdUserIds } } });
        await prisma.session.deleteMany({ where: { userId: { in: createdUserIds } } });
      }
      if (createdOfferIds.length > 0) {
        await prisma.productOffer.deleteMany({ where: { id: { in: createdOfferIds } } });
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
      if (createdUserIds.length > 0) {
        await prisma.shop.deleteMany({
          where: { sellerProfile: { userId: { in: createdUserIds } } },
        });
        await prisma.sellerProfile.deleteMany({
          where: { userId: { in: createdUserIds } },
        });
        await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
      }
      } catch {
        // Phase 6.8 immutable JournalEntry/JournalLine/FinancialHold records use ON DELETE RESTRICT.
      }
    }
    if (app) {
      await app.close();
    }
  });

  async function issueCsrf(): Promise<CsrfSession> {
    const res = await fetch(`${baseUrl}/auth/csrf`);
    const body = (await res.json()) as { csrfToken: string };
    const setCookie = res.headers.get('set-cookie') ?? '';
    const match = /revendo_csrf=([^;]+)/.exec(setCookie);
    return {
      csrfToken: body.csrfToken,
      csrfCookie: match ? `revendo_csrf=${match[1]}` : '',
    };
  }

  async function authCookieFor(userId: string): Promise<string> {
    const { rawToken } = await sessionService.createSession(prisma, { userId });
    return `${env.SESSION_COOKIE_NAME}=${rawToken}`;
  }

  async function apiRequest(
    method: string,
    pathUrl: string,
    sessionCookie: string,
    body?: unknown,
  ) {
    const headers: Record<string, string> = {
      Cookie: sessionCookie,
    };
    if (method !== 'GET') {
      const csrf = await issueCsrf();
      headers['Content-Type'] = 'application/json';
      headers['x-csrf-token'] = csrf.csrfToken;
      headers.Cookie = `${sessionCookie}; ${csrf.csrfCookie}`;
    }
    const res = await fetch(`${baseUrl}${pathUrl}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    const json = text ? (JSON.parse(text) as unknown) : null;
    return { status: res.status, json };
  }

  it('enforces full return, refund simulation, dispute visibility, and controlled restocking invariants', async () => {
    const stamp = Date.now().toString(36);
    const buyer = await prisma.user.create({
      data: {
        email: `p67-buyer-${stamp}@test.local`,
        passwordHash: 'hash',
        displayName: 'P67 Buyer',
        role: UserRole.USER,
        status: UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      },
    });
    const otherBuyer = await prisma.user.create({
      data: {
        email: `p67-other-${stamp}@test.local`,
        passwordHash: 'hash',
        displayName: 'P67 Other Buyer',
        role: UserRole.USER,
        status: UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      },
    });
    const vendorUser = await prisma.user.create({
      data: {
        email: `p67-vendor-${stamp}@test.local`,
        passwordHash: 'hash',
        displayName: 'P67 Vendor',
        role: UserRole.USER,
        status: UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      },
    });
    const otherVendorUser = await prisma.user.create({
      data: {
        email: `p67-vendor2-${stamp}@test.local`,
        passwordHash: 'hash',
        displayName: 'P67 Vendor 2',
        role: UserRole.USER,
        status: UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      },
    });
    const adminUser = await prisma.user.create({
      data: {
        email: `p67-admin-${stamp}@test.local`,
        passwordHash: 'hash',
        displayName: 'P67 Admin',
        role: UserRole.ADMIN,
        status: UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      },
    });
    createdUserIds.push(buyer.id, otherBuyer.id, vendorUser.id, otherVendorUser.id, adminUser.id);

    const seller = await prisma.sellerProfile.create({
      data: { userId: vendorUser.id, shopName: `Shop ${stamp}`, status: SellerStatus.APPROVED },
    });
    const shop = await prisma.shop.create({
      data: {
        sellerProfileId: seller.id,
        name: `Shop ${stamp}`,
        slug: `shop-${stamp}`,
        status: ShopStatus.ACTIVE,
      },
    });
    const otherSeller = await prisma.sellerProfile.create({
      data: {
        userId: otherVendorUser.id,
        shopName: `Other Shop ${stamp}`,
        status: SellerStatus.APPROVED,
      },
    });
    await prisma.shop.create({
      data: {
        sellerProfileId: otherSeller.id,
        name: `Other Shop ${stamp}`,
        slug: `other-shop-${stamp}`,
        status: ShopStatus.ACTIVE,
      },
    });

    const cat = await prisma.category.create({
      data: { slug: `cat-${stamp}`, name: `Cat ${stamp}`, status: CategoryStatus.ACTIVE },
    });
    createdCategoryIds.push(cat.id);
    const brand = await prisma.brand.create({
      data: {
        name: `Brand ${stamp}`,
        normalizedName: `brand-${stamp}`,
        slug: `brand-${stamp}`,
        status: BrandStatus.ACTIVE,
      },
    });
    createdBrandIds.push(brand.id);
    const product = await prisma.product.create({
      data: {
        name: `ThinkPad P67 ${stamp}`,
        slug: `thinkpad-p67-${stamp}`,
        description: 'Enterprise laptop',
        brandId: brand.id,
        model: 'X1',
        normalizedModel: 'x1',
        categoryId: cat.id,
        status: ProductStatus.ACTIVE,
      },
    });
    createdProductIds.push(product.id);

    // Physical stock starts at 10; 2 units were sold and consumed at handover -> stockQuantity = 8
    const offer = await prisma.productOffer.create({
      data: {
        sellerProfileId: seller.id,
        shopId: shop.id,
        productId: product.id,
        vendorSku: `SKU-${stamp}`,
        priceMinor: 50000n,
        currency: 'KES',
        stockQuantity: 8,
        reservedQuantity: 0,
        condition: ProductOfferCondition.NEW,
        status: ProductOfferStatus.ACTIVE,
        warrantyType: WarrantyType.MANUFACTURER,
        returnPolicyType: ReturnPolicyType.ACCEPTED,
        returnWindowDays: 14,
      },
    });
    createdOfferIds.push(offer.id);

    const cart = await prisma.cart.create({
      data: {
        userId: buyer.id,
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    const quote = await prisma.checkoutQuote.create({
      data: {
        quoteNumber: `QT-${stamp}`,
        buyerUserId: buyer.id,
        cartId: cart.id,
        status: CheckoutQuoteStatus.CONVERTED,
        itemCount: 1,
        totalQuantity: 2,
        vendorGroupCount: 1,
        merchandiseSubtotalMinor: 100000n,
        pricingReady: true,
        deliveryPricingReady: true,
        taxPricingReady: true,
        paymentMethodReady: true,
        commissionReady: true,
        readyForOrderCreation: true,
        policySnapshot: {},
        issues: [],
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });

    const group = await prisma.checkoutGroup.create({
      data: {
        orderNumber: `ORD-${stamp}`,
        buyerUserId: buyer.id,
        sourceQuoteId: quote.id,
        status: CheckoutGroupStatus.PAID,
        itemCount: 1,
        totalQuantity: 2,
        vendorOrderCount: 1,
        merchandiseSubtotalMinor: 100000n,
        paymentStatus: 'PAID',
        policySnapshot: {},
        reservationExpiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    createdGroupIds.push(group.id);

    const vo = await prisma.vendorOrder.create({
      data: {
        vendorOrderNumber: `VO-${stamp}`,
        checkoutGroupId: group.id,
        buyerUserId: buyer.id,
        sellerProfileId: seller.id,
        shopId: shop.id,
        shopName: shop.name,
        shopSlug: shop.slug,
        status: VendorOrderStatus.COMPLETED,
        itemCount: 1,
        totalQuantity: 2,
        merchandiseSubtotalMinor: 100000n,
        commissionTotalMinor: 5000n,
        vendorProceedsTotalMinor: 95000n,
        reservationExpiresAt: new Date(Date.now() + 86_400_000),
      },
    });

    const oi = await prisma.orderItem.create({
      data: {
        vendorOrderId: vo.id,
        productId: product.id,
        productOfferId: offer.id,
        shopId: shop.id,
        sellerProfileId: seller.id,
        categoryId: cat.id,
        productName: product.name,
        productSlug: product.slug,
        productModel: product.model,
        brandName: brand.name,
        shopName: shop.name,
        vendorSku: offer.vendorSku,
        condition: ProductOfferCondition.NEW,
        warrantyType: WarrantyType.MANUFACTURER,
        returnPolicyType: ReturnPolicyType.ACCEPTED,
        returnWindowDays: 14,
        quantity: 2,
        unitPriceMinor: 50000n,
        lineSubtotalMinor: 100000n,
      },
    });

    const reservation = await prisma.inventoryReservation.create({
      data: {
        reservationRef: `RES-${stamp}`,
        productOfferId: offer.id,
        checkoutGroupId: group.id,
        vendorOrderId: vo.id,
        orderItemId: oi.id,
        quantity: 2,
        status: InventoryReservationStatus.CONSUMED,
        expiresAt: new Date(Date.now() + 86_400_000),
        committedAt: new Date(),
        consumedAt: new Date(),
      },
    });

    const intent = await prisma.paymentIntent.create({
      data: {
        intentNumber: `PI-${stamp}`,
        checkoutGroupId: group.id,
        buyerUserId: buyer.id,
        environment: PaymentEnvironment.SIMULATION,
        amountMinor: 100000n,
        capturedAmountMinor: 100000n,
        status: PaymentIntentStatus.SUCCEEDED,
        selectedMethod: PaymentMethod.SIMULATION,
        referenceCode: `REF-${stamp}`,
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });

    const attempt = await prisma.paymentAttempt.create({
      data: {
        attemptNumber: `PA-${stamp}`,
        paymentIntentId: intent.id,
        checkoutGroupId: group.id,
        environment: PaymentEnvironment.SIMULATION,
        provider: PaymentProvider.SIMULATION,
        paymentMethod: PaymentMethod.SIMULATION,
        merchantReference: `MREF-${stamp}`,
        amountMinor: 100000n,
        status: PaymentAttemptStatus.SUCCEEDED,
      },
    });

    const allocation = await prisma.paymentAllocation.create({
      data: {
        paymentIntentId: intent.id,
        paymentAttemptId: attempt.id,
        checkoutGroupId: group.id,
        vendorOrderId: vo.id,
        allocatedAmountMinor: 100000n,
        status: PaymentAllocationStatus.ALLOCATED,
      },
    });

    await prisma.fulfillment.create({
      data: {
        fulfillmentNumber: `FUL-${stamp}`,
        vendorOrderId: vo.id,
        checkoutGroupId: group.id,
        buyerUserId: buyer.id,
        sellerProfileId: seller.id,
        shopId: shop.id,
        method: FulfillmentMethod.DELIVERY,
        status: FulfillmentStatus.COMPLETED,
        deliveredAt: new Date(),
        completedAt: new Date(),
        inventoryConsumedAt: new Date(),
      },
    });

    const buyerCookie = await authCookieFor(buyer.id);
    const otherBuyerCookie = await authCookieFor(otherBuyer.id);
    const vendorCookie = await authCookieFor(vendorUser.id);
    const otherVendorCookie = await authCookieFor(otherVendorUser.id);
    const adminCookie = await authCookieFor(adminUser.id);

    // 1. Unauthorized buyer & excess quantity checks
    const unauthElig = await apiRequest(
      'GET',
      `/orders/${vo.id}/returns/eligibility`,
      otherBuyerCookie,
    );
    expect(unauthElig.status).toBe(404);

    const excessRet = await apiRequest('POST', `/orders/${vo.id}/returns`, buyerCookie, {
      reason: 'DEFECTIVE_PRODUCT',
      explanation: 'Screen flickers on both units.',
      requestedResolution: 'FULL_REFUND',
      items: [{ orderItemId: oi.id, quantity: 3 }],
    });
    expect(excessRet.status).toBe(409);

    // 2. Buyer creates partial return (1 of 2 units)
    const createRet = await apiRequest('POST', `/orders/${vo.id}/returns`, buyerCookie, {
      reason: 'DEFECTIVE_PRODUCT',
      explanation: 'One unit has a dead HDMI port.',
      requestedResolution: 'PARTIAL_REFUND',
      items: [{ orderItemId: oi.id, quantity: 1 }],
    });
    expect(createRet.status).toBe(201);
    const returnDoc = createRet.json as {
      id: string;
      status: ReturnRequestStatus;
      items: Array<{ id: string }>;
    };
    expect(returnDoc.status).toBe('SUBMITTED');
    const returnItemId = returnDoc.items[0].id;

    // Stock MUST NOT change on return request
    const offerAfterReq = await prisma.productOffer.findUniqueOrThrow({ where: { id: offer.id } });
    expect(offerAfterReq.stockQuantity).toBe(8);

    // 3. Cross-vendor access attempt is blocked
    const crossVendor = await apiRequest(
      'GET',
      `/vendors/me/returns/${returnDoc.id}`,
      otherVendorCookie,
    );
    expect(crossVendor.status).toBe(404);

    // 4. Vendor approves, receives, and inspects -> APPROVED_FOR_RESTOCK
    const approveRes = await apiRequest(
      'POST',
      `/vendors/me/returns/${returnDoc.id}/approve`,
      vendorCookie,
      { note: 'Approved for return inspection.' },
    );
    expect(approveRes.status).toBe(200);

    // Buyer cannot withdraw after approval (invalid transition)
    const withdrawAfterApprove = await apiRequest(
      'POST',
      `/returns/${returnDoc.id}/withdraw`,
      buyerCookie,
      {},
    );
    expect(withdrawAfterApprove.status).toBe(409);

    const receiveRes = await apiRequest(
      'POST',
      `/vendors/me/returns/${returnDoc.id}/receive`,
      vendorCookie,
      { items: [{ returnItemId, receivedQuantity: 1 }] },
    );
    expect(receiveRes.status).toBe(200);

    // Physical receipt MUST NOT restock
    expect(
      (await prisma.productOffer.findUniqueOrThrow({ where: { id: offer.id } })).stockQuantity,
    ).toBe(8);

    const inspectRes = await apiRequest(
      'POST',
      `/vendors/me/returns/${returnDoc.id}/inspect`,
      vendorCookie,
      {
        items: [
          {
            returnItemId,
            inspectedQuantity: 1,
            acceptedQuantity: 1,
            rejectedQuantity: 0,
            inspectionOutcome: ReturnInspectionOutcome.APPROVED_FOR_RESTOCK,
            inspectionNote: 'Sealed unit verified intact.',
          },
        ],
      },
    );
    expect(inspectRes.status).toBe(200);

    // Inspection MUST NOT restock automatically
    expect(
      (await prisma.productOffer.findUniqueOrThrow({ where: { id: offer.id } })).stockQuantity,
    ).toBe(8);

    // 5. Controlled Inventory Restock Authorization (idempotent & bounded)
    const restockRes = await apiRequest(
      'POST',
      `/admin/returns/items/${returnItemId}/restock`,
      adminCookie,
      {
        quantity: 1,
        authorizationNote: 'Admin authorized restock of 1 unit.',
        idempotencyKey: `restock-${stamp}`,
      },
    );
    expect(restockRes.status).toBe(200);
    expect(
      (await prisma.productOffer.findUniqueOrThrow({ where: { id: offer.id } })).stockQuantity,
    ).toBe(9);

    // Duplicate restock with same idempotencyKey is idempotent (no double increment)
    const dupRestock = await apiRequest(
      'POST',
      `/admin/returns/items/${returnItemId}/restock`,
      adminCookie,
      {
        quantity: 1,
        authorizationNote: 'Replay',
        idempotencyKey: `restock-${stamp}`,
      },
    );
    expect(dupRestock.status).toBe(200);
    expect(
      (await prisma.productOffer.findUniqueOrThrow({ where: { id: offer.id } })).stockQuantity,
    ).toBe(9);

    // Excess restock with new key is blocked
    const excessRestock = await apiRequest(
      'POST',
      `/admin/returns/items/${returnItemId}/restock`,
      adminCookie,
      {
        quantity: 1,
        authorizationNote: 'Second unit attempt',
        idempotencyKey: `restock-${stamp}-2`,
      },
    );
    expect(excessRestock.status).toBe(409);

    // Original InventoryReservation remains CONSUMED and reconciliation is clean
    const resCheck = await prisma.inventoryReservation.findUniqueOrThrow({
      where: { id: reservation.id },
    });
    expect(resCheck.status).toBe(InventoryReservationStatus.CONSUMED);
    const recon = await inventoryService.reconcileReservedQuantities(adminUser.id);
    expect(recon.discrepanciesFound).toBe(0);

    // 6. Refund calculation, authorization, simulation & callback mismatch reconciliation
    const createRefundRes = await apiRequest('POST', '/admin/refunds', adminCookie, {
      vendorOrderId: vo.id,
      returnRequestId: returnDoc.id,
      reason: 'APPROVED_PARTIAL_RETURN',
      items: [{ orderItemId: oi.id, returnItemId, quantity: 1 }],
    });
    expect(createRefundRes.status).toBe(201);
    const refundDoc = createRefundRes.json as {
      id: string;
      totalAmountMinor: string;
      liveExecutionEnabled: boolean;
      paymentAllocationId: string;
    };
    expect(refundDoc.totalAmountMinor).toBe('50000');
    expect(refundDoc.liveExecutionEnabled).toBe(false);
    expect(refundDoc.paymentAllocationId).toBe(allocation.id);

    const approveRf = await apiRequest(
      'POST',
      `/admin/refunds/${refundDoc.id}/approve`,
      adminCookie,
      { note: 'Approved' },
    );
    expect(approveRf.status).toBe(200);

    const authRf = await apiRequest(
      'POST',
      `/admin/refunds/${refundDoc.id}/authorize`,
      adminCookie,
      { authorizationReason: 'Scoped authorization', idempotencyKey: `auth-${stamp}` },
    );
    expect(authRf.status).toBe(200);

    // Delayed confirmation -> callback with amount mismatch -> RECONCILIATION_REQUIRED
    const simDelay = await apiRequest(
      'POST',
      `/admin/refunds/${refundDoc.id}/simulate-execution`,
      adminCookie,
      { provider: 'SIMULATION', simulationMode: 'DELAYED_PENDING' },
    );
    expect(simDelay.status).toBe(200);
    const attemptRef = (
      simDelay.json as { attempts: Array<{ merchantReference: string }> }
    ).attempts[0].merchantReference;

    const mismatchCb = await apiRequest(
      'POST',
      '/admin/refunds/simulation-callback',
      adminCookie,
      {
        provider: 'SIMULATION',
        providerEventId: `EV-MISMATCH-${stamp}`,
        merchantReference: attemptRef,
        status: 'SUCCEEDED',
        observedAmountMinor: '40000',
        currency: 'KES',
      },
    );
    expect(mismatchCb.status).toBe(200);
    expect((mismatchCb.json as { refund: { status: string } }).refund.status).toBe(
      'RECONCILIATION_REQUIRED',
    );

    // 7. Dispute & Evidence visibility restrictions
    const openDsp = await apiRequest('POST', `/returns/${returnDoc.id}/disputes`, buyerCookie, {
      category: 'RETURN_DISPUTE',
      title: 'Shipping cost dispute',
      description: 'Disputing return shipping allocation.',
    });
    expect(openDsp.status).toBe(201);
    const disputeId = (openDsp.json as { id: string }).id;

    // Vendor submits VENDOR_AND_ADMIN evidence -> buyer must NOT see it
    const vendorEvi = await apiRequest(
      'POST',
      `/vendors/me/disputes/${disputeId}/evidence`,
      vendorCookie,
      {
        evidenceType: 'INSPECTION_DOCUMENT',
        visibility: 'VENDOR_AND_ADMIN',
        fileReference: 'vendor-internal-doc.pdf',
      },
    );
    expect(vendorEvi.status).toBe(201);

    const buyerDspView = await apiRequest('GET', `/disputes/${disputeId}`, buyerCookie);
    expect(buyerDspView.status).toBe(200);
    expect((buyerDspView.json as { evidence: unknown[] }).evidence).toHaveLength(0);

    const adminDspView = await apiRequest('GET', `/admin/disputes/${disputeId}`, adminCookie);
    expect(adminDspView.status).toBe(200);
    expect((adminDspView.json as { evidence: unknown[] }).evidence).toHaveLength(1);

    const resolveDsp = await apiRequest(
      'POST',
      `/admin/disputes/${disputeId}/resolve`,
      adminCookie,
      {
        outcome: 'FAVOR_BUYER_PARTIAL_REFUND_ELIGIBLE',
        rationale: 'Evidence reviewed and resolved by admin.',
        financialConsequence: 'Eligible for partial refund only.',
        returnConsequence: 'Return remains inspected.',
        inventoryConsequence: 'No further restock.',
      },
    );
    expect(resolveDsp.status).toBe(200);

    // Duplicate resolution is blocked
    const dupResolve = await apiRequest(
      'POST',
      `/admin/disputes/${disputeId}/resolve`,
      adminCookie,
      {
        outcome: 'DISMISSED',
        rationale: 'Duplicate attempt',
        financialConsequence: 'None',
        returnConsequence: 'None',
        inventoryConsequence: 'None',
      },
    );
    expect(dupResolve.status).toBe(409);
  });
});

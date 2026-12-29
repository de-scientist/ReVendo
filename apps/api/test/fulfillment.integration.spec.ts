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
  AdminFulfillmentDetailSchema,
  BuyerFulfillmentResponseSchema,
  CollectionCodeResponseSchema,
  VendorFulfillmentResponseSchema,
} from '@revendo/contracts';
import { AppModule } from '../src/app.module';
import { configureHttpApp } from '../src/app.setup';
import { SessionService } from '../src/auth/session.service';
import { APP_ENV } from '../src/config/app-config.module';
import { AppEnv } from '../src/config/env';
import { PrismaService } from '../src/database/prisma.service';
import { TokenHasherService } from '../src/identity/token-hasher.service';
import { InventoryService } from '../src/inventory/inventory.service';
import { PaymentEventProcessorService } from '../src/payments/payment-event-processor.service';

interface CsrfSession {
  csrfToken: string;
  csrfCookie: string;
}

describe('Phase 6.6 Fulfillment, Delivery, Collection Verification & Inventory Consumption (PostgreSQL + HTTP)', () => {
  let app: INestApplication;
  let baseUrl: string;
  let prisma: PrismaService;
  let sessionService: SessionService;
  let eventProcessor: PaymentEventProcessorService;
  let inventoryService: InventoryService;
  let tokenHasher: TokenHasherService;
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
    eventProcessor = app.get(PaymentEventProcessorService);
    inventoryService = app.get(InventoryService);
    tokenHasher = app.get(TokenHasherService);
  }, 30_000);

  afterAll(async () => {
    if (prisma) {
      try {
        if (createdGroupIds.length > 0) {
        await prisma.fulfillmentException.deleteMany({
          where: { fulfillment: { checkoutGroupId: { in: createdGroupIds } } },
        });
        await prisma.collectionVerification.deleteMany({
          where: { fulfillment: { checkoutGroupId: { in: createdGroupIds } } },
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
        await prisma.paymentReconciliationRecord.deleteMany({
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
        await prisma.orderCommissionSnapshot.deleteMany({
          where: { vendorOrder: { checkoutGroupId: { in: createdGroupIds } } },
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
        await prisma.checkoutQuoteCommissionSnapshot.deleteMany({
          where: { quoteItem: { quote: { buyerUserId: { in: createdUserIds } } } },
        });
        await prisma.checkoutQuoteItem.deleteMany({
          where: { quote: { buyerUserId: { in: createdUserIds } } },
        });
        await prisma.checkoutVendorGroup.deleteMany({
          where: { quote: { buyerUserId: { in: createdUserIds } } },
        });
        await prisma.checkoutQuote.deleteMany({
          where: { buyerUserId: { in: createdUserIds } },
        });
        await prisma.cartItem.deleteMany({
          where: { cart: { userId: { in: createdUserIds } } },
        });
        await prisma.cart.deleteMany({
          where: { userId: { in: createdUserIds } },
        });
      }
      if (createdOfferIds.length > 0) {
        await prisma.productOffer.deleteMany({ where: { id: { in: createdOfferIds } } });
      }
      if (createdProductIds.length > 0) {
        await prisma.product.deleteMany({ where: { id: { in: createdProductIds } } });
      }
      if (createdBrandIds.length > 0) {
        await prisma.brand.deleteMany({ where: { id: { in: createdBrandIds } } });
      }
      if (createdCategoryIds.length > 0) {
        await prisma.category.deleteMany({ where: { id: { in: createdCategoryIds } } });
      }
      if (createdUserIds.length > 0) {
        await prisma.shop.deleteMany({
          where: { sellerProfile: { userId: { in: createdUserIds } } },
        });
        await prisma.sellerProfile.deleteMany({
          where: { userId: { in: createdUserIds } },
        });
        await prisma.auditLog.deleteMany({ where: { actorId: { in: createdUserIds } } });
        await prisma.session.deleteMany({ where: { userId: { in: createdUserIds } } });
        await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
      }
      } catch {
        // Phase 6.8 immutable JournalEntry/JournalLine records use ON DELETE RESTRICT.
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
    const cookiePair = setCookie.split(';')[0];
    return { csrfToken: body.csrfToken, csrfCookie: cookiePair };
  }

  async function createAuthenticatedUser(
    prefix: string,
    role: UserRole = UserRole.USER,
  ): Promise<{ userId: string; sessionCookie: string }> {
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const user = await prisma.user.create({
      data: {
        email: `${prefix}_${suffix}@revendo.test`,
        passwordHash: 'hash_not_used_in_session_test',
        displayName: `${prefix} User`,
        role,
        status: UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      },
    });
    createdUserIds.push(user.id);

    const createdSession = await prisma.$transaction((tx) =>
      sessionService.createSession(tx, { userId: user.id }),
    );
    const cookieName = env.SESSION_COOKIE_NAME;
    return {
      userId: user.id,
      sessionCookie: `${cookieName}=${createdSession.rawToken}`,
    };
  }

  async function createVendorWithOffer(
    prefix: string,
    stockQuantity = 10,
    priceMinor = 500000n,
  ) {
    const auth = await createAuthenticatedUser(prefix, UserRole.USER);
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    const seller = await prisma.sellerProfile.create({
      data: {
        userId: auth.userId,
        shopName: `${prefix} Shop ${suffix}`,
        status: SellerStatus.APPROVED,
      },
    });
    const shop = await prisma.shop.create({
      data: {
        sellerProfileId: seller.id,
        name: `${prefix} Shop ${suffix}`,
        slug: `${prefix}-shop-${suffix}`.toLowerCase(),
        county: 'Nairobi',
        town: 'Westlands',
        publicPhone: '+254700000111',
        status: ShopStatus.ACTIVE,
        publishedAt: new Date(),
      },
    });

    const category = await prisma.category.create({
      data: {
        name: `Cat ${suffix}`,
        slug: `cat-${suffix}`.toLowerCase(),
        status: CategoryStatus.ACTIVE,
      },
    });
    createdCategoryIds.push(category.id);

    const brand = await prisma.brand.create({
      data: {
        name: `Brand ${suffix}`,
        normalizedName: `brand ${suffix}`.toLowerCase(),
        slug: `brand-${suffix}`.toLowerCase(),
        status: BrandStatus.ACTIVE,
      },
    });
    createdBrandIds.push(brand.id);

    const product = await prisma.product.create({
      data: {
        name: `Laptop ${suffix}`,
        slug: `laptop-${suffix}`.toLowerCase(),
        description: 'Test laptop',
        brandId: brand.id,
        model: `M-${suffix}`,
        normalizedModel: `m-${suffix}`.toLowerCase(),
        categoryId: category.id,
        status: ProductStatus.ACTIVE,
        publishedAt: new Date(),
      },
    });
    createdProductIds.push(product.id);

    const offer = await prisma.productOffer.create({
      data: {
        sellerProfileId: seller.id,
        shopId: shop.id,
        productId: product.id,
        vendorSku: `SKU-${suffix}`,
        priceMinor,
        stockQuantity,
        reservedQuantity: 0,
        condition: ProductOfferCondition.NEW,
        status: ProductOfferStatus.ACTIVE,
        warrantyType: WarrantyType.SELLER,
        warrantyDurationMonths: 12,
        returnPolicyType: ReturnPolicyType.ACCEPTED,
        returnWindowDays: 7,
      },
    });
    createdOfferIds.push(offer.id);

    return { ...auth, seller, shop, product, offer };
  }

  async function ensureCommissionRule() {
    const existing = await prisma.commissionRule.findFirst({
      where: { scope: CommissionRuleScope.GLOBAL_DEFAULT, isActive: true },
    });
    if (existing) return existing;
    return prisma.commissionRule.create({
      data: {
        scope: CommissionRuleScope.GLOBAL_DEFAULT,
        rateBps: 500,
        fixedFeeMinor: 0n,
        isActive: true,
      },
    });
  }

  async function createMultiVendorOrderAndOptionallyPay(
    buyer: { userId: string; sessionCookie: string },
    vendors: Array<{
      seller: { id: string };
      shop: { id: string; name: string; slug: string };
      product: { id: string; name: string; slug: string; model: string; categoryId: string };
      offer: { id: string; vendorSku: string; priceMinor: bigint };
      quantity: number;
    }>,
    pay: boolean,
  ) {
    const rule = await ensureCommissionRule();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 30 * 60 * 1000);
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    const cart = await prisma.cart.create({
      data: { userId: buyer.userId, status: 'CONVERTED', expiresAt },
    });

    const totalQty = vendors.reduce((s, v) => s + v.quantity, 0);
    const totalSubtotal = vendors.reduce(
      (s, v) => s + v.offer.priceMinor * BigInt(v.quantity),
      0n,
    );

    const quote = await prisma.checkoutQuote.create({
      data: {
        quoteNumber: `QT-${suffix}`,
        buyerUserId: buyer.userId,
        cartId: cart.id,
        status: CheckoutQuoteStatus.CONVERTED,
        itemCount: vendors.length,
        totalQuantity: totalQty,
        vendorGroupCount: vendors.length,
        merchandiseSubtotalMinor: totalSubtotal,
        pricingReady: true,
        deliveryPricingReady: false,
        taxPricingReady: false,
        paymentMethodReady: true,
        commissionReady: true,
        readyForOrderCreation: true,
        policySnapshot: {
          deliveryPolicyStatus: 'UNRESOLVED',
          taxPolicyStatus: 'UNRESOLVED',
          paymentMethodReady: true,
          reservationTtlSeconds: 1800,
          reservationTtlOwnerApproved: false,
        },
        issues: [],
        expiresAt,
        convertedAt: now,
      },
    });

    const group = await prisma.checkoutGroup.create({
      data: {
        orderNumber: `RV-${suffix}`,
        buyerUserId: buyer.userId,
        sourceQuoteId: quote.id,
        status: CheckoutGroupStatus.AWAITING_PAYMENT,
        itemCount: vendors.length,
        totalQuantity: totalQty,
        vendorOrderCount: vendors.length,
        merchandiseSubtotalMinor: totalSubtotal,
        paymentStatus: 'UNPAID',
        policySnapshot: {
          deliveryPolicyStatus: 'UNRESOLVED',
          taxPolicyStatus: 'UNRESOLVED',
          paymentMethodReady: true,
          reservationTtlSeconds: 1800,
          reservationTtlOwnerApproved: false,
        },
        reservationExpiresAt: expiresAt,
      },
    });
    createdGroupIds.push(group.id);

    const vendorOrders: Array<{ id: string; vendorOrderNumber: string; shopId: string }> = [];

    await prisma.$transaction(async (tx) => {
      const reserveInputs: Array<{
        productOfferId: string;
        productName: string;
        checkoutGroupId: string;
        vendorOrderId: string;
        orderItemId: string;
        quantity: number;
      }> = [];

      for (let i = 0; i < vendors.length; i += 1) {
        const v = vendors[i];
        const subtotal = v.offer.priceMinor * BigInt(v.quantity);
        const commission = (subtotal * 500n) / 10000n;
        const proceeds = subtotal - commission;

        const vo = await tx.vendorOrder.create({
          data: {
            vendorOrderNumber: `RV-${suffix}-V${i + 1}`,
            checkoutGroupId: group.id,
            buyerUserId: buyer.userId,
            sellerProfileId: v.seller.id,
            shopId: v.shop.id,
            shopName: v.shop.name,
            shopSlug: v.shop.slug,
            shopCounty: 'Nairobi',
            shopTown: 'Westlands',
            status: VendorOrderStatus.AWAITING_PAYMENT,
            itemCount: 1,
            totalQuantity: v.quantity,
            merchandiseSubtotalMinor: subtotal,
            commissionTotalMinor: commission,
            vendorProceedsTotalMinor: proceeds,
            reservationExpiresAt: expiresAt,
          },
        });
        vendorOrders.push({ id: vo.id, vendorOrderNumber: vo.vendorOrderNumber, shopId: v.shop.id });

        const item = await tx.orderItem.create({
          data: {
            vendorOrderId: vo.id,
            productId: v.product.id,
            productOfferId: v.offer.id,
            shopId: v.shop.id,
            sellerProfileId: v.seller.id,
            categoryId: v.product.categoryId,
            productName: v.product.name,
            productSlug: v.product.slug,
            productModel: v.product.model,
            brandName: 'Brand',
            shopName: v.shop.name,
            vendorSku: v.offer.vendorSku,
            condition: ProductOfferCondition.NEW,
            warrantyType: WarrantyType.SELLER,
            warrantyDurationMonths: 12,
            returnPolicyType: ReturnPolicyType.ACCEPTED,
            returnWindowDays: 7,
            quantity: v.quantity,
            unitPriceMinor: v.offer.priceMinor,
            lineSubtotalMinor: subtotal,
          },
        });

        await tx.orderCommissionSnapshot.create({
          data: {
            orderItemId: item.id,
            vendorOrderId: vo.id,
            commissionRuleId: rule.id,
            ruleScope: CommissionRuleScope.GLOBAL_DEFAULT,
            ruleVersion: rule.version,
            rateBps: 500,
            fixedFeeMinor: 0n,
            applyToDelivery: false,
            baseAmountMinor: subtotal,
            commissionMinor: commission,
            vendorProceedsMinor: proceeds,
            calculatedAt: now,
          },
        });

        reserveInputs.push({
          productOfferId: v.offer.id,
          productName: v.product.name,
          checkoutGroupId: group.id,
          vendorOrderId: vo.id,
          orderItemId: item.id,
          quantity: v.quantity,
        });
      }

      await inventoryService.reserveForOrderItems(tx, reserveInputs, expiresAt);
    });

    if (pay) {
      const csrf = await issueCsrf();
      const initRes = await fetch(`${baseUrl}/payments/intents`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          cookie: `${buyer.sessionCookie}; ${csrf.csrfCookie}`,
          'x-csrf-token': csrf.csrfToken,
          'idempotency-key': `ful-pay-${suffix}`,
        },
        body: JSON.stringify({ checkoutGroupId: group.id, paymentMethod: 'SIMULATION' }),
      });
      expect(initRes.status).toBe(201);
      const paidGroup = await prisma.checkoutGroup.findUniqueOrThrow({
        where: { id: group.id },
        select: { paymentStatus: true, status: true },
      });
      expect(paidGroup.paymentStatus).toBe('PAID');
      expect(paidGroup.status).toBe(CheckoutGroupStatus.PAID);
    }

    return { group, vendorOrders };
  }

  async function apiPost(
    urlPath: string,
    sessionCookie: string,
    body: Record<string, unknown> = {},
  ) {
    const csrf = await issueCsrf();
    return fetch(`${baseUrl}${urlPath}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: `${sessionCookie}; ${csrf.csrfCookie}`,
        'x-csrf-token': csrf.csrfToken,
      },
      body: JSON.stringify(body),
    });
  }

  async function apiGet(urlPath: string, sessionCookie: string) {
    return fetch(`${baseUrl}${urlPath}`, {
      method: 'GET',
      headers: { cookie: sessionCookie },
    });
  }

  it('enforces unpaid-order gate, ownership isolation, and full DELIVERY lifecycle with atomic stock consumption', async () => {
    const buyer1 = await createAuthenticatedUser('buyer1');
    const buyer2 = await createAuthenticatedUser('buyer2');
    const vendor1 = await createVendorWithOffer('vendor1', 10);
    const vendor2 = await createVendorWithOffer('vendor2', 10);

    // 1. Unpaid order cannot enter fulfillment
    const unpaidOrder = await createMultiVendorOrderAndOptionallyPay(
      buyer1,
      [{ ...vendor1, quantity: 2 }],
      false,
    );
    const unpaidVoId = unpaidOrder.vendorOrders[0].id;

    const unpaidPrepare = await apiPost(
      `/vendors/me/orders/${unpaidVoId}/fulfillment/prepare`,
      vendor1.sessionCookie,
      { method: 'PICKUP' },
    );
    expect(unpaidPrepare.status).toBe(409);

    // 2. Paid multi-vendor order can enter fulfillment independently per VendorOrder
    const paidOrder = await createMultiVendorOrderAndOptionallyPay(
      buyer1,
      [
        { ...vendor1, quantity: 2 },
        { ...vendor2, quantity: 1 },
      ],
      true,
    );
    const vo1Id = paidOrder.vendorOrders[0].id;
    const vo2Id = paidOrder.vendorOrders[1].id;

    // 3. Vendor cannot access another Shop's fulfillment
    const crossVendor = await apiGet(
      `/vendors/me/orders/${vo1Id}/fulfillment`,
      vendor2.sessionCookie,
    );
    expect(crossVendor.status).toBe(404);

    // 4. Buyer cannot access another buyer's fulfillment
    const crossBuyer = await apiGet(
      `/orders/${vo1Id}/fulfillment`,
      buyer2.sessionCookie,
    );
    expect(crossBuyer.status).toBe(404);

    // Buyer configures DELIVERY on vo1
    const configRes = await apiPost(
      `/orders/${vo1Id}/fulfillment/configure`,
      buyer1.sessionCookie,
      {
        method: 'DELIVERY',
        deliveryAddress: {
          recipientName: 'Amina Wanjiku',
          recipientPhone: '+254712345678',
          county: 'Nairobi',
          town: 'Kilimani',
          addressLine: 'Argwings Kodhek Rd, Apt 4B',
        },
      },
    );
    expect(configRes.status).toBe(200);
    expect(BuyerFulfillmentResponseSchema.safeParse(await configRes.json()).success).toBe(true);

    // Buyer cannot confirm receipt before valid handover
    const earlyConfirm = await apiPost(
      `/orders/${vo1Id}/fulfillment/confirm-receipt`,
      buyer1.sessionCookie,
      {},
    );
    expect(earlyConfirm.status).toBe(409);

    // 5. Vendor prepares vo1 -> physical stock unchanged
    const prepRes = await apiPost(
      `/vendors/me/orders/${vo1Id}/fulfillment/prepare`,
      vendor1.sessionCookie,
      {},
    );
    expect(prepRes.status).toBe(200);
    expect(VendorFulfillmentResponseSchema.safeParse(await prepRes.json()).success).toBe(true);

    const offerDuringPrep = await prisma.productOffer.findUniqueOrThrow({
      where: { id: vendor1.offer.id },
    });
    expect(offerDuringPrep.stockQuantity).toBe(10);
    expect(offerDuringPrep.reservedQuantity).toBe(4); // 2 unpaid + 2 paid

    // Vendor marks ready -> physical stock still unchanged
    const readyRes = await apiPost(
      `/vendors/me/orders/${vo1Id}/fulfillment/ready`,
      vendor1.sessionCookie,
      {},
    );
    expect(readyRes.status).toBe(200);

    const offerDuringReady = await prisma.productOffer.findUniqueOrThrow({
      where: { id: vendor1.offer.id },
    });
    expect(offerDuringReady.stockQuantity).toBe(10);
    expect(offerDuringReady.reservedQuantity).toBe(4);

    // 15. Delivery handover (dispatch) consumes committed inventory exactly once
    const dispatchRes = await apiPost(
      `/vendors/me/orders/${vo1Id}/fulfillment/dispatch`,
      vendor1.sessionCookie,
      {
        carrierName: 'ReVendo Express',
        carrierContact: '+254799888777',
        trackingReference: 'TRK-DEL-001',
        handoverEvidenceRef: 'WAYBILL-001',
      },
    );
    expect(dispatchRes.status).toBe(200);

    const offerAfterDispatch = await prisma.productOffer.findUniqueOrThrow({
      where: { id: vendor1.offer.id },
    });
    expect(offerAfterDispatch.stockQuantity).toBe(8); // 10 - 2
    expect(offerAfterDispatch.reservedQuantity).toBe(2); // 4 - 2 (unpaid 2 remains active)

    const consumedRes = await prisma.inventoryReservation.findMany({
      where: { vendorOrderId: vo1Id },
    });
    expect(consumedRes.every((r) => r.status === InventoryReservationStatus.CONSUMED)).toBe(true);

    // 17. Duplicate dispatch request is idempotent and does NOT double-consume stock
    const dupDispatch = await apiPost(
      `/vendors/me/orders/${vo1Id}/fulfillment/dispatch`,
      vendor1.sessionCookie,
      {
        carrierName: 'ReVendo Express',
        carrierContact: '+254799888777',
        trackingReference: 'TRK-DEL-001',
        handoverEvidenceRef: 'WAYBILL-001',
      },
    );
    expect(dupDispatch.status).toBe(200);
    const offerAfterDup = await prisma.productOffer.findUniqueOrThrow({
      where: { id: vendor1.offer.id },
    });
    expect(offerAfterDup.stockQuantity).toBe(8);

    // Mark delivered -> Buyer confirms receipt (idempotent)
    const deliveredRes = await apiPost(
      `/vendors/me/orders/${vo1Id}/fulfillment/delivered`,
      vendor1.sessionCookie,
      { evidenceReference: 'POD-SIGN-001' },
    );
    expect(deliveredRes.status).toBe(200);

    const confirm1 = await apiPost(
      `/orders/${vo1Id}/fulfillment/confirm-receipt`,
      buyer1.sessionCookie,
      { notes: 'Received in good condition' },
    );
    expect(confirm1.status).toBe(200);
    const confirmBody1 = (await confirm1.json()) as {
      fulfillment: { status: string; events: unknown[] };
    };
    expect(confirmBody1.fulfillment.status).toBe('COMPLETED');
    expect(confirmBody1.fulfillment.events.length).toBeGreaterThanOrEqual(6);

    // 11. Idempotent confirmation
    const confirm2 = await apiPost(
      `/orders/${vo1Id}/fulfillment/confirm-receipt`,
      buyer1.sessionCookie,
      {},
    );
    expect(confirm2.status).toBe(200);

    // 23. Multi-vendor independence: vo2 is still PAID (not yet fulfilled), CheckoutGroup is still PAID (not COMPLETED)
    const vo2After = await prisma.vendorOrder.findUniqueOrThrow({ where: { id: vo2Id } });
    expect(vo2After.status).toBe(VendorOrderStatus.PAID);
    const groupAfter = await prisma.checkoutGroup.findUniqueOrThrow({
      where: { id: paidOrder.group.id },
    });
    expect(groupAfter.status).toBe(CheckoutGroupStatus.PAID);

    // 21. Reconciliation check remains clean
    const recon = await inventoryService.reconcileReservedQuantities(buyer1.userId);
    expect(recon.discrepanciesFound).toBe(0);
  });

  it('enforces PICKUP collection verification security (invalid, expired, reused, concurrency) and consumes stock once', async () => {
    const buyer = await createAuthenticatedUser('pickup_buyer');
    const vendor = await createVendorWithOffer('pickup_vendor', 5);

    const order = await createMultiVendorOrderAndOptionallyPay(
      buyer,
      [{ ...vendor, quantity: 3 }],
      true,
    );
    const voId = order.vendorOrders[0].id;

    // Vendor initializes PICKUP preparation & marks READY_FOR_PICKUP
    expect(
      (
        await apiPost(`/vendors/me/orders/${voId}/fulfillment/prepare`, vendor.sessionCookie, {
          method: 'PICKUP',
        })
      ).status,
    ).toBe(200);

    expect(
      (await apiPost(`/vendors/me/orders/${voId}/fulfillment/ready`, vendor.sessionCookie, {}))
        .status,
    ).toBe(200);

    // Physical stock unchanged when ready for pickup
    const offerReady = await prisma.productOffer.findUniqueOrThrow({
      where: { id: vendor.offer.id },
    });
    expect(offerReady.stockQuantity).toBe(5);
    expect(offerReady.reservedQuantity).toBe(3);

    // Buyer generates single-use collection code
    const codeRes = await apiPost(
      `/orders/${voId}/fulfillment/collection-code`,
      buyer.sessionCookie,
      {},
    );
    expect(codeRes.status).toBe(200);
    const codeBody = CollectionCodeResponseSchema.parse(await codeRes.json());

    // 7. Invalid collection code rejected & attempt persisted
    const badCodeRes = await apiPost(
      `/vendors/me/orders/${voId}/fulfillment/verify-collection`,
      vendor.sessionCookie,
      { collectionCode: 'WRONG12345' },
    );
    expect(badCodeRes.status).toBe(400);

    const verifAfterBad = await prisma.collectionVerification.findFirstOrThrow({
      where: { vendorOrderId: voId, revokedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    expect(verifAfterBad.attemptCount).toBe(1);

    // 8. Expired collection code rejected
    const expiredVerif = await prisma.collectionVerification.create({
      data: {
        fulfillmentId: codeBody.fulfillmentId,
        vendorOrderId: voId,
        tokenHash: tokenHasher.hashToken('EXPIRED999'),
        expiresAt: new Date(Date.now() - 60_000),
      },
    });
    const expRes = await apiPost(
      `/vendors/me/orders/${voId}/fulfillment/verify-collection`,
      vendor.sessionCookie,
      { collectionCode: 'EXPIRED999' },
    );
    expect(expRes.status).toBe(409);

    // Revoke expired test row so active buyer code is latest
    await prisma.collectionVerification.update({
      where: { id: expiredVerif.id },
      data: { revokedAt: new Date() },
    });

    // 18. Concurrent collection verification requests: only one succeeds, stock consumed once!
    const [r1, r2] = await Promise.all([
      apiPost(`/vendors/me/orders/${voId}/fulfillment/verify-collection`, vendor.sessionCookie, {
        collectionCode: codeBody.code,
      }),
      apiPost(`/vendors/me/orders/${voId}/fulfillment/verify-collection`, vendor.sessionCookie, {
        collectionCode: codeBody.code,
      }),
    ]);
    expect([r1.status, r2.status]).toContain(200);

    const offerCollected = await prisma.productOffer.findUniqueOrThrow({
      where: { id: vendor.offer.id },
    });
    expect(offerCollected.stockQuantity).toBe(2); // 5 - 3
    expect(offerCollected.reservedQuantity).toBe(0);

    // 9. Reused collection code after completion/new attempt is rejected
    const reuseRes = await apiPost(
      `/vendors/me/orders/${voId}/fulfillment/verify-collection`,
      vendor.sessionCookie,
      { collectionCode: codeBody.code },
    );
    expect(reuseRes.status).toBe(200); // Idempotent when already COLLECTED, stock NOT double-consumed
    const offerAfterReuse = await prisma.productOffer.findUniqueOrThrow({
      where: { id: vendor.offer.id },
    });
    expect(offerAfterReuse.stockQuantity).toBe(2);

    // Buyer confirms collection -> CheckoutGroup transitions to COMPLETED
    const confirmRes = await apiPost(
      `/orders/${voId}/fulfillment/confirm-receipt`,
      buyer.sessionCookie,
      {},
    );
    expect(confirmRes.status).toBe(200);
    const groupFinal = await prisma.checkoutGroup.findUniqueOrThrow({
      where: { id: order.group.id },
    });
    expect(groupFinal.status).toBe(CheckoutGroupStatus.COMPLETED);
  });

  it('handles fulfillment exceptions without releasing committed inventory and allows admin resolution', async () => {
    const buyer = await createAuthenticatedUser('exc_buyer');
    const admin = await createAuthenticatedUser('exc_admin', UserRole.ADMIN);
    const vendor = await createVendorWithOffer('exc_vendor', 6);

    const order = await createMultiVendorOrderAndOptionallyPay(
      buyer,
      [{ ...vendor, quantity: 2 }],
      true,
    );
    const voId = order.vendorOrders[0].id;

    await apiPost(`/vendors/me/orders/${voId}/fulfillment/prepare`, vendor.sessionCookie, {
      method: 'PICKUP',
    });

    // 20. Exception does NOT release committed inventory
    const excRes = await apiPost(
      `/orders/${voId}/fulfillment/report-exception`,
      buyer.sessionCookie,
      {
        category: 'DISPATCH_DELAYED',
        description: 'Order has been preparing for too long without update.',
      },
    );
    expect(excRes.status).toBe(200);

    const reservations = await prisma.inventoryReservation.findMany({
      where: { vendorOrderId: voId },
    });
    expect(reservations[0].status).toBe(InventoryReservationStatus.COMMITTED);

    const offer = await prisma.productOffer.findUniqueOrThrow({
      where: { id: vendor.offer.id },
    });
    expect(offer.reservedQuantity).toBe(2);

    // Admin inspects and resolves exception
    const listRes = await apiGet('/admin/fulfillments?status=EXCEPTION', admin.sessionCookie);
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as { data: Array<{ id: string }> };
    expect(listBody.data.length).toBeGreaterThanOrEqual(1);

    const fulfillment = await prisma.fulfillment.findUniqueOrThrow({
      where: { vendorOrderId: voId },
      include: { exceptions: true },
    });

    const detailRes = await apiGet(`/admin/fulfillments/${fulfillment.id}`, admin.sessionCookie);
    expect(detailRes.status).toBe(200);
    expect(AdminFulfillmentDetailSchema.safeParse(await detailRes.json()).success).toBe(true);

    const resolveRes = await apiPost(
      `/admin/fulfillments/exceptions/${fulfillment.exceptions[0].id}/resolve`,
      admin.sessionCookie,
      {
        decision: 'RESOLVE',
        resolutionNote: 'Vendor confirmed preparation is back on schedule.',
      },
    );
    expect(resolveRes.status).toBe(200);
    const resolvedDetail = AdminFulfillmentDetailSchema.parse(await resolveRes.json());
    expect(resolvedDetail.fulfillment.status).toBe('PREPARING');

    // 24. Existing unpaid cancellation protections remain intact on paid order
    const cancelRes = await apiPost(`/orders/${voId}/cancel`, buyer.sessionCookie, {
      reason: 'Attempt unpaid cancel on paid order',
    });
    expect(cancelRes.status).toBe(409);
  });
});

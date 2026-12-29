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
  FinancialHoldReason,
  FinancialHoldScope,
  InventoryReservationStatus,
  PaymentMethod,
  PaymentProvider,
  ProductOfferCondition,
  ProductOfferStatus,
  ProductStatus,
  RefundCommissionTreatment,
  ReturnPolicyType,
  SellerStatus,
  SettlementStatus,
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
import { ChartOfAccountsService } from '../src/finance/chart-of-accounts.service';
import { SYSTEM_ACCOUNT_CODES } from '../src/finance/finance.constants';
import { JournalEntryService } from '../src/finance/journal-entry.service';
import { SettlementService } from '../src/finance/settlement.service';
import { PasswordHasherService } from '../src/identity/password-hasher.service';
import { PaymentEventProcessorService } from '../src/payments/payment-event-processor.service';
import { RefundsService } from '../src/refunds/refunds.service';

describe('Phase 6.8 Financial Ledger, Commission Accounting & Settlement (PostgreSQL + HTTP)', () => {
  let app: INestApplication;
  let baseUrl: string;
  let prisma: PrismaService;
  let passwordHasher: PasswordHasherService;
  let sessionService: SessionService;
  let coaService: ChartOfAccountsService;
  let journalService: JournalEntryService;
  let paymentProcessor: PaymentEventProcessorService;
  let refundsService: RefundsService;
  let settlementService: SettlementService;

  const prefix = `fin68_${Date.now()}`;
  let admin1Id: string;
  let admin2Id: string;
  let buyerId: string;
  let vendor1UserId: string;
  let vendor1SellerId: string;
  let vendor1ShopId: string;
  let vendor2UserId: string;
  let vendor2SellerId: string;
  let categoryId: string;
  let brandId: string;
  let productId: string;
  let offerId: string;
  let commissionRuleId: string;

  let admin1Cookie: string;
  let admin2Cookie: string;
  let buyerCookie: string;
  let vendor1Cookie: string;
  let vendor2Cookie: string;

  async function apiCall(
    method: string,
    path: string,
    cookie: string,
    body?: unknown,
  ) {
    let csrfCookie = '';
    let csrfToken = '';
    if (method !== 'GET') {
      const csrfRes = await fetch(`${baseUrl}/auth/csrf`, {
        headers: { cookie },
      });
      const setCookie = csrfRes.headers.get('set-cookie') ?? '';
      csrfCookie = setCookie.split(';')[0] ?? '';
      const json = (await csrfRes.json()) as { csrfToken: string };
      csrfToken = json.csrfToken;
    }

    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        cookie: csrfCookie ? `${cookie}; ${csrfCookie}` : cookie,
        ...(method !== 'GET' ? { 'content-type': 'application/json', 'x-csrf-token': csrfToken } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    return { status: res.status, data };
  }

  beforeAll(async () => {
    const envPath = path.resolve(__dirname, '../../../.env');
    if (!process.env.DATABASE_URL && fs.existsSync(envPath)) {
      const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
      for (const line of lines) {
        const match = /^DATABASE_URL=(.+)$/.exec(line.trim());
        if (match) {
          process.env.DATABASE_URL = match[1]!.replace(/^["']|["']$/g, '');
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
    const env = app.get<AppEnv>(APP_ENV);
    configureHttpApp(app, env);
    await app.listen(0, '127.0.0.1');
    const addr = app.getHttpServer().address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;

    prisma = app.get(PrismaService);
    passwordHasher = app.get(PasswordHasherService);
    sessionService = app.get(SessionService);
    coaService = app.get(ChartOfAccountsService);
    journalService = app.get(JournalEntryService);
    paymentProcessor = app.get(PaymentEventProcessorService);
    refundsService = app.get(RefundsService);
    settlementService = app.get(SettlementService);

    await coaService.ensureSystemAccounts(prisma);

    const pwHash = await passwordHasher.hash('TestPassword123!');
    const now = new Date();

    const [a1, a2, b, v1, v2] = await Promise.all([
      prisma.user.create({
        data: {
          email: `${prefix}_admin1@revendo.test`,
          passwordHash: pwHash,
          displayName: 'Finance Admin 1',
          role: UserRole.ADMIN,
          status: UserStatus.ACTIVE,
          emailVerifiedAt: now,
        },
      }),
      prisma.user.create({
        data: {
          email: `${prefix}_admin2@revendo.test`,
          passwordHash: pwHash,
          displayName: 'Finance Admin 2',
          role: UserRole.ADMIN,
          status: UserStatus.ACTIVE,
          emailVerifiedAt: now,
        },
      }),
      prisma.user.create({
        data: {
          email: `${prefix}_buyer@revendo.test`,
          passwordHash: pwHash,
          displayName: 'Test Buyer',
          role: UserRole.USER,
          status: UserStatus.ACTIVE,
          emailVerifiedAt: now,
        },
      }),
      prisma.user.create({
        data: {
          email: `${prefix}_vendor1@revendo.test`,
          passwordHash: pwHash,
          displayName: 'Vendor One',
          role: UserRole.USER,
          status: UserStatus.ACTIVE,
          emailVerifiedAt: now,
        },
      }),
      prisma.user.create({
        data: {
          email: `${prefix}_vendor2@revendo.test`,
          passwordHash: pwHash,
          displayName: 'Vendor Two',
          role: UserRole.USER,
          status: UserStatus.ACTIVE,
          emailVerifiedAt: now,
        },
      }),
    ]);

    admin1Id = a1.id;
    admin2Id = a2.id;
    buyerId = b.id;
    vendor1UserId = v1.id;
    vendor2UserId = v2.id;

    const sp1 = await prisma.sellerProfile.create({
      data: {
        userId: vendor1UserId,
        shopName: `${prefix} Shop 1`,
        status: SellerStatus.APPROVED,
      },
    });
    vendor1SellerId = sp1.id;
    const sh1 = await prisma.shop.create({
      data: {
        sellerProfileId: sp1.id,
        name: `${prefix} Shop 1`,
        slug: `${prefix}-shop-1`,
        status: ShopStatus.ACTIVE,
        publishedAt: now,
      },
    });
    vendor1ShopId = sh1.id;

    const sp2 = await prisma.sellerProfile.create({
      data: {
        userId: vendor2UserId,
        shopName: `${prefix} Shop 2`,
        status: SellerStatus.APPROVED,
      },
    });
    vendor2SellerId = sp2.id;
    await prisma.shop.create({
      data: {
        sellerProfileId: sp2.id,
        name: `${prefix} Shop 2`,
        slug: `${prefix}-shop-2`,
        status: ShopStatus.ACTIVE,
        publishedAt: now,
      },
    });

    const cat = await prisma.category.create({
      data: {
        name: `${prefix} Laptops`,
        slug: `${prefix}-laptops`,
        status: CategoryStatus.ACTIVE,
      },
    });
    categoryId = cat.id;

    const brand = await prisma.brand.create({
      data: {
        name: `${prefix} Brand`,
        normalizedName: `${prefix} brand`,
        slug: `${prefix}-brand`,
        status: BrandStatus.ACTIVE,
      },
    });
    brandId = brand.id;

    const prod = await prisma.product.create({
      data: {
        name: `${prefix} ThinkPad`,
        slug: `${prefix}-thinkpad`,
        model: 'T14',
        normalizedModel: 't14',
        description: 'ThinkPad T14 test product',
        categoryId,
        brandId,
        status: ProductStatus.ACTIVE,
      },
    });
    productId = prod.id;

    const offer = await prisma.productOffer.create({
      data: {
        productId,
        shopId: vendor1ShopId,
        sellerProfileId: vendor1SellerId,
        vendorSku: `${prefix}-SKU1`,
        condition: ProductOfferCondition.REFURBISHED,
        warrantyType: WarrantyType.SELLER,
        warrantyDurationMonths: 6,
        returnPolicyType: ReturnPolicyType.ACCEPTED,
        returnWindowDays: 7,
        priceMinor: 10000000n, // KSh 100,000.00
        stockQuantity: 10,
        reservedQuantity: 1,
        status: ProductOfferStatus.ACTIVE,
      },
    });
    offerId = offer.id;

    const rule = await prisma.commissionRule.create({
      data: {
        scope: CommissionRuleScope.VENDOR,
        sellerProfileId: vendor1SellerId,
        rateBps: 1000, // 10%
        fixedFeeMinor: 0n,
        currency: 'KES',
        version: 1,
        priority: 100,
        effectiveFrom: new Date(now.getTime() - 3600_000),
        isActive: true,
        createdByUserId: admin1Id,
      },
    });
    commissionRuleId = rule.id;

    const mkCookie = async (userId: string) => {
      const s = await sessionService.createSession(prisma, { userId });
      return `revendo_sid=${s.rawToken}`;
    };
    [admin1Cookie, admin2Cookie, buyerCookie, vendor1Cookie, vendor2Cookie] =
      await Promise.all([
        mkCookie(admin1Id),
        mkCookie(admin2Id),
        mkCookie(buyerId),
        mkCookie(vendor1UserId),
        mkCookie(vendor2UserId),
      ]);
  });

  afterAll(async () => {
    await app.close();
  });

  it('enforces PostgreSQL trigger immutability on POSTED JournalEntry and JournalLine', async () => {
    const clearing = await coaService.getAccountByCodeOrThrow(SYSTEM_ACCOUNT_CODES.PAYMENT_CLEARING);
    const commission = await coaService.getAccountByCodeOrThrow(SYSTEM_ACCOUNT_CODES.MARKETPLACE_COMMISSION_REVENUE);

    const posted = await prisma.$transaction((tx) =>
      journalService.postJournalEntry(tx, {
        sourceDomain: 'ADJUSTMENT',
        sourceRecordId: `${prefix}_imm`,
        sourceEventRef: 'TEST_IMMUTABILITY',
        currency: 'KES',
        description: 'Immutability test entry',
        idempotencyKey: `${prefix}_imm_key`,
        createdByActorType: 'ADMIN',
        createdByUserId: admin1Id,
        lines: [
          {
            accountId: clearing.id,
            debitMinor: 50000n,
            creditMinor: 0n,
            currency: 'KES',
            description: 'Debit',
          },
          {
            accountId: commission.id,
            debitMinor: 0n,
            creditMinor: 50000n,
            currency: 'KES',
            description: 'Credit',
          },
        ],
      }),
    );

    await expect(
      prisma.$executeRaw`UPDATE "JournalEntry" SET "description" = 'Tampered' WHERE "id" = ${posted.journalEntryId}`,
    ).rejects.toThrow(/immutable/i);

    await expect(
      prisma.$executeRaw`DELETE FROM "JournalEntry" WHERE "id" = ${posted.journalEntryId}`,
    ).rejects.toThrow(/immutable/i);

    await expect(
      prisma.$executeRaw`DELETE FROM "JournalLine" WHERE "journalEntryId" = ${posted.journalEntryId}`,
    ).rejects.toThrow(/forbidden/i);

    // Referenced account deletion must be blocked
    await expect(coaService.deleteAccount(admin1Id, clearing.id)).rejects.toThrow();
  });

  it('enforces strict role & vendor isolation on finance endpoints', async () => {
    const buyerAdminRes = await apiCall('GET', '/admin/finance/accounts', buyerCookie);
    expect(buyerAdminRes.status).toBe(403);

    const buyerVendorRes = await apiCall('GET', '/vendors/me/finance/summary', buyerCookie);
    expect(buyerVendorRes.status).toBe(403);

    const vendorAdminRes = await apiCall('GET', '/admin/finance/journals', vendor1Cookie);
    expect(vendorAdminRes.status).toBe(403);
  });

  it('posts balanced ledger on verified payment, handles refund authorization vs confirmation, and completes simulated settlement lifecycle', async () => {
    const now = new Date();
    const exp = new Date(now.getTime() + 3600_000);

    // 1. Create Quote -> CheckoutGroup -> VendorOrder -> OrderItem -> OrderCommissionSnapshot -> InventoryReservation -> PaymentIntent -> PaymentAttempt
    const cart = await prisma.cart.create({
      data: {
        userId: buyerId,
        expiresAt: exp,
      },
    });

    const quote = await prisma.checkoutQuote.create({
      data: {
        quoteNumber: `${prefix}_Q1`,
        buyerUserId: buyerId,
        cartId: cart.id,
        status: CheckoutQuoteStatus.CONVERTED,
        currency: 'KES',
        itemCount: 1,
        totalQuantity: 1,
        vendorGroupCount: 1,
        merchandiseSubtotalMinor: 10000000n,
        pricingReady: true,
        deliveryPricingReady: true,
        taxPricingReady: true,
        paymentMethodReady: true,
        commissionReady: true,
        readyForOrderCreation: true,
        policySnapshot: {},
        issues: [],
        expiresAt: exp,
      },
    });

    const group = await prisma.checkoutGroup.create({
      data: {
        orderNumber: `${prefix}-ORD-1`,
        buyerUserId: buyerId,
        sourceQuoteId: quote.id,
        status: CheckoutGroupStatus.AWAITING_PAYMENT,
        currency: 'KES',
        itemCount: 1,
        totalQuantity: 1,
        vendorOrderCount: 1,
        merchandiseSubtotalMinor: 10000000n,
        policySnapshot: {},
        reservationExpiresAt: exp,
      },
    });

    const vo = await prisma.vendorOrder.create({
      data: {
        vendorOrderNumber: `${prefix}-VO-1`,
        checkoutGroupId: group.id,
        buyerUserId: buyerId,
        sellerProfileId: vendor1SellerId,
        shopId: vendor1ShopId,
        shopName: `${prefix} Shop 1`,
        shopSlug: `${prefix}-shop-1`,
        status: VendorOrderStatus.AWAITING_PAYMENT,
        currency: 'KES',
        itemCount: 1,
        totalQuantity: 1,
        merchandiseSubtotalMinor: 10000000n,
        commissionTotalMinor: 1000000n,
        vendorProceedsTotalMinor: 9000000n,
        reservationExpiresAt: exp,
      },
    });

    const orderItem = await prisma.orderItem.create({
      data: {
        vendorOrderId: vo.id,
        productId,
        productOfferId: offerId,
        shopId: vendor1ShopId,
        sellerProfileId: vendor1SellerId,
        categoryId,
        productName: `${prefix} ThinkPad`,
        productSlug: `${prefix}-thinkpad`,
        productModel: 'T14',
        brandName: `${prefix} Brand`,
        shopName: `${prefix} Shop 1`,
        vendorSku: `${prefix}-SKU1`,
        condition: ProductOfferCondition.REFURBISHED,
        warrantyType: WarrantyType.SELLER,
        returnPolicyType: ReturnPolicyType.ACCEPTED,
        quantity: 1,
        unitPriceMinor: 10000000n,
        lineSubtotalMinor: 10000000n,
        currency: 'KES',
      },
    });

    await prisma.orderCommissionSnapshot.create({
      data: {
        orderItemId: orderItem.id,
        vendorOrderId: vo.id,
        commissionRuleId,
        ruleScope: CommissionRuleScope.VENDOR,
        ruleVersion: 1,
        rateBps: 1000,
        fixedFeeMinor: 0n,
        baseAmountMinor: 10000000n,
        commissionMinor: 1000000n,
        vendorProceedsMinor: 9000000n,
        currency: 'KES',
        calculatedAt: now,
      },
    });

    await prisma.inventoryReservation.create({
      data: {
        reservationRef: `${prefix}-RES-1`,
        productOfferId: offerId,
        checkoutGroupId: group.id,
        vendorOrderId: vo.id,
        orderItemId: orderItem.id,
        quantity: 1,
        status: InventoryReservationStatus.ACTIVE,
        expiresAt: exp,
      },
    });

    const pi = await prisma.paymentIntent.create({
      data: {
        intentNumber: `${prefix}-PI-1`,
        checkoutGroupId: group.id,
        buyerUserId: buyerId,
        environment: 'SIMULATION',
        amountMinor: 10000000n,
        currency: 'KES',
        selectedMethod: PaymentMethod.SIMULATION,
        referenceCode: `${prefix}REF1`,
        expiresAt: exp,
      },
    });

    const attempt = await prisma.paymentAttempt.create({
      data: {
        attemptNumber: `${prefix}-ATT-1`,
        paymentIntentId: pi.id,
        checkoutGroupId: group.id,
        environment: 'SIMULATION',
        provider: PaymentProvider.SIMULATION,
        paymentMethod: PaymentMethod.SIMULATION,
        merchantReference: `${prefix}-MREF-1`,
        amountMinor: 10000000n,
        currency: 'KES',
      },
    });

    // 2. Process verified payment capture -> should post balanced JournalEntry
    const evResult = await paymentProcessor.ingestAndProcessEvent(
      {
        provider: 'SIMULATION',
        providerEventId: `${prefix}-EV-1`,
        providerTransactionRef: `${prefix}-TX-1`,
        merchantReference: attempt.merchantReference,
        eventType: 'SIMULATION_SUCCEEDED',
        outcome: 'SUCCEEDED',
        amountMinor: 10000000n,
        currency: 'KES',
        sanitizedPayload: { ok: true },
        providerTimestamp: now,
      },
      'SIMULATION',
      { actorUserId: buyerId },
    );
    expect(evResult.matched).toBe(true);

    const paymentJournal = await prisma.journalEntry.findFirst({
      where: { sourceDomain: 'PAYMENT', sourceRecordId: pi.id },
      include: { lines: true },
    });
    expect(paymentJournal).not.toBeNull();
    expect(paymentJournal!.status).toBe('POSTED');
    const totalDebit = paymentJournal!.lines.reduce((a, l) => a + l.debitMinor, 0n);
    const totalCredit = paymentJournal!.lines.reduce((a, l) => a + l.creditMinor, 0n);
    expect(totalDebit).toBe(10000000n);
    expect(totalCredit).toBe(10000000n);

    // 3. Vendor 1 sees its own balance; Vendor 2 sees 0
    const v1Summary = await apiCall('GET', '/vendors/me/finance/summary', vendor1Cookie);
    expect(v1Summary.status).toBe(200);
    expect((v1Summary.data as { balance: { totalEarnedPayableMinor: string } }).balance.totalEarnedPayableMinor).toBe('9000000');

    const v2Summary = await apiCall('GET', '/vendors/me/finance/summary', vendor2Cookie);
    expect(v2Summary.status).toBe(200);
    expect((v2Summary.data as { balance: { totalEarnedPayableMinor: string } }).balance.totalEarnedPayableMinor).toBe('0');

    // 4. Incomplete fulfillment -> settlement calculation must fail
    await expect(
      settlementService.calculateSettlement(admin1Id, { sellerProfileId: vendor1SellerId }),
    ).rejects.toThrow(/No eligible vendor orders/);

    // 5. Partial refund authorization must NOT post a cash refund journal, and must block settlement
    const alloc = await prisma.paymentAllocation.findFirstOrThrow({
      where: { paymentIntentId: pi.id },
    });
    const refund = await prisma.refund.create({
      data: {
        refundNumber: `${prefix}-RF-1`,
        checkoutGroupId: group.id,
        vendorOrderId: vo.id,
        paymentIntentId: pi.id,
        paymentAllocationId: alloc.id,
        buyerUserId: buyerId,
        sellerProfileId: vendor1SellerId,
        shopId: vendor1ShopId,
        reason: 'Partial goodwill',
        status: 'APPROVED',
        currency: 'KES',
        merchandiseAmountMinor: 1000000n,
        deliveryAmountMinor: 0n,
        totalAmountMinor: 1000000n,
        commissionTreatment: RefundCommissionTreatment.PENDING_POLICY_DECISION,
        calculationSnapshot: {},
        initiatingActorId: admin1Id,
        initiatingActorRole: 'ADMIN',
      },
    });

    await refundsService.authorizeRefund(admin1Id, refund.id, {
      authorizationReason: 'Approved partial refund',
      idempotencyKey: `${prefix}_rf_auth`,
    });

    const refundJournalBeforeExec = await prisma.journalEntry.findFirst({
      where: { sourceDomain: 'REFUND', sourceRecordId: refund.id },
    });
    expect(refundJournalBeforeExec).toBeNull();

    // Execute simulation refund -> posts balanced refund journal and releases REFUND_AUTHORIZATION hold
    await refundsService.executeSimulationRefund(admin1Id, refund.id, {
      provider: 'SIMULATION',
      simulationMode: 'SUCCEED',
    });

    const refundJournalAfterExec = await prisma.journalEntry.findFirst({
      where: { sourceDomain: 'REFUND', sourceRecordId: refund.id },
      include: { lines: true },
    });
    expect(refundJournalAfterExec).not.toBeNull();
    expect(refundJournalAfterExec!.status).toBe('POSTED');
    expect(refundJournalAfterExec!.lines.reduce((a, l) => a + l.debitMinor, 0n)).toBe(1000000n);
    expect(refundJournalAfterExec!.lines.reduce((a, l) => a + l.creditMinor, 0n)).toBe(1000000n);

    // 6. Complete VendorOrder fulfillment -> now eligible for settlement!
    await prisma.inventoryReservation.updateMany({
      where: { vendorOrderId: vo.id },
      data: { status: InventoryReservationStatus.CONSUMED, consumedAt: new Date() },
    });
    await prisma.productOffer.update({
      where: { id: offerId },
      data: { reservedQuantity: 0, stockQuantity: 9 },
    });
    await prisma.vendorOrder.update({
      where: { id: vo.id },
      data: { status: VendorOrderStatus.COMPLETED },
    });

    const calcRes = await apiCall('POST', '/admin/finance/settlements/calculate', admin1Cookie, {
      sellerProfileId: vendor1SellerId,
      idempotencyKey: `${prefix}_calc_1`,
    });
    expect(calcRes.status).toBe(201);
    const stl = calcRes.data as { id: string; netPayableMinor: string; status: SettlementStatus };
    // 9,000,000 vendor proceeds - 1,000,000 refund = 8,000,000 net eligible
    expect(stl.netPayableMinor).toBe('8000000');
    expect(stl.status).toBe('CALCULATED');

    // Duplicate settlement calculation for same order must be blocked
    const dupCalcRes = await apiCall('POST', '/admin/finance/settlements/calculate', admin1Cookie, {
      sellerProfileId: vendor1SellerId,
      idempotencyKey: `${prefix}_calc_2`,
    });
    expect(dupCalcRes.status).toBe(409);

    // Maker/checker: admin1 cannot approve own settlement
    const selfApproveRes = await apiCall(
      'POST',
      `/admin/finance/settlements/${stl.id}/approve`,
      admin1Cookie,
      { approvalNote: 'Self approve attempt' },
    );
    expect(selfApproveRes.status).toBe(403);

    // admin2 approves
    const approveRes = await apiCall(
      'POST',
      `/admin/finance/settlements/${stl.id}/approve`,
      admin2Cookie,
      { approvalNote: 'Verified ledger and eligibility' },
    );
    expect(approveRes.status).toBe(200);

    // Non-simulation provider blocked
    const liveBlockRes = await apiCall(
      'POST',
      `/admin/finance/settlements/${stl.id}/simulate-payout`,
      admin2Cookie,
      {
        provider: 'MPESA_B2C',
        outcome: 'SUCCEED',
        idempotencyKey: `${prefix}_mpesa_block`,
      },
    );
    expect(liveBlockRes.status).toBe(403);

    // Simulated payout succeeds
    const simPayoutRes = await apiCall(
      'POST',
      `/admin/finance/settlements/${stl.id}/simulate-payout`,
      admin2Cookie,
      {
        provider: 'SIMULATION',
        outcome: 'SUCCEED',
        idempotencyKey: `${prefix}_sim_payout_1`,
      },
    );
    expect(simPayoutRes.status).toBe(200);
    const paidStl = simPayoutRes.data as { status: string; isSimulated: boolean; livePayoutsEnabled: boolean };
    expect(paidStl.status).toBe('PAID');
    expect(paidStl.isSimulated).toBe(true);
    expect(paidStl.livePayoutsEnabled).toBe(false);

    // Vendor 2 cannot access Vendor 1's settlement
    const v2Access = await apiCall(
      'GET',
      `/vendors/me/finance/settlements/${stl.id}`,
      vendor2Cookie,
    );
    expect(v2Access.status).toBe(404);

    // Hold test: creating a hold on a seller blocks future calculations
    const hold = await settlementService.createHold(admin1Id, {
      sellerProfileId: vendor1SellerId,
      reason: FinancialHoldReason.ADMINISTRATIVE_REVIEW,
      scope: FinancialHoldScope.SELLER_PROFILE,
      releaseCondition: 'Review complete',
    });
    expect(hold.status).toBe('ACTIVE');
  });
});

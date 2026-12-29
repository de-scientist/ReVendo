-- CreateEnum
CREATE TYPE "CommissionRuleScope" AS ENUM ('VENDOR_CATEGORY', 'VENDOR', 'CATEGORY', 'GLOBAL_DEFAULT');

-- CreateEnum
CREATE TYPE "CheckoutQuoteStatus" AS ENUM ('READY', 'INVALIDATED', 'EXPIRED', 'CANCELLED', 'SUPERSEDED');

-- CreateTable
CREATE TABLE "CommissionRule" (
    "id" VARCHAR(30) NOT NULL,
    "scope" "CommissionRuleScope" NOT NULL,
    "sellerProfileId" VARCHAR(30),
    "categoryId" VARCHAR(30),
    "rateBps" INTEGER NOT NULL,
    "fixedFeeMinor" BIGINT NOT NULL DEFAULT 0,
    "applyToDelivery" BOOLEAN NOT NULL DEFAULT false,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'KES',
    "version" INTEGER NOT NULL DEFAULT 1,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effectiveTo" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdByUserId" VARCHAR(30),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CommissionRule_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CommissionRule_rateBps_check" CHECK ("rateBps" >= 0 AND "rateBps" <= 10000),
    CONSTRAINT "CommissionRule_fixedFeeMinor_check" CHECK ("fixedFeeMinor" >= 0)
);

-- CreateTable
CREATE TABLE "CheckoutQuote" (
    "id" VARCHAR(30) NOT NULL,
    "quoteNumber" VARCHAR(40) NOT NULL,
    "buyerUserId" VARCHAR(30) NOT NULL,
    "cartId" VARCHAR(30) NOT NULL,
    "status" "CheckoutQuoteStatus" NOT NULL DEFAULT 'READY',
    "supersedesQuoteId" VARCHAR(30),
    "currency" VARCHAR(3) NOT NULL DEFAULT 'KES',
    "itemCount" INTEGER NOT NULL,
    "totalQuantity" INTEGER NOT NULL,
    "vendorGroupCount" INTEGER NOT NULL,
    "merchandiseSubtotalMinor" BIGINT NOT NULL,
    "deliveryTotalMinor" BIGINT,
    "taxTotalMinor" BIGINT,
    "paymentFeeMinor" BIGINT,
    "grandTotalMinor" BIGINT,
    "pricingReady" BOOLEAN NOT NULL,
    "deliveryPricingReady" BOOLEAN NOT NULL,
    "taxPricingReady" BOOLEAN NOT NULL,
    "paymentMethodReady" BOOLEAN NOT NULL,
    "commissionReady" BOOLEAN NOT NULL,
    "readyForOrderCreation" BOOLEAN NOT NULL,
    "estimatedCommissionTotalMinor" BIGINT,
    "estimatedVendorProceedsTotalMinor" BIGINT,
    "policySnapshot" JSONB NOT NULL,
    "issues" JSONB NOT NULL,
    "idempotencyKey" VARCHAR(100),
    "requestFingerprint" VARCHAR(128),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "invalidatedAt" TIMESTAMP(3),
    "invalidationReason" VARCHAR(255),
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CheckoutQuote_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CheckoutQuote_itemCount_check" CHECK ("itemCount" > 0),
    CONSTRAINT "CheckoutQuote_totalQuantity_check" CHECK ("totalQuantity" > 0),
    CONSTRAINT "CheckoutQuote_vendorGroupCount_check" CHECK ("vendorGroupCount" > 0),
    CONSTRAINT "CheckoutQuote_merchandiseSubtotalMinor_check" CHECK ("merchandiseSubtotalMinor" >= 0)
);

-- CreateTable
CREATE TABLE "CheckoutVendorGroup" (
    "id" VARCHAR(30) NOT NULL,
    "quoteId" VARCHAR(30) NOT NULL,
    "shopId" VARCHAR(30) NOT NULL,
    "sellerProfileId" VARCHAR(30) NOT NULL,
    "shopName" VARCHAR(120) NOT NULL,
    "shopSlug" VARCHAR(140) NOT NULL,
    "shopCounty" VARCHAR(80),
    "shopTown" VARCHAR(80),
    "currency" VARCHAR(3) NOT NULL DEFAULT 'KES',
    "itemCount" INTEGER NOT NULL,
    "totalQuantity" INTEGER NOT NULL,
    "merchandiseSubtotalMinor" BIGINT NOT NULL,
    "deliveryFeeMinor" BIGINT,
    "deliveryPolicyStatus" VARCHAR(40) NOT NULL,
    "commercialPolicyStatus" VARCHAR(40) NOT NULL,
    "estimatedCommissionMinor" BIGINT,
    "estimatedVendorProceedsMinor" BIGINT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CheckoutVendorGroup_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CheckoutVendorGroup_itemCount_check" CHECK ("itemCount" > 0),
    CONSTRAINT "CheckoutVendorGroup_totalQuantity_check" CHECK ("totalQuantity" > 0),
    CONSTRAINT "CheckoutVendorGroup_merchandiseSubtotalMinor_check" CHECK ("merchandiseSubtotalMinor" >= 0)
);

-- CreateTable
CREATE TABLE "CheckoutQuoteItem" (
    "id" VARCHAR(30) NOT NULL,
    "quoteId" VARCHAR(30) NOT NULL,
    "vendorGroupId" VARCHAR(30) NOT NULL,
    "cartItemId" VARCHAR(30),
    "productId" VARCHAR(30) NOT NULL,
    "productOfferId" VARCHAR(30) NOT NULL,
    "shopId" VARCHAR(30) NOT NULL,
    "sellerProfileId" VARCHAR(30) NOT NULL,
    "categoryId" VARCHAR(30) NOT NULL,
    "productName" VARCHAR(200) NOT NULL,
    "productSlug" VARCHAR(220) NOT NULL,
    "productModel" VARCHAR(140) NOT NULL,
    "brandName" VARCHAR(100) NOT NULL,
    "shopName" VARCHAR(120) NOT NULL,
    "vendorSku" VARCHAR(80) NOT NULL,
    "condition" "ProductOfferCondition" NOT NULL,
    "warrantyType" "WarrantyType" NOT NULL,
    "warrantyDurationMonths" INTEGER,
    "returnPolicyType" "ReturnPolicyType" NOT NULL,
    "returnWindowDays" INTEGER,
    "quantity" INTEGER NOT NULL,
    "unitPriceMinor" BIGINT NOT NULL,
    "lineSubtotalMinor" BIGINT NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'KES',
    "priceObservedAt" TIMESTAMP(3) NOT NULL,
    "priceAcknowledgedAt" TIMESTAMP(3),
    "availableStockAtQuote" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CheckoutQuoteItem_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CheckoutQuoteItem_quantity_check" CHECK ("quantity" > 0),
    CONSTRAINT "CheckoutQuoteItem_unitPriceMinor_check" CHECK ("unitPriceMinor" >= 0),
    CONSTRAINT "CheckoutQuoteItem_lineSubtotalMinor_check" CHECK ("lineSubtotalMinor" >= 0)
);

-- CreateTable
CREATE TABLE "CheckoutQuoteCommissionSnapshot" (
    "id" VARCHAR(30) NOT NULL,
    "quoteItemId" VARCHAR(30) NOT NULL,
    "vendorGroupId" VARCHAR(30) NOT NULL,
    "commissionRuleId" VARCHAR(30) NOT NULL,
    "ruleScope" "CommissionRuleScope" NOT NULL,
    "ruleVersion" INTEGER NOT NULL,
    "rateBps" INTEGER NOT NULL,
    "fixedFeeMinor" BIGINT NOT NULL DEFAULT 0,
    "applyToDelivery" BOOLEAN NOT NULL DEFAULT false,
    "baseAmountMinor" BIGINT NOT NULL,
    "commissionMinor" BIGINT NOT NULL,
    "vendorProceedsMinor" BIGINT NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'KES',
    "roundingMode" VARCHAR(20) NOT NULL DEFAULT 'HALF_UP',
    "calculatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CheckoutQuoteCommissionSnapshot_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CheckoutQuoteCommissionSnapshot_rateBps_check" CHECK ("rateBps" >= 0 AND "rateBps" <= 10000),
    CONSTRAINT "CheckoutQuoteCommissionSnapshot_baseAmountMinor_check" CHECK ("baseAmountMinor" >= 0),
    CONSTRAINT "CheckoutQuoteCommissionSnapshot_commissionMinor_check" CHECK ("commissionMinor" >= 0),
    CONSTRAINT "CheckoutQuoteCommissionSnapshot_vendorProceedsMinor_check" CHECK ("vendorProceedsMinor" >= 0)
);

-- CreateIndex
CREATE INDEX "CommissionRule_isActive_scope_currency_effectiveFrom_effect_idx" ON "CommissionRule"("isActive", "scope", "currency", "effectiveFrom", "effectiveTo");

-- CreateIndex
CREATE INDEX "CommissionRule_sellerProfileId_isActive_idx" ON "CommissionRule"("sellerProfileId", "isActive");

-- CreateIndex
CREATE INDEX "CommissionRule_categoryId_isActive_idx" ON "CommissionRule"("categoryId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "CheckoutQuote_quoteNumber_key" ON "CheckoutQuote"("quoteNumber");

-- CreateIndex
CREATE UNIQUE INDEX "CheckoutQuote_supersedesQuoteId_key" ON "CheckoutQuote"("supersedesQuoteId");

-- CreateIndex
CREATE INDEX "CheckoutQuote_buyerUserId_createdAt_idx" ON "CheckoutQuote"("buyerUserId", "createdAt");

-- CreateIndex
CREATE INDEX "CheckoutQuote_buyerUserId_status_createdAt_idx" ON "CheckoutQuote"("buyerUserId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "CheckoutQuote_status_expiresAt_idx" ON "CheckoutQuote"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "CheckoutQuote_cartId_createdAt_idx" ON "CheckoutQuote"("cartId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CheckoutQuote_buyerUserId_idempotencyKey_key" ON "CheckoutQuote"("buyerUserId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "CheckoutVendorGroup_quoteId_idx" ON "CheckoutVendorGroup"("quoteId");

-- CreateIndex
CREATE INDEX "CheckoutVendorGroup_shopId_idx" ON "CheckoutVendorGroup"("shopId");

-- CreateIndex
CREATE INDEX "CheckoutVendorGroup_sellerProfileId_idx" ON "CheckoutVendorGroup"("sellerProfileId");

-- CreateIndex
CREATE UNIQUE INDEX "CheckoutVendorGroup_quoteId_shopId_key" ON "CheckoutVendorGroup"("quoteId", "shopId");

-- CreateIndex
CREATE INDEX "CheckoutQuoteItem_quoteId_idx" ON "CheckoutQuoteItem"("quoteId");

-- CreateIndex
CREATE INDEX "CheckoutQuoteItem_vendorGroupId_idx" ON "CheckoutQuoteItem"("vendorGroupId");

-- CreateIndex
CREATE INDEX "CheckoutQuoteItem_productOfferId_idx" ON "CheckoutQuoteItem"("productOfferId");

-- CreateIndex
CREATE UNIQUE INDEX "CheckoutQuoteItem_quoteId_productOfferId_key" ON "CheckoutQuoteItem"("quoteId", "productOfferId");

-- CreateIndex
CREATE UNIQUE INDEX "CheckoutQuoteCommissionSnapshot_quoteItemId_key" ON "CheckoutQuoteCommissionSnapshot"("quoteItemId");

-- CreateIndex
CREATE INDEX "CheckoutQuoteCommissionSnapshot_vendorGroupId_idx" ON "CheckoutQuoteCommissionSnapshot"("vendorGroupId");

-- CreateIndex
CREATE INDEX "CheckoutQuoteCommissionSnapshot_commissionRuleId_idx" ON "CheckoutQuoteCommissionSnapshot"("commissionRuleId");

-- AddForeignKey
ALTER TABLE "CommissionRule" ADD CONSTRAINT "CommissionRule_sellerProfileId_fkey" FOREIGN KEY ("sellerProfileId") REFERENCES "SellerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommissionRule" ADD CONSTRAINT "CommissionRule_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommissionRule" ADD CONSTRAINT "CommissionRule_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckoutQuote" ADD CONSTRAINT "CheckoutQuote_buyerUserId_fkey" FOREIGN KEY ("buyerUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckoutQuote" ADD CONSTRAINT "CheckoutQuote_cartId_fkey" FOREIGN KEY ("cartId") REFERENCES "Cart"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckoutQuote" ADD CONSTRAINT "CheckoutQuote_supersedesQuoteId_fkey" FOREIGN KEY ("supersedesQuoteId") REFERENCES "CheckoutQuote"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckoutVendorGroup" ADD CONSTRAINT "CheckoutVendorGroup_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "CheckoutQuote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckoutVendorGroup" ADD CONSTRAINT "CheckoutVendorGroup_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckoutVendorGroup" ADD CONSTRAINT "CheckoutVendorGroup_sellerProfileId_fkey" FOREIGN KEY ("sellerProfileId") REFERENCES "SellerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckoutQuoteItem" ADD CONSTRAINT "CheckoutQuoteItem_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "CheckoutQuote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckoutQuoteItem" ADD CONSTRAINT "CheckoutQuoteItem_vendorGroupId_fkey" FOREIGN KEY ("vendorGroupId") REFERENCES "CheckoutVendorGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckoutQuoteItem" ADD CONSTRAINT "CheckoutQuoteItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckoutQuoteItem" ADD CONSTRAINT "CheckoutQuoteItem_productOfferId_fkey" FOREIGN KEY ("productOfferId") REFERENCES "ProductOffer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckoutQuoteItem" ADD CONSTRAINT "CheckoutQuoteItem_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckoutQuoteItem" ADD CONSTRAINT "CheckoutQuoteItem_sellerProfileId_fkey" FOREIGN KEY ("sellerProfileId") REFERENCES "SellerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckoutQuoteItem" ADD CONSTRAINT "CheckoutQuoteItem_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckoutQuoteCommissionSnapshot" ADD CONSTRAINT "CheckoutQuoteCommissionSnapshot_quoteItemId_fkey" FOREIGN KEY ("quoteItemId") REFERENCES "CheckoutQuoteItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckoutQuoteCommissionSnapshot" ADD CONSTRAINT "CheckoutQuoteCommissionSnapshot_vendorGroupId_fkey" FOREIGN KEY ("vendorGroupId") REFERENCES "CheckoutVendorGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckoutQuoteCommissionSnapshot" ADD CONSTRAINT "CheckoutQuoteCommissionSnapshot_commissionRuleId_fkey" FOREIGN KEY ("commissionRuleId") REFERENCES "CommissionRule"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Seed initial GLOBAL_DEFAULT commission rule (10% = 1000 bps, non-commissionable delivery)
INSERT INTO "CommissionRule" (
    "id",
    "scope",
    "rateBps",
    "fixedFeeMinor",
    "applyToDelivery",
    "currency",
    "version",
    "priority",
    "effectiveFrom",
    "isActive",
    "createdAt",
    "updatedAt"
) VALUES (
    'cr_global_default_kes_v1',
    'GLOBAL_DEFAULT',
    1000,
    0,
    false,
    'KES',
    1,
    0,
    CURRENT_TIMESTAMP,
    true,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
) ON CONFLICT ("id") DO NOTHING;

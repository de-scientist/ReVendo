-- CreateEnum
CREATE TYPE "CheckoutGroupStatus" AS ENUM ('AWAITING_PAYMENT', 'PAYMENT_PENDING', 'PARTIALLY_PAID', 'PAID', 'CANCELLED', 'EXPIRED', 'COMPLETED');

-- CreateEnum
CREATE TYPE "VendorOrderStatus" AS ENUM ('AWAITING_PAYMENT', 'PAYMENT_PENDING', 'PAID', 'CANCELLED', 'EXPIRED', 'PROCESSING', 'COMPLETED', 'DISPUTED');

-- CreateEnum
CREATE TYPE "InventoryReservationStatus" AS ENUM ('ACTIVE', 'RELEASED', 'CONSUMED', 'EXPIRED');

-- AlterEnum
ALTER TYPE "CheckoutQuoteStatus" ADD VALUE 'CONVERTED';

-- AlterTable
ALTER TABLE "CheckoutQuote" ADD COLUMN     "convertedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "ProductOffer" ADD COLUMN     "reservedQuantity" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "CheckoutGroup" (
    "id" VARCHAR(30) NOT NULL,
    "orderNumber" VARCHAR(40) NOT NULL,
    "buyerUserId" VARCHAR(30) NOT NULL,
    "sourceQuoteId" VARCHAR(30) NOT NULL,
    "status" "CheckoutGroupStatus" NOT NULL DEFAULT 'AWAITING_PAYMENT',
    "currency" VARCHAR(3) NOT NULL DEFAULT 'KES',
    "itemCount" INTEGER NOT NULL,
    "totalQuantity" INTEGER NOT NULL,
    "vendorOrderCount" INTEGER NOT NULL,
    "merchandiseSubtotalMinor" BIGINT NOT NULL,
    "deliveryTotalMinor" BIGINT,
    "taxTotalMinor" BIGINT,
    "paymentFeeMinor" BIGINT,
    "grandTotalMinor" BIGINT,
    "paymentStatus" VARCHAR(30) NOT NULL DEFAULT 'UNPAID',
    "policySnapshot" JSONB NOT NULL,
    "reservationExpiresAt" TIMESTAMP(3) NOT NULL,
    "cancelledAt" TIMESTAMP(3),
    "cancellationReason" VARCHAR(255),
    "expiredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CheckoutGroup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VendorOrder" (
    "id" VARCHAR(30) NOT NULL,
    "vendorOrderNumber" VARCHAR(45) NOT NULL,
    "checkoutGroupId" VARCHAR(30) NOT NULL,
    "buyerUserId" VARCHAR(30) NOT NULL,
    "sellerProfileId" VARCHAR(30) NOT NULL,
    "shopId" VARCHAR(30) NOT NULL,
    "shopName" VARCHAR(120) NOT NULL,
    "shopSlug" VARCHAR(140) NOT NULL,
    "shopCounty" VARCHAR(80),
    "shopTown" VARCHAR(80),
    "status" "VendorOrderStatus" NOT NULL DEFAULT 'AWAITING_PAYMENT',
    "currency" VARCHAR(3) NOT NULL DEFAULT 'KES',
    "itemCount" INTEGER NOT NULL,
    "totalQuantity" INTEGER NOT NULL,
    "merchandiseSubtotalMinor" BIGINT NOT NULL,
    "deliveryFeeMinor" BIGINT,
    "commissionTotalMinor" BIGINT NOT NULL,
    "vendorProceedsTotalMinor" BIGINT NOT NULL,
    "reservationExpiresAt" TIMESTAMP(3) NOT NULL,
    "cancelledAt" TIMESTAMP(3),
    "cancellationReason" VARCHAR(255),
    "expiredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VendorOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderItem" (
    "id" VARCHAR(30) NOT NULL,
    "vendorOrderId" VARCHAR(30) NOT NULL,
    "sourceQuoteItemId" VARCHAR(30),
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
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderCommissionSnapshot" (
    "id" VARCHAR(30) NOT NULL,
    "orderItemId" VARCHAR(30) NOT NULL,
    "vendorOrderId" VARCHAR(30) NOT NULL,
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
    "calculatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderCommissionSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryReservation" (
    "id" VARCHAR(30) NOT NULL,
    "reservationRef" VARCHAR(45) NOT NULL,
    "productOfferId" VARCHAR(30) NOT NULL,
    "checkoutGroupId" VARCHAR(30) NOT NULL,
    "vendorOrderId" VARCHAR(30) NOT NULL,
    "orderItemId" VARCHAR(30) NOT NULL,
    "quantity" INTEGER NOT NULL,
    "status" "InventoryReservationStatus" NOT NULL DEFAULT 'ACTIVE',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "releasedAt" TIMESTAMP(3),
    "expiredAt" TIMESTAMP(3),
    "consumedAt" TIMESTAMP(3),
    "releaseReason" VARCHAR(255),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InventoryReservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CheckoutGroupStatusHistory" (
    "id" VARCHAR(30) NOT NULL,
    "checkoutGroupId" VARCHAR(30) NOT NULL,
    "previousStatus" "CheckoutGroupStatus",
    "newStatus" "CheckoutGroupStatus" NOT NULL,
    "actorType" VARCHAR(30) NOT NULL,
    "actorUserId" VARCHAR(30),
    "reason" VARCHAR(255),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CheckoutGroupStatusHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderStatusHistory" (
    "id" VARCHAR(30) NOT NULL,
    "vendorOrderId" VARCHAR(30) NOT NULL,
    "previousStatus" "VendorOrderStatus",
    "newStatus" "VendorOrderStatus" NOT NULL,
    "actorType" VARCHAR(30) NOT NULL,
    "actorUserId" VARCHAR(30),
    "reason" VARCHAR(255),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderStatusHistory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CheckoutGroup_orderNumber_key" ON "CheckoutGroup"("orderNumber");

-- CreateIndex
CREATE UNIQUE INDEX "CheckoutGroup_sourceQuoteId_key" ON "CheckoutGroup"("sourceQuoteId");

-- CreateIndex
CREATE INDEX "CheckoutGroup_buyerUserId_createdAt_idx" ON "CheckoutGroup"("buyerUserId", "createdAt");

-- CreateIndex
CREATE INDEX "CheckoutGroup_buyerUserId_status_createdAt_idx" ON "CheckoutGroup"("buyerUserId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "CheckoutGroup_status_reservationExpiresAt_idx" ON "CheckoutGroup"("status", "reservationExpiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "VendorOrder_vendorOrderNumber_key" ON "VendorOrder"("vendorOrderNumber");

-- CreateIndex
CREATE INDEX "VendorOrder_checkoutGroupId_idx" ON "VendorOrder"("checkoutGroupId");

-- CreateIndex
CREATE INDEX "VendorOrder_buyerUserId_createdAt_idx" ON "VendorOrder"("buyerUserId", "createdAt");

-- CreateIndex
CREATE INDEX "VendorOrder_sellerProfileId_status_createdAt_idx" ON "VendorOrder"("sellerProfileId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "VendorOrder_shopId_status_createdAt_idx" ON "VendorOrder"("shopId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "VendorOrder_status_reservationExpiresAt_idx" ON "VendorOrder"("status", "reservationExpiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "VendorOrder_checkoutGroupId_shopId_key" ON "VendorOrder"("checkoutGroupId", "shopId");

-- CreateIndex
CREATE UNIQUE INDEX "OrderItem_sourceQuoteItemId_key" ON "OrderItem"("sourceQuoteItemId");

-- CreateIndex
CREATE INDEX "OrderItem_vendorOrderId_idx" ON "OrderItem"("vendorOrderId");

-- CreateIndex
CREATE INDEX "OrderItem_productOfferId_idx" ON "OrderItem"("productOfferId");

-- CreateIndex
CREATE INDEX "OrderItem_productId_idx" ON "OrderItem"("productId");

-- CreateIndex
CREATE UNIQUE INDEX "OrderItem_vendorOrderId_productOfferId_key" ON "OrderItem"("vendorOrderId", "productOfferId");

-- CreateIndex
CREATE UNIQUE INDEX "OrderCommissionSnapshot_orderItemId_key" ON "OrderCommissionSnapshot"("orderItemId");

-- CreateIndex
CREATE INDEX "OrderCommissionSnapshot_vendorOrderId_idx" ON "OrderCommissionSnapshot"("vendorOrderId");

-- CreateIndex
CREATE INDEX "OrderCommissionSnapshot_commissionRuleId_idx" ON "OrderCommissionSnapshot"("commissionRuleId");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryReservation_reservationRef_key" ON "InventoryReservation"("reservationRef");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryReservation_orderItemId_key" ON "InventoryReservation"("orderItemId");

-- CreateIndex
CREATE INDEX "InventoryReservation_status_expiresAt_idx" ON "InventoryReservation"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "InventoryReservation_productOfferId_status_idx" ON "InventoryReservation"("productOfferId", "status");

-- CreateIndex
CREATE INDEX "InventoryReservation_checkoutGroupId_idx" ON "InventoryReservation"("checkoutGroupId");

-- CreateIndex
CREATE INDEX "InventoryReservation_vendorOrderId_idx" ON "InventoryReservation"("vendorOrderId");

-- CreateIndex
CREATE INDEX "CheckoutGroupStatusHistory_checkoutGroupId_createdAt_idx" ON "CheckoutGroupStatusHistory"("checkoutGroupId", "createdAt");

-- CreateIndex
CREATE INDEX "OrderStatusHistory_vendorOrderId_createdAt_idx" ON "OrderStatusHistory"("vendorOrderId", "createdAt");

-- AddForeignKey
ALTER TABLE "CheckoutGroup" ADD CONSTRAINT "CheckoutGroup_buyerUserId_fkey" FOREIGN KEY ("buyerUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckoutGroup" ADD CONSTRAINT "CheckoutGroup_sourceQuoteId_fkey" FOREIGN KEY ("sourceQuoteId") REFERENCES "CheckoutQuote"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorOrder" ADD CONSTRAINT "VendorOrder_checkoutGroupId_fkey" FOREIGN KEY ("checkoutGroupId") REFERENCES "CheckoutGroup"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorOrder" ADD CONSTRAINT "VendorOrder_buyerUserId_fkey" FOREIGN KEY ("buyerUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorOrder" ADD CONSTRAINT "VendorOrder_sellerProfileId_fkey" FOREIGN KEY ("sellerProfileId") REFERENCES "SellerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorOrder" ADD CONSTRAINT "VendorOrder_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_vendorOrderId_fkey" FOREIGN KEY ("vendorOrderId") REFERENCES "VendorOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_productOfferId_fkey" FOREIGN KEY ("productOfferId") REFERENCES "ProductOffer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_sellerProfileId_fkey" FOREIGN KEY ("sellerProfileId") REFERENCES "SellerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderCommissionSnapshot" ADD CONSTRAINT "OrderCommissionSnapshot_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "OrderItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderCommissionSnapshot" ADD CONSTRAINT "OrderCommissionSnapshot_vendorOrderId_fkey" FOREIGN KEY ("vendorOrderId") REFERENCES "VendorOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderCommissionSnapshot" ADD CONSTRAINT "OrderCommissionSnapshot_commissionRuleId_fkey" FOREIGN KEY ("commissionRuleId") REFERENCES "CommissionRule"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryReservation" ADD CONSTRAINT "InventoryReservation_productOfferId_fkey" FOREIGN KEY ("productOfferId") REFERENCES "ProductOffer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryReservation" ADD CONSTRAINT "InventoryReservation_checkoutGroupId_fkey" FOREIGN KEY ("checkoutGroupId") REFERENCES "CheckoutGroup"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryReservation" ADD CONSTRAINT "InventoryReservation_vendorOrderId_fkey" FOREIGN KEY ("vendorOrderId") REFERENCES "VendorOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryReservation" ADD CONSTRAINT "InventoryReservation_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "OrderItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckoutGroupStatusHistory" ADD CONSTRAINT "CheckoutGroupStatusHistory_checkoutGroupId_fkey" FOREIGN KEY ("checkoutGroupId") REFERENCES "CheckoutGroup"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderStatusHistory" ADD CONSTRAINT "OrderStatusHistory_vendorOrderId_fkey" FOREIGN KEY ("vendorOrderId") REFERENCES "VendorOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddCheckConstraints (Database-enforced inventory and financial invariants)
ALTER TABLE "ProductOffer" ADD CONSTRAINT "ProductOffer_stockQuantity_non_negative_check" CHECK ("stockQuantity" >= 0);
ALTER TABLE "ProductOffer" ADD CONSTRAINT "ProductOffer_reservedQuantity_non_negative_check" CHECK ("reservedQuantity" >= 0);
ALTER TABLE "ProductOffer" ADD CONSTRAINT "ProductOffer_reserved_lte_stock_check" CHECK ("reservedQuantity" <= "stockQuantity");

ALTER TABLE "CheckoutGroup" ADD CONSTRAINT "CheckoutGroup_itemCount_check" CHECK ("itemCount" > 0);
ALTER TABLE "CheckoutGroup" ADD CONSTRAINT "CheckoutGroup_totalQuantity_check" CHECK ("totalQuantity" > 0);
ALTER TABLE "CheckoutGroup" ADD CONSTRAINT "CheckoutGroup_vendorOrderCount_check" CHECK ("vendorOrderCount" > 0);
ALTER TABLE "CheckoutGroup" ADD CONSTRAINT "CheckoutGroup_merchandiseSubtotalMinor_check" CHECK ("merchandiseSubtotalMinor" >= 0);

ALTER TABLE "VendorOrder" ADD CONSTRAINT "VendorOrder_itemCount_check" CHECK ("itemCount" > 0);
ALTER TABLE "VendorOrder" ADD CONSTRAINT "VendorOrder_totalQuantity_check" CHECK ("totalQuantity" > 0);
ALTER TABLE "VendorOrder" ADD CONSTRAINT "VendorOrder_merchandiseSubtotalMinor_check" CHECK ("merchandiseSubtotalMinor" >= 0);
ALTER TABLE "VendorOrder" ADD CONSTRAINT "VendorOrder_commissionTotalMinor_check" CHECK ("commissionTotalMinor" >= 0);
ALTER TABLE "VendorOrder" ADD CONSTRAINT "VendorOrder_vendorProceedsTotalMinor_check" CHECK ("vendorProceedsTotalMinor" >= 0);

ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_quantity_check" CHECK ("quantity" > 0);
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_unitPriceMinor_check" CHECK ("unitPriceMinor" >= 0);
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_lineSubtotalMinor_check" CHECK ("lineSubtotalMinor" >= 0);

ALTER TABLE "OrderCommissionSnapshot" ADD CONSTRAINT "OrderCommissionSnapshot_rateBps_check" CHECK ("rateBps" >= 0 AND "rateBps" <= 10000);
ALTER TABLE "OrderCommissionSnapshot" ADD CONSTRAINT "OrderCommissionSnapshot_fixedFeeMinor_check" CHECK ("fixedFeeMinor" >= 0);
ALTER TABLE "OrderCommissionSnapshot" ADD CONSTRAINT "OrderCommissionSnapshot_baseAmountMinor_check" CHECK ("baseAmountMinor" >= 0);
ALTER TABLE "OrderCommissionSnapshot" ADD CONSTRAINT "OrderCommissionSnapshot_commissionMinor_check" CHECK ("commissionMinor" >= 0);
ALTER TABLE "OrderCommissionSnapshot" ADD CONSTRAINT "OrderCommissionSnapshot_vendorProceedsMinor_check" CHECK ("vendorProceedsMinor" >= 0);

ALTER TABLE "InventoryReservation" ADD CONSTRAINT "InventoryReservation_quantity_check" CHECK ("quantity" > 0);

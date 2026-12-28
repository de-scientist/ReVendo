-- CreateEnum
CREATE TYPE "ProductOfferCondition" AS ENUM ('NEW', 'USED', 'REFURBISHED', 'OPEN_BOX');

-- CreateEnum
CREATE TYPE "ProductOfferStatus" AS ENUM ('DRAFT', 'PENDING_REVIEW', 'ACTIVE', 'REJECTED', 'SUSPENDED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "WarrantyType" AS ENUM ('MANUFACTURER', 'SELLER', 'NONE', 'OTHER');

-- CreateEnum
CREATE TYPE "ReturnPolicyType" AS ENUM ('ACCEPTED', 'NOT_ACCEPTED', 'CONDITIONAL');

-- CreateTable
CREATE TABLE "ProductOffer" (
    "id" VARCHAR(30) NOT NULL,
    "sellerProfileId" VARCHAR(30) NOT NULL,
    "shopId" VARCHAR(30) NOT NULL,
    "productId" VARCHAR(30) NOT NULL,
    "vendorSku" VARCHAR(80) NOT NULL,
    "priceMinor" BIGINT NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'KES',
    "stockQuantity" INTEGER NOT NULL DEFAULT 0,
    "condition" "ProductOfferCondition" NOT NULL,
    "status" "ProductOfferStatus" NOT NULL DEFAULT 'DRAFT',
    "offerTitle" VARCHAR(200),
    "offerDescription" TEXT,
    "warrantyType" "WarrantyType" NOT NULL,
    "warrantyDurationMonths" INTEGER,
    "warrantyDescription" VARCHAR(500),
    "returnPolicyType" "ReturnPolicyType" NOT NULL,
    "returnWindowDays" INTEGER,
    "returnPolicyDescription" VARCHAR(500),
    "submittedAt" TIMESTAMP(3),
    "reviewedAt" TIMESTAMP(3),
    "reviewedByUserId" VARCHAR(30),
    "rejectionReason" VARCHAR(500),
    "publishedAt" TIMESTAMP(3),
    "suspendedAt" TIMESTAMP(3),
    "suspendedByUserId" VARCHAR(30),
    "suspensionReason" VARCHAR(500),
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductOffer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProductOffer_shopId_productId_condition_idx" ON "ProductOffer"("shopId", "productId", "condition");

-- CreateIndex
CREATE INDEX "ProductOffer_sellerProfileId_status_createdAt_idx" ON "ProductOffer"("sellerProfileId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "ProductOffer_shopId_status_createdAt_idx" ON "ProductOffer"("shopId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "ProductOffer_productId_status_priceMinor_idx" ON "ProductOffer"("productId", "status", "priceMinor");

-- CreateIndex
CREATE INDEX "ProductOffer_status_createdAt_idx" ON "ProductOffer"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ProductOffer_sellerProfileId_vendorSku_key" ON "ProductOffer"("sellerProfileId", "vendorSku");

-- Partial unique index: at most one non-archived offer per (shopId, productId, condition)
CREATE UNIQUE INDEX "ProductOffer_shopId_productId_condition_non_archived_key" ON "ProductOffer"("shopId", "productId", "condition") WHERE "status" <> 'ARCHIVED';

-- Database-level commercial invariants
ALTER TABLE "ProductOffer" ADD CONSTRAINT "ProductOffer_priceMinor_positive_chk" CHECK ("priceMinor" > 0);
ALTER TABLE "ProductOffer" ADD CONSTRAINT "ProductOffer_stockQuantity_non_negative_chk" CHECK ("stockQuantity" >= 0);

-- AddForeignKey
ALTER TABLE "ProductOffer" ADD CONSTRAINT "ProductOffer_sellerProfileId_fkey" FOREIGN KEY ("sellerProfileId") REFERENCES "SellerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductOffer" ADD CONSTRAINT "ProductOffer_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductOffer" ADD CONSTRAINT "ProductOffer_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductOffer" ADD CONSTRAINT "ProductOffer_reviewedByUserId_fkey" FOREIGN KEY ("reviewedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductOffer" ADD CONSTRAINT "ProductOffer_suspendedByUserId_fkey" FOREIGN KEY ("suspendedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

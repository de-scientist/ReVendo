-- CreateEnum
CREATE TYPE "ShopStatus" AS ENUM ('DRAFT', 'ACTIVE', 'SUSPENDED', 'CLOSED');

-- CreateTable
CREATE TABLE "Shop" (
    "id" VARCHAR(30) NOT NULL,
    "sellerProfileId" VARCHAR(30) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "slug" VARCHAR(140) NOT NULL,
    "shortDescription" VARCHAR(280),
    "description" TEXT,
    "logoMediaId" VARCHAR(120),
    "bannerMediaId" VARCHAR(120),
    "county" VARCHAR(80),
    "town" VARCHAR(80),
    "publicEmail" VARCHAR(255),
    "publicPhone" VARCHAR(20),
    "status" "ShopStatus" NOT NULL DEFAULT 'DRAFT',
    "publishedAt" TIMESTAMP(3),
    "suspendedAt" TIMESTAMP(3),
    "suspendedByUserId" VARCHAR(30),
    "suspensionReason" VARCHAR(500),
    "closedAt" TIMESTAMP(3),
    "closedReason" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Shop_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Shop_sellerProfileId_key" ON "Shop"("sellerProfileId");

-- CreateIndex
CREATE UNIQUE INDEX "Shop_slug_key" ON "Shop"("slug");

-- CreateIndex
CREATE INDEX "Shop_status_createdAt_idx" ON "Shop"("status", "createdAt");

-- CreateIndex
CREATE INDEX "Shop_status_county_town_idx" ON "Shop"("status", "county", "town");

-- CreateIndex
CREATE INDEX "Shop_status_name_idx" ON "Shop"("status", "name");

-- AddForeignKey
ALTER TABLE "Shop" ADD CONSTRAINT "Shop_sellerProfileId_fkey" FOREIGN KEY ("sellerProfileId") REFERENCES "SellerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Shop" ADD CONSTRAINT "Shop_suspendedByUserId_fkey" FOREIGN KEY ("suspendedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


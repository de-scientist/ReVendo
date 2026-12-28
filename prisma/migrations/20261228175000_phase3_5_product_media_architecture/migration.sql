-- CreateEnum
CREATE TYPE "MediaStorageProvider" AS ENUM ('LOCAL', 'CLOUDINARY', 'UNCONFIGURED');

-- CreateEnum
CREATE TYPE "MediaResourceType" AS ENUM ('IMAGE');

-- CreateEnum
CREATE TYPE "MediaPurpose" AS ENUM ('PRODUCT_IMAGE', 'OFFER_IMAGE', 'SHOP_LOGO', 'SHOP_BANNER');

-- CreateEnum
CREATE TYPE "MediaLifecycleStatus" AS ENUM ('PENDING_UPLOAD', 'UPLOADED', 'PROCESSING', 'READY', 'REJECTED', 'DELETE_PENDING', 'DELETED', 'FAILED');

-- CreateEnum
CREATE TYPE "MediaModerationStatus" AS ENUM ('PENDING_REVIEW', 'APPROVED', 'REJECTED', 'REMOVED');

-- AlterTable
ALTER TABLE "Shop" ADD COLUMN     "bannerAssetId" VARCHAR(30),
ADD COLUMN     "logoAssetId" VARCHAR(30);

-- CreateTable
CREATE TABLE "MediaAsset" (
    "id" VARCHAR(30) NOT NULL,
    "ownerUserId" VARCHAR(30) NOT NULL,
    "sellerProfileId" VARCHAR(30),
    "purpose" "MediaPurpose" NOT NULL,
    "intendedEntityId" VARCHAR(30),
    "storageProvider" "MediaStorageProvider" NOT NULL,
    "providerAssetId" VARCHAR(255),
    "resourceType" "MediaResourceType" NOT NULL DEFAULT 'IMAGE',
    "mimeType" VARCHAR(100) NOT NULL,
    "fileExtension" VARCHAR(16) NOT NULL,
    "fileSizeBytes" INTEGER NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "checksumSha256" VARCHAR(64),
    "altText" VARCHAR(280),
    "originalFilename" VARCHAR(255) NOT NULL,
    "lifecycleStatus" "MediaLifecycleStatus" NOT NULL DEFAULT 'PENDING_UPLOAD',
    "moderationStatus" "MediaModerationStatus" NOT NULL DEFAULT 'PENDING_REVIEW',
    "moderationReason" VARCHAR(500),
    "moderatedByUserId" VARCHAR(30),
    "moderatedAt" TIMESTAMP(3),
    "uploadTokenHash" VARCHAR(128),
    "uploadExpiresAt" TIMESTAMP(3),
    "uploadConsumedAt" TIMESTAMP(3),
    "uploadedAt" TIMESTAMP(3),
    "verifiedAt" TIMESTAMP(3),
    "providerMetadata" JSONB,
    "failureReason" VARCHAR(500),
    "deleteRequestedAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "deleteAttempts" INTEGER NOT NULL DEFAULT 0,
    "lastDeleteError" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MediaAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductMedia" (
    "id" VARCHAR(30) NOT NULL,
    "productId" VARCHAR(30) NOT NULL,
    "mediaAssetId" VARCHAR(30) NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "altText" VARCHAR(280),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductMedia_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductOfferMedia" (
    "id" VARCHAR(30) NOT NULL,
    "offerId" VARCHAR(30) NOT NULL,
    "mediaAssetId" VARCHAR(30) NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "altText" VARCHAR(280),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductOfferMedia_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MediaAsset_uploadTokenHash_key" ON "MediaAsset"("uploadTokenHash");

-- CreateIndex
CREATE INDEX "MediaAsset_ownerUserId_createdAt_idx" ON "MediaAsset"("ownerUserId", "createdAt");

-- CreateIndex
CREATE INDEX "MediaAsset_sellerProfileId_purpose_lifecycleStatus_idx" ON "MediaAsset"("sellerProfileId", "purpose", "lifecycleStatus");

-- CreateIndex
CREATE INDEX "MediaAsset_lifecycleStatus_moderationStatus_createdAt_idx" ON "MediaAsset"("lifecycleStatus", "moderationStatus", "createdAt");

-- CreateIndex
CREATE INDEX "MediaAsset_lifecycleStatus_uploadExpiresAt_idx" ON "MediaAsset"("lifecycleStatus", "uploadExpiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "MediaAsset_storageProvider_providerAssetId_key" ON "MediaAsset"("storageProvider", "providerAssetId");

-- CreateIndex
CREATE INDEX "ProductMedia_mediaAssetId_idx" ON "ProductMedia"("mediaAssetId");

-- CreateIndex
CREATE UNIQUE INDEX "ProductMedia_productId_mediaAssetId_key" ON "ProductMedia"("productId", "mediaAssetId");

-- CreateIndex
CREATE UNIQUE INDEX "ProductMedia_productId_sortOrder_key" ON "ProductMedia"("productId", "sortOrder");

-- CreateIndex
CREATE INDEX "ProductOfferMedia_mediaAssetId_idx" ON "ProductOfferMedia"("mediaAssetId");

-- CreateIndex
CREATE UNIQUE INDEX "ProductOfferMedia_offerId_mediaAssetId_key" ON "ProductOfferMedia"("offerId", "mediaAssetId");

-- CreateIndex
CREATE UNIQUE INDEX "ProductOfferMedia_offerId_sortOrder_key" ON "ProductOfferMedia"("offerId", "sortOrder");

-- CreateIndex
CREATE INDEX "Shop_logoAssetId_idx" ON "Shop"("logoAssetId");

-- CreateIndex
CREATE INDEX "Shop_bannerAssetId_idx" ON "Shop"("bannerAssetId");

-- AddForeignKey
ALTER TABLE "Shop" ADD CONSTRAINT "Shop_logoAssetId_fkey" FOREIGN KEY ("logoAssetId") REFERENCES "MediaAsset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Shop" ADD CONSTRAINT "Shop_bannerAssetId_fkey" FOREIGN KEY ("bannerAssetId") REFERENCES "MediaAsset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_sellerProfileId_fkey" FOREIGN KEY ("sellerProfileId") REFERENCES "SellerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_moderatedByUserId_fkey" FOREIGN KEY ("moderatedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductMedia" ADD CONSTRAINT "ProductMedia_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductMedia" ADD CONSTRAINT "ProductMedia_mediaAssetId_fkey" FOREIGN KEY ("mediaAssetId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductOfferMedia" ADD CONSTRAINT "ProductOfferMedia_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "ProductOffer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductOfferMedia" ADD CONSTRAINT "ProductOfferMedia_mediaAssetId_fkey" FOREIGN KEY ("mediaAssetId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Enforce at most one primary image per product and per offer
CREATE UNIQUE INDEX "ProductMedia_one_primary_per_product_idx" ON "ProductMedia" ("productId") WHERE "isPrimary" = true;
CREATE UNIQUE INDEX "ProductOfferMedia_one_primary_per_offer_idx" ON "ProductOfferMedia" ("offerId") WHERE "isPrimary" = true;


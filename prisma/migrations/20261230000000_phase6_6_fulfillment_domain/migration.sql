-- CreateEnum
CREATE TYPE "FulfillmentMethod" AS ENUM ('DELIVERY', 'PICKUP');

-- CreateEnum
CREATE TYPE "FulfillmentStatus" AS ENUM ('PENDING', 'PREPARING', 'READY_FOR_HANDOVER', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'READY_FOR_PICKUP', 'COLLECTED', 'COMPLETED', 'CANCELLED', 'EXCEPTION');

-- CreateEnum
CREATE TYPE "FulfillmentExceptionCategory" AS ENUM ('CARRIER_NO_SHOW', 'DISPATCH_DELAYED', 'BUYER_UNAVAILABLE', 'COLLECTION_VERIFICATION_FAILED', 'INCOMPLETE_ADDRESS', 'GOODS_MISSING', 'GOODS_DAMAGED_OR_INCORRECT', 'BUYER_DISPUTES_RECEIPT', 'HANDOVER_EVIDENCE_INCOMPLETE', 'INVENTORY_STATE_MISMATCH', 'OTHER');

-- CreateEnum
CREATE TYPE "FulfillmentExceptionStatus" AS ENUM ('OPEN', 'IN_REVIEW', 'RESOLVED', 'DISMISSED');

-- CreateTable
CREATE TABLE "Fulfillment" (
    "id" VARCHAR(30) NOT NULL,
    "fulfillmentNumber" VARCHAR(45) NOT NULL,
    "vendorOrderId" VARCHAR(30) NOT NULL,
    "checkoutGroupId" VARCHAR(30) NOT NULL,
    "buyerUserId" VARCHAR(30) NOT NULL,
    "sellerProfileId" VARCHAR(30) NOT NULL,
    "shopId" VARCHAR(30) NOT NULL,
    "method" "FulfillmentMethod" NOT NULL,
    "status" "FulfillmentStatus" NOT NULL DEFAULT 'PENDING',
    "previousStatusBeforeException" "FulfillmentStatus",
    "deliveryAddressSnapshot" JSONB,
    "pickupLocationSnapshot" JSONB,
    "carrierName" VARCHAR(120),
    "carrierContact" VARCHAR(40),
    "trackingReference" VARCHAR(120),
    "handoverEvidenceRef" VARCHAR(255),
    "inventoryConsumedAt" TIMESTAMP(3),
    "preparedAt" TIMESTAMP(3),
    "readyAt" TIMESTAMP(3),
    "dispatchedAt" TIMESTAMP(3),
    "handedOverAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "collectedAt" TIMESTAMP(3),
    "buyerConfirmedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "cancellationReason" VARCHAR(255),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Fulfillment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FulfillmentEvent" (
    "id" VARCHAR(30) NOT NULL,
    "fulfillmentId" VARCHAR(30) NOT NULL,
    "vendorOrderId" VARCHAR(30) NOT NULL,
    "actorId" VARCHAR(30),
    "actorType" VARCHAR(20) NOT NULL,
    "eventType" VARCHAR(60) NOT NULL,
    "fromStatus" "FulfillmentStatus",
    "toStatus" "FulfillmentStatus" NOT NULL,
    "verificationMethod" VARCHAR(40),
    "evidenceReference" VARCHAR(255),
    "trackingReference" VARCHAR(120),
    "correlationId" VARCHAR(64),
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FulfillmentEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CollectionVerification" (
    "id" VARCHAR(30) NOT NULL,
    "fulfillmentId" VARCHAR(30) NOT NULL,
    "vendorOrderId" VARCHAR(30) NOT NULL,
    "tokenHash" VARCHAR(128) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "usedByActorId" VARCHAR(30),
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 5,
    "lastAttemptAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CollectionVerification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FulfillmentException" (
    "id" VARCHAR(30) NOT NULL,
    "fulfillmentId" VARCHAR(30) NOT NULL,
    "vendorOrderId" VARCHAR(30) NOT NULL,
    "reportedByUserId" VARCHAR(30) NOT NULL,
    "reportedByActorType" VARCHAR(20) NOT NULL,
    "category" "FulfillmentExceptionCategory" NOT NULL,
    "status" "FulfillmentExceptionStatus" NOT NULL DEFAULT 'OPEN',
    "description" VARCHAR(1000) NOT NULL,
    "evidenceReference" VARCHAR(255),
    "previousFulfillmentStatus" "FulfillmentStatus" NOT NULL,
    "resolvedByUserId" VARCHAR(30),
    "resolutionNote" VARCHAR(500),
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FulfillmentException_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Fulfillment_fulfillmentNumber_key" ON "Fulfillment"("fulfillmentNumber");

-- CreateIndex
CREATE UNIQUE INDEX "Fulfillment_vendorOrderId_key" ON "Fulfillment"("vendorOrderId");

-- CreateIndex
CREATE INDEX "Fulfillment_checkoutGroupId_idx" ON "Fulfillment"("checkoutGroupId");

-- CreateIndex
CREATE INDEX "Fulfillment_buyerUserId_status_createdAt_idx" ON "Fulfillment"("buyerUserId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "Fulfillment_sellerProfileId_status_createdAt_idx" ON "Fulfillment"("sellerProfileId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "Fulfillment_shopId_status_createdAt_idx" ON "Fulfillment"("shopId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "Fulfillment_status_method_createdAt_idx" ON "Fulfillment"("status", "method", "createdAt");

-- CreateIndex
CREATE INDEX "FulfillmentEvent_fulfillmentId_createdAt_idx" ON "FulfillmentEvent"("fulfillmentId", "createdAt");

-- CreateIndex
CREATE INDEX "FulfillmentEvent_vendorOrderId_createdAt_idx" ON "FulfillmentEvent"("vendorOrderId", "createdAt");

-- CreateIndex
CREATE INDEX "FulfillmentEvent_actorId_createdAt_idx" ON "FulfillmentEvent"("actorId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CollectionVerification_tokenHash_key" ON "CollectionVerification"("tokenHash");

-- CreateIndex
CREATE INDEX "CollectionVerification_fulfillmentId_createdAt_idx" ON "CollectionVerification"("fulfillmentId", "createdAt");

-- CreateIndex
CREATE INDEX "CollectionVerification_vendorOrderId_usedAt_idx" ON "CollectionVerification"("vendorOrderId", "usedAt");

-- CreateIndex
CREATE INDEX "CollectionVerification_expiresAt_idx" ON "CollectionVerification"("expiresAt");

-- CreateIndex
CREATE INDEX "FulfillmentException_fulfillmentId_createdAt_idx" ON "FulfillmentException"("fulfillmentId", "createdAt");

-- CreateIndex
CREATE INDEX "FulfillmentException_vendorOrderId_createdAt_idx" ON "FulfillmentException"("vendorOrderId", "createdAt");

-- CreateIndex
CREATE INDEX "FulfillmentException_status_createdAt_idx" ON "FulfillmentException"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "Fulfillment" ADD CONSTRAINT "Fulfillment_vendorOrderId_fkey" FOREIGN KEY ("vendorOrderId") REFERENCES "VendorOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Fulfillment" ADD CONSTRAINT "Fulfillment_checkoutGroupId_fkey" FOREIGN KEY ("checkoutGroupId") REFERENCES "CheckoutGroup"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Fulfillment" ADD CONSTRAINT "Fulfillment_buyerUserId_fkey" FOREIGN KEY ("buyerUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Fulfillment" ADD CONSTRAINT "Fulfillment_sellerProfileId_fkey" FOREIGN KEY ("sellerProfileId") REFERENCES "SellerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Fulfillment" ADD CONSTRAINT "Fulfillment_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FulfillmentEvent" ADD CONSTRAINT "FulfillmentEvent_fulfillmentId_fkey" FOREIGN KEY ("fulfillmentId") REFERENCES "Fulfillment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FulfillmentEvent" ADD CONSTRAINT "FulfillmentEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollectionVerification" ADD CONSTRAINT "CollectionVerification_fulfillmentId_fkey" FOREIGN KEY ("fulfillmentId") REFERENCES "Fulfillment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FulfillmentException" ADD CONSTRAINT "FulfillmentException_fulfillmentId_fkey" FOREIGN KEY ("fulfillmentId") REFERENCES "Fulfillment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FulfillmentException" ADD CONSTRAINT "FulfillmentException_reportedByUserId_fkey" FOREIGN KEY ("reportedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FulfillmentException" ADD CONSTRAINT "FulfillmentException_resolvedByUserId_fkey" FOREIGN KEY ("resolvedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


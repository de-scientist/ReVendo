-- CreateEnum
CREATE TYPE "PaymentEnvironment" AS ENUM ('SIMULATION', 'SANDBOX', 'PRODUCTION');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('SIMULATION', 'MPESA_STK', 'MPESA_PAYBILL', 'BANK_TRANSFER');

-- CreateEnum
CREATE TYPE "PaymentProvider" AS ENUM ('SIMULATION', 'MPESA_DARAJA', 'BANK_MANUAL');

-- CreateEnum
CREATE TYPE "PaymentIntentStatus" AS ENUM ('CREATED', 'PENDING', 'SUCCEEDED', 'FAILED', 'EXPIRED', 'CANCELLED', 'REQUIRES_RECONCILIATION', 'REVERSED');

-- CreateEnum
CREATE TYPE "PaymentAttemptStatus" AS ENUM ('CREATED', 'INITIATED', 'AWAITING_PROVIDER', 'SUCCEEDED', 'FAILED', 'CANCELLED', 'EXPIRED', 'UNKNOWN', 'REQUIRES_RECONCILIATION');

-- CreateEnum
CREATE TYPE "PaymentEventVerificationStatus" AS ENUM ('UNVERIFIED', 'VERIFIED', 'REJECTED', 'UNMATCHED');

-- CreateEnum
CREATE TYPE "PaymentEventProcessingStatus" AS ENUM ('RECEIVED', 'PROCESSED', 'IGNORED_DUPLICATE', 'FAILED', 'REQUIRES_RECONCILIATION');

-- CreateEnum
CREATE TYPE "PaymentAllocationStatus" AS ENUM ('ALLOCATED', 'REVERSED');

-- CreateEnum
CREATE TYPE "PaymentReconciliationIssueType" AS ENUM ('UNMATCHED_PAYMENT', 'AMOUNT_MISMATCH', 'REFERENCE_MISMATCH', 'LATE_PAYMENT_AFTER_EXPIRY', 'DUPLICATE_PAYMENT', 'EXCESS_PAYMENT', 'UNKNOWN_OUTCOME', 'REVERSAL_RECEIVED', 'MANUAL_BANK_VERIFICATION');

-- CreateEnum
CREATE TYPE "PaymentReconciliationStatus" AS ENUM ('OPEN', 'IN_REVIEW', 'RESOLVED', 'DISMISSED');

-- CreateTable
CREATE TABLE "PaymentIntent" (
    "id" VARCHAR(30) NOT NULL,
    "intentNumber" VARCHAR(40) NOT NULL,
    "checkoutGroupId" VARCHAR(30) NOT NULL,
    "buyerUserId" VARCHAR(30) NOT NULL,
    "environment" "PaymentEnvironment" NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "capturedAmountMinor" BIGINT NOT NULL DEFAULT 0,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'KES',
    "status" "PaymentIntentStatus" NOT NULL DEFAULT 'CREATED',
    "selectedMethod" "PaymentMethod" NOT NULL,
    "referenceCode" VARCHAR(32) NOT NULL,
    "metadata" JSONB,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentIntent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentAttempt" (
    "id" VARCHAR(30) NOT NULL,
    "attemptNumber" VARCHAR(45) NOT NULL,
    "paymentIntentId" VARCHAR(30) NOT NULL,
    "checkoutGroupId" VARCHAR(30) NOT NULL,
    "environment" "PaymentEnvironment" NOT NULL,
    "provider" "PaymentProvider" NOT NULL,
    "paymentMethod" "PaymentMethod" NOT NULL,
    "merchantReference" VARCHAR(80) NOT NULL,
    "providerRequestId" VARCHAR(120),
    "providerMerchantRequestId" VARCHAR(120),
    "providerTransactionRef" VARCHAR(120),
    "amountMinor" BIGINT NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'KES',
    "status" "PaymentAttemptStatus" NOT NULL DEFAULT 'CREATED',
    "maskedPayerRef" VARCHAR(40),
    "initiatedAt" TIMESTAMP(3),
    "lastProviderUpdateAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "failureCode" VARCHAR(60),
    "failureDescription" VARCHAR(255),
    "sanitizedProviderMeta" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentEvent" (
    "id" VARCHAR(30) NOT NULL,
    "environment" "PaymentEnvironment" NOT NULL,
    "provider" "PaymentProvider" NOT NULL,
    "providerEventId" VARCHAR(140),
    "providerTransactionRef" VARCHAR(120),
    "providerRequestId" VARCHAR(120),
    "merchantReference" VARCHAR(80),
    "paymentIntentId" VARCHAR(30),
    "paymentAttemptId" VARCHAR(30),
    "eventType" VARCHAR(60) NOT NULL,
    "verificationStatus" "PaymentEventVerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "processingStatus" "PaymentEventProcessingStatus" NOT NULL DEFAULT 'RECEIVED',
    "processingResult" VARCHAR(255),
    "amountMinor" BIGINT,
    "currency" VARCHAR(3),
    "sanitizedPayload" JSONB NOT NULL,
    "payloadDigest" VARCHAR(64) NOT NULL,
    "providerTimestamp" TIMESTAMP(3),
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),

    CONSTRAINT "PaymentEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentAllocation" (
    "id" VARCHAR(30) NOT NULL,
    "paymentIntentId" VARCHAR(30) NOT NULL,
    "paymentAttemptId" VARCHAR(30) NOT NULL,
    "checkoutGroupId" VARCHAR(30) NOT NULL,
    "vendorOrderId" VARCHAR(30) NOT NULL,
    "allocatedAmountMinor" BIGINT NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'KES',
    "status" "PaymentAllocationStatus" NOT NULL DEFAULT 'ALLOCATED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reversedAt" TIMESTAMP(3),

    CONSTRAINT "PaymentAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentReconciliationRecord" (
    "id" VARCHAR(30) NOT NULL,
    "environment" "PaymentEnvironment" NOT NULL,
    "issueType" "PaymentReconciliationIssueType" NOT NULL,
    "status" "PaymentReconciliationStatus" NOT NULL DEFAULT 'OPEN',
    "provider" "PaymentProvider" NOT NULL,
    "paymentIntentId" VARCHAR(30),
    "paymentAttemptId" VARCHAR(30),
    "paymentEventId" VARCHAR(30),
    "checkoutGroupId" VARCHAR(30),
    "providerTransactionRef" VARCHAR(120),
    "expectedAmountMinor" BIGINT,
    "observedAmountMinor" BIGINT,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'KES',
    "summary" VARCHAR(255) NOT NULL,
    "details" JSONB,
    "resolvedByUserId" VARCHAR(30),
    "resolutionNote" VARCHAR(500),
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentReconciliationRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PaymentIntent_intentNumber_key" ON "PaymentIntent"("intentNumber");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentIntent_checkoutGroupId_key" ON "PaymentIntent"("checkoutGroupId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentIntent_referenceCode_key" ON "PaymentIntent"("referenceCode");

-- CreateIndex
CREATE INDEX "PaymentIntent_buyerUserId_createdAt_idx" ON "PaymentIntent"("buyerUserId", "createdAt");

-- CreateIndex
CREATE INDEX "PaymentIntent_status_expiresAt_idx" ON "PaymentIntent"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "PaymentIntent_environment_status_idx" ON "PaymentIntent"("environment", "status");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentAttempt_attemptNumber_key" ON "PaymentAttempt"("attemptNumber");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentAttempt_merchantReference_key" ON "PaymentAttempt"("merchantReference");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentAttempt_providerRequestId_key" ON "PaymentAttempt"("providerRequestId");

-- CreateIndex
CREATE INDEX "PaymentAttempt_paymentIntentId_createdAt_idx" ON "PaymentAttempt"("paymentIntentId", "createdAt");

-- CreateIndex
CREATE INDEX "PaymentAttempt_checkoutGroupId_idx" ON "PaymentAttempt"("checkoutGroupId");

-- CreateIndex
CREATE INDEX "PaymentAttempt_status_expiresAt_idx" ON "PaymentAttempt"("status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentAttempt_provider_providerTransactionRef_key" ON "PaymentAttempt"("provider", "providerTransactionRef");

-- CreateIndex
CREATE INDEX "PaymentEvent_paymentIntentId_receivedAt_idx" ON "PaymentEvent"("paymentIntentId", "receivedAt");

-- CreateIndex
CREATE INDEX "PaymentEvent_paymentAttemptId_receivedAt_idx" ON "PaymentEvent"("paymentAttemptId", "receivedAt");

-- CreateIndex
CREATE INDEX "PaymentEvent_processingStatus_receivedAt_idx" ON "PaymentEvent"("processingStatus", "receivedAt");

-- CreateIndex
CREATE INDEX "PaymentEvent_providerTransactionRef_idx" ON "PaymentEvent"("providerTransactionRef");

-- CreateIndex
CREATE INDEX "PaymentEvent_providerRequestId_idx" ON "PaymentEvent"("providerRequestId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentEvent_provider_providerEventId_key" ON "PaymentEvent"("provider", "providerEventId");

-- CreateIndex
CREATE INDEX "PaymentAllocation_checkoutGroupId_idx" ON "PaymentAllocation"("checkoutGroupId");

-- CreateIndex
CREATE INDEX "PaymentAllocation_vendorOrderId_idx" ON "PaymentAllocation"("vendorOrderId");

-- CreateIndex
CREATE INDEX "PaymentAllocation_paymentAttemptId_idx" ON "PaymentAllocation"("paymentAttemptId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentAllocation_paymentIntentId_vendorOrderId_key" ON "PaymentAllocation"("paymentIntentId", "vendorOrderId");

-- CreateIndex
CREATE INDEX "PaymentReconciliationRecord_status_issueType_createdAt_idx" ON "PaymentReconciliationRecord"("status", "issueType", "createdAt");

-- CreateIndex
CREATE INDEX "PaymentReconciliationRecord_paymentIntentId_idx" ON "PaymentReconciliationRecord"("paymentIntentId");

-- CreateIndex
CREATE INDEX "PaymentReconciliationRecord_checkoutGroupId_idx" ON "PaymentReconciliationRecord"("checkoutGroupId");

-- CreateIndex
CREATE INDEX "PaymentReconciliationRecord_providerTransactionRef_idx" ON "PaymentReconciliationRecord"("providerTransactionRef");

-- AddForeignKey
ALTER TABLE "PaymentIntent" ADD CONSTRAINT "PaymentIntent_checkoutGroupId_fkey" FOREIGN KEY ("checkoutGroupId") REFERENCES "CheckoutGroup"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentIntent" ADD CONSTRAINT "PaymentIntent_buyerUserId_fkey" FOREIGN KEY ("buyerUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentAttempt" ADD CONSTRAINT "PaymentAttempt_paymentIntentId_fkey" FOREIGN KEY ("paymentIntentId") REFERENCES "PaymentIntent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentEvent" ADD CONSTRAINT "PaymentEvent_paymentIntentId_fkey" FOREIGN KEY ("paymentIntentId") REFERENCES "PaymentIntent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentEvent" ADD CONSTRAINT "PaymentEvent_paymentAttemptId_fkey" FOREIGN KEY ("paymentAttemptId") REFERENCES "PaymentAttempt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "PaymentAllocation_paymentIntentId_fkey" FOREIGN KEY ("paymentIntentId") REFERENCES "PaymentIntent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "PaymentAllocation_paymentAttemptId_fkey" FOREIGN KEY ("paymentAttemptId") REFERENCES "PaymentAttempt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "PaymentAllocation_checkoutGroupId_fkey" FOREIGN KEY ("checkoutGroupId") REFERENCES "CheckoutGroup"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "PaymentAllocation_vendorOrderId_fkey" FOREIGN KEY ("vendorOrderId") REFERENCES "VendorOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentReconciliationRecord" ADD CONSTRAINT "PaymentReconciliationRecord_paymentIntentId_fkey" FOREIGN KEY ("paymentIntentId") REFERENCES "PaymentIntent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentReconciliationRecord" ADD CONSTRAINT "PaymentReconciliationRecord_paymentAttemptId_fkey" FOREIGN KEY ("paymentAttemptId") REFERENCES "PaymentAttempt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentReconciliationRecord" ADD CONSTRAINT "PaymentReconciliationRecord_paymentEventId_fkey" FOREIGN KEY ("paymentEventId") REFERENCES "PaymentEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentReconciliationRecord" ADD CONSTRAINT "PaymentReconciliationRecord_checkoutGroupId_fkey" FOREIGN KEY ("checkoutGroupId") REFERENCES "CheckoutGroup"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentReconciliationRecord" ADD CONSTRAINT "PaymentReconciliationRecord_resolvedByUserId_fkey" FOREIGN KEY ("resolvedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Monetary CHECK constraints
ALTER TABLE "PaymentIntent" ADD CONSTRAINT "PaymentIntent_amountMinor_positive_check" CHECK ("amountMinor" > 0);
ALTER TABLE "PaymentIntent" ADD CONSTRAINT "PaymentIntent_capturedAmountMinor_non_negative_check" CHECK ("capturedAmountMinor" >= 0);
ALTER TABLE "PaymentAttempt" ADD CONSTRAINT "PaymentAttempt_amountMinor_positive_check" CHECK ("amountMinor" > 0);
ALTER TABLE "PaymentEvent" ADD CONSTRAINT "PaymentEvent_amountMinor_non_negative_check" CHECK ("amountMinor" IS NULL OR "amountMinor" >= 0);
ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "PaymentAllocation_allocatedAmountMinor_positive_check" CHECK ("allocatedAmountMinor" > 0);
ALTER TABLE "PaymentReconciliationRecord" ADD CONSTRAINT "PaymentReconciliationRecord_amounts_non_negative_check" CHECK (("expectedAmountMinor" IS NULL OR "expectedAmountMinor" >= 0) AND ("observedAmountMinor" IS NULL OR "observedAmountMinor" >= 0));


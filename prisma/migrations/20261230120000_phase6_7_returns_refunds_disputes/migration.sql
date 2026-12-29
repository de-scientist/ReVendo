-- CreateEnum
CREATE TYPE "ReturnPolicyScope" AS ENUM ('GLOBAL_DEFAULT', 'VENDOR', 'CATEGORY', 'PRODUCT_OFFER');

-- CreateEnum
CREATE TYPE "ReturnReason" AS ENUM ('WRONG_ITEM_RECEIVED', 'ITEM_NOT_AS_DESCRIBED', 'DAMAGED_ON_ARRIVAL', 'DEFECTIVE_PRODUCT', 'MISSING_COMPONENTS', 'INCOMPLETE_ORDER', 'DUPLICATE_ORDER', 'BUYER_CHANGED_MIND', 'DELIVERY_PROBLEM', 'OTHER');

-- CreateEnum
CREATE TYPE "ReturnRequestedResolution" AS ENUM ('FULL_REFUND', 'PARTIAL_REFUND', 'REPLACEMENT_REVIEW', 'REPAIR_REVIEW');

-- CreateEnum
CREATE TYPE "ReturnRequestStatus" AS ENUM ('SUBMITTED', 'UNDER_REVIEW', 'INFO_REQUESTED', 'APPROVED', 'REJECTED', 'WITHDRAWN', 'AWAITING_DISPATCH', 'IN_TRANSIT', 'RECEIVED', 'INSPECTION_PENDING', 'INSPECTED', 'CLOSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ReturnInspectionOutcome" AS ENUM ('APPROVED_FOR_RESTOCK', 'REQUIRES_REPAIR', 'QUARANTINED', 'REJECTED_FOR_RESTOCK', 'DISPOSED');

-- CreateEnum
CREATE TYPE "ReturnEvidenceType" AS ENUM ('PRODUCT_PHOTO', 'PACKAGING_PHOTO', 'HANDOVER_EVIDENCE', 'SHIPPING_REFERENCE', 'INSPECTION_DOCUMENT', 'OTHER');

-- CreateEnum
CREATE TYPE "RefundStatus" AS ENUM ('REQUESTED', 'UNDER_REVIEW', 'APPROVED', 'AUTHORIZED', 'PROCESSING', 'SUCCEEDED', 'REJECTED', 'FAILED', 'CANCELLED', 'RECONCILIATION_REQUIRED');

-- CreateEnum
CREATE TYPE "RefundAttemptStatus" AS ENUM ('CREATED', 'INITIATED', 'AWAITING_PROVIDER', 'SUCCEEDED', 'FAILED', 'UNKNOWN', 'REQUIRES_RECONCILIATION', 'CANCELLED');

-- CreateEnum
CREATE TYPE "RefundProvider" AS ENUM ('SIMULATION', 'MPESA_DARAJA_DISABLED', 'BANK_TRANSFER_DISABLED');

-- CreateEnum
CREATE TYPE "RefundCommissionTreatment" AS ENUM ('PENDING_POLICY_DECISION', 'COMMISSION_RETAINED', 'COMMISSION_PROPORTIONAL_REVERSAL');

-- CreateEnum
CREATE TYPE "RefundReconciliationIssueType" AS ENUM ('AMOUNT_MISMATCH', 'CURRENCY_MISMATCH', 'ALLOCATION_MISMATCH', 'DUPLICATE_CALLBACK', 'UNKNOWN_PROVIDER_STATUS', 'REVERSED_OR_DISPUTED_REFUND', 'PROVIDER_FAILURE', 'DELAYED_CONFIRMATION');

-- CreateEnum
CREATE TYPE "DisputeCategory" AS ENUM ('RETURN_DISPUTE', 'REFUND_DISPUTE', 'DELIVERY_HANDOVER_DISPUTE', 'PRODUCT_DESCRIPTION_DISPUTE', 'DAMAGED_OR_MISSING_GOODS', 'CONFLICTING_INSPECTION_EVIDENCE', 'PAYMENT_DISPUTE', 'OTHER');

-- CreateEnum
CREATE TYPE "DisputeStatus" AS ENUM ('OPEN', 'UNDER_REVIEW', 'EVIDENCE_REQUESTED', 'INVESTIGATION', 'ESCALATED', 'RESOLVED', 'REJECTED', 'WITHDRAWN', 'CLOSED');

-- CreateEnum
CREATE TYPE "DisputeEvidenceVisibility" AS ENUM ('SHARED_PARTIES', 'BUYER_AND_ADMIN', 'VENDOR_AND_ADMIN', 'ADMIN_ONLY');

-- CreateEnum
CREATE TYPE "DisputeResolutionOutcome" AS ENUM ('FAVOR_BUYER_FULL_REFUND_ELIGIBLE', 'FAVOR_BUYER_PARTIAL_REFUND_ELIGIBLE', 'FAVOR_VENDOR_NO_REFUND', 'MUTUAL_SETTLEMENT_PENDING_FINANCE', 'RETURN_REINSPECTION_REQUIRED', 'DISMISSED');

-- CreateEnum
CREATE TYPE "InventoryAdjustmentType" AS ENUM ('RETURN_RESTOCK');

-- CreateEnum
CREATE TYPE "InventoryAdjustmentStatus" AS ENUM ('AUTHORIZED_APPLIED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "MediaPurpose" ADD VALUE 'RETURN_EVIDENCE';
ALTER TYPE "MediaPurpose" ADD VALUE 'DISPUTE_EVIDENCE';
ALTER TYPE "MediaPurpose" ADD VALUE 'INSPECTION_EVIDENCE';

-- CreateTable
CREATE TABLE "ReturnPolicy" (
    "id" VARCHAR(30) NOT NULL,
    "scope" "ReturnPolicyScope" NOT NULL,
    "sellerProfileId" VARCHAR(30),
    "categoryId" VARCHAR(30),
    "productOfferId" VARCHAR(30),
    "isReturnable" BOOLEAN NOT NULL DEFAULT true,
    "returnWindowDays" INTEGER,
    "requiresReceiptConfirmation" BOOLEAN NOT NULL DEFAULT true,
    "allowedReasons" JSONB,
    "excludedConditions" JSONB,
    "restockFeeBps" INTEGER NOT NULL DEFAULT 0,
    "shippingCostResponsibility" VARCHAR(40) NOT NULL DEFAULT 'PENDING_POLICY',
    "isApprovedPolicy" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 1,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effectiveTo" TIMESTAMP(3),
    "createdByUserId" VARCHAR(30),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReturnPolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReturnRequest" (
    "id" VARCHAR(30) NOT NULL,
    "returnNumber" VARCHAR(45) NOT NULL,
    "checkoutGroupId" VARCHAR(30) NOT NULL,
    "vendorOrderId" VARCHAR(30) NOT NULL,
    "buyerUserId" VARCHAR(30) NOT NULL,
    "sellerProfileId" VARCHAR(30) NOT NULL,
    "shopId" VARCHAR(30) NOT NULL,
    "reason" "ReturnReason" NOT NULL,
    "explanation" TEXT NOT NULL,
    "requestedResolution" "ReturnRequestedResolution" NOT NULL,
    "status" "ReturnRequestStatus" NOT NULL DEFAULT 'SUBMITTED',
    "eligibilitySnapshot" JSONB NOT NULL,
    "requiresAdminReview" BOOLEAN NOT NULL DEFAULT false,
    "vendorDecisionNote" VARCHAR(1000),
    "adminDecisionNote" VARCHAR(1000),
    "carrierName" VARCHAR(120),
    "trackingReference" VARCHAR(120),
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),
    "approvedAt" TIMESTAMP(3),
    "rejectedAt" TIMESTAMP(3),
    "withdrawnAt" TIMESTAMP(3),
    "dispatchedAt" TIMESTAMP(3),
    "receivedAt" TIMESTAMP(3),
    "inspectedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReturnRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReturnItem" (
    "id" VARCHAR(30) NOT NULL,
    "returnRequestId" VARCHAR(30) NOT NULL,
    "orderItemId" VARCHAR(30) NOT NULL,
    "productOfferId" VARCHAR(30) NOT NULL,
    "productId" VARCHAR(30) NOT NULL,
    "requestedQuantity" INTEGER NOT NULL,
    "authorizedQuantity" INTEGER NOT NULL DEFAULT 0,
    "receivedQuantity" INTEGER NOT NULL DEFAULT 0,
    "inspectedQuantity" INTEGER NOT NULL DEFAULT 0,
    "acceptedQuantity" INTEGER NOT NULL DEFAULT 0,
    "rejectedQuantity" INTEGER NOT NULL DEFAULT 0,
    "restockedQuantity" INTEGER NOT NULL DEFAULT 0,
    "inspectionOutcome" "ReturnInspectionOutcome",
    "inspectionNote" VARCHAR(1000),
    "inspectedByUserId" VARCHAR(30),
    "inspectedAt" TIMESTAMP(3),
    "unitPriceMinorSnapshot" BIGINT NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'KES',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReturnItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReturnEvent" (
    "id" VARCHAR(30) NOT NULL,
    "returnRequestId" VARCHAR(30) NOT NULL,
    "vendorOrderId" VARCHAR(30) NOT NULL,
    "actorId" VARCHAR(30),
    "actorRole" VARCHAR(20) NOT NULL,
    "action" VARCHAR(60) NOT NULL,
    "fromStatus" "ReturnRequestStatus",
    "toStatus" "ReturnRequestStatus" NOT NULL,
    "note" VARCHAR(1000),
    "correlationId" VARCHAR(64),
    "evidenceIds" JSONB,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReturnEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReturnEvidence" (
    "id" VARCHAR(30) NOT NULL,
    "returnRequestId" VARCHAR(30) NOT NULL,
    "returnItemId" VARCHAR(30),
    "uploadedByUserId" VARCHAR(30) NOT NULL,
    "uploaderRole" VARCHAR(20) NOT NULL,
    "evidenceType" "ReturnEvidenceType" NOT NULL,
    "mediaAssetId" VARCHAR(30),
    "fileReference" VARCHAR(255) NOT NULL,
    "contentType" VARCHAR(100),
    "checksumSha256" VARCHAR(64),
    "description" VARCHAR(500),
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReturnEvidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Refund" (
    "id" VARCHAR(30) NOT NULL,
    "refundNumber" VARCHAR(45) NOT NULL,
    "checkoutGroupId" VARCHAR(30) NOT NULL,
    "vendorOrderId" VARCHAR(30) NOT NULL,
    "paymentIntentId" VARCHAR(30),
    "paymentAllocationId" VARCHAR(30),
    "returnRequestId" VARCHAR(30),
    "buyerUserId" VARCHAR(30) NOT NULL,
    "sellerProfileId" VARCHAR(30) NOT NULL,
    "shopId" VARCHAR(30) NOT NULL,
    "reason" VARCHAR(120) NOT NULL,
    "explanation" VARCHAR(1000),
    "status" "RefundStatus" NOT NULL DEFAULT 'REQUESTED',
    "currency" VARCHAR(3) NOT NULL DEFAULT 'KES',
    "merchandiseAmountMinor" BIGINT NOT NULL,
    "deliveryAmountMinor" BIGINT NOT NULL DEFAULT 0,
    "totalAmountMinor" BIGINT NOT NULL,
    "commissionTreatment" "RefundCommissionTreatment" NOT NULL DEFAULT 'PENDING_POLICY_DECISION',
    "commissionImpactMinor" BIGINT,
    "calculationSnapshot" JSONB NOT NULL,
    "initiatingActorId" VARCHAR(30) NOT NULL,
    "initiatingActorRole" VARCHAR(20) NOT NULL,
    "approvedByUserId" VARCHAR(30),
    "approvedAt" TIMESTAMP(3),
    "rejectedByUserId" VARCHAR(30),
    "rejectedAt" TIMESTAMP(3),
    "rejectionReason" VARCHAR(500),
    "succeededAt" TIMESTAMP(3),
    "failedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Refund_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RefundItem" (
    "id" VARCHAR(30) NOT NULL,
    "refundId" VARCHAR(30) NOT NULL,
    "orderItemId" VARCHAR(30) NOT NULL,
    "returnItemId" VARCHAR(30),
    "quantity" INTEGER NOT NULL,
    "unitPriceMinor" BIGINT NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'KES',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RefundItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RefundAuthorization" (
    "id" VARCHAR(30) NOT NULL,
    "refundId" VARCHAR(30) NOT NULL,
    "authorizedAmountMinor" BIGINT NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'KES',
    "paymentAllocationId" VARCHAR(30),
    "authorizingUserId" VARCHAR(30) NOT NULL,
    "authorizationReason" VARCHAR(500) NOT NULL,
    "authorizationRef" VARCHAR(45) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "idempotencyKey" VARCHAR(120) NOT NULL,
    "authorizedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RefundAuthorization_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RefundAttempt" (
    "id" VARCHAR(30) NOT NULL,
    "attemptNumber" VARCHAR(45) NOT NULL,
    "refundId" VARCHAR(30) NOT NULL,
    "authorizationId" VARCHAR(30) NOT NULL,
    "environment" "PaymentEnvironment" NOT NULL,
    "provider" "RefundProvider" NOT NULL,
    "merchantReference" VARCHAR(80) NOT NULL,
    "providerRequestId" VARCHAR(120),
    "providerTransactionRef" VARCHAR(120),
    "amountMinor" BIGINT NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'KES',
    "status" "RefundAttemptStatus" NOT NULL DEFAULT 'CREATED',
    "failureCode" VARCHAR(60),
    "failureDescription" VARCHAR(255),
    "sanitizedProviderMeta" JSONB,
    "initiatedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RefundAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RefundEvent" (
    "id" VARCHAR(30) NOT NULL,
    "refundId" VARCHAR(30) NOT NULL,
    "refundAttemptId" VARCHAR(30),
    "actorId" VARCHAR(30),
    "actorRole" VARCHAR(20) NOT NULL,
    "eventType" VARCHAR(60) NOT NULL,
    "fromStatus" "RefundStatus",
    "toStatus" "RefundStatus" NOT NULL,
    "provider" "RefundProvider",
    "providerEventId" VARCHAR(140),
    "amountMinor" BIGINT,
    "currency" VARCHAR(3),
    "sanitizedPayload" JSONB,
    "note" VARCHAR(1000),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RefundEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RefundReconciliationRecord" (
    "id" VARCHAR(30) NOT NULL,
    "refundId" VARCHAR(30) NOT NULL,
    "refundAttemptId" VARCHAR(30),
    "issueType" "RefundReconciliationIssueType" NOT NULL,
    "status" "PaymentReconciliationStatus" NOT NULL DEFAULT 'OPEN',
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

    CONSTRAINT "RefundReconciliationRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Dispute" (
    "id" VARCHAR(30) NOT NULL,
    "disputeNumber" VARCHAR(45) NOT NULL,
    "checkoutGroupId" VARCHAR(30) NOT NULL,
    "vendorOrderId" VARCHAR(30) NOT NULL,
    "fulfillmentId" VARCHAR(30),
    "returnRequestId" VARCHAR(30),
    "refundId" VARCHAR(30),
    "openedByUserId" VARCHAR(30) NOT NULL,
    "openedByRole" VARCHAR(20) NOT NULL,
    "buyerUserId" VARCHAR(30) NOT NULL,
    "sellerProfileId" VARCHAR(30) NOT NULL,
    "shopId" VARCHAR(30) NOT NULL,
    "category" "DisputeCategory" NOT NULL,
    "status" "DisputeStatus" NOT NULL DEFAULT 'OPEN',
    "title" VARCHAR(200) NOT NULL,
    "description" TEXT NOT NULL,
    "assignedAdminUserId" VARCHAR(30),
    "escalatedAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "withdrawnAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Dispute_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DisputeEvidence" (
    "id" VARCHAR(30) NOT NULL,
    "disputeId" VARCHAR(30) NOT NULL,
    "submittedByUserId" VARCHAR(30) NOT NULL,
    "submitterRole" VARCHAR(20) NOT NULL,
    "evidenceType" "ReturnEvidenceType" NOT NULL,
    "visibility" "DisputeEvidenceVisibility" NOT NULL DEFAULT 'SHARED_PARTIES',
    "mediaAssetId" VARCHAR(30),
    "fileReference" VARCHAR(255) NOT NULL,
    "contentType" VARCHAR(100),
    "checksumSha256" VARCHAR(64),
    "description" VARCHAR(500),
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DisputeEvidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DisputeEvent" (
    "id" VARCHAR(30) NOT NULL,
    "disputeId" VARCHAR(30) NOT NULL,
    "actorId" VARCHAR(30),
    "actorRole" VARCHAR(20) NOT NULL,
    "action" VARCHAR(60) NOT NULL,
    "fromStatus" "DisputeStatus",
    "toStatus" "DisputeStatus" NOT NULL,
    "note" VARCHAR(1000),
    "correlationId" VARCHAR(64),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DisputeEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DisputeResolution" (
    "id" VARCHAR(30) NOT NULL,
    "disputeId" VARCHAR(30) NOT NULL,
    "outcome" "DisputeResolutionOutcome" NOT NULL,
    "rationale" TEXT NOT NULL,
    "resolvedByUserId" VARCHAR(30) NOT NULL,
    "financialConsequence" VARCHAR(500) NOT NULL,
    "returnConsequence" VARCHAR(500) NOT NULL,
    "inventoryConsequence" VARCHAR(500) NOT NULL,
    "appealEligible" BOOLEAN NOT NULL DEFAULT true,
    "appealDeadlineAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DisputeResolution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryAdjustment" (
    "id" VARCHAR(30) NOT NULL,
    "adjustmentNumber" VARCHAR(45) NOT NULL,
    "type" "InventoryAdjustmentType" NOT NULL DEFAULT 'RETURN_RESTOCK',
    "status" "InventoryAdjustmentStatus" NOT NULL DEFAULT 'AUTHORIZED_APPLIED',
    "productOfferId" VARCHAR(30) NOT NULL,
    "returnRequestId" VARCHAR(30) NOT NULL,
    "returnItemId" VARCHAR(30) NOT NULL,
    "quantityDelta" INTEGER NOT NULL,
    "stockBefore" INTEGER NOT NULL,
    "stockAfter" INTEGER NOT NULL,
    "inspectionOutcome" "ReturnInspectionOutcome" NOT NULL,
    "authorizedByUserId" VARCHAR(30) NOT NULL,
    "authorizationNote" VARCHAR(500) NOT NULL,
    "idempotencyKey" VARCHAR(120) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InventoryAdjustment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ReturnPolicy_scope_isActive_effectiveFrom_effectiveTo_idx" ON "ReturnPolicy"("scope", "isActive", "effectiveFrom", "effectiveTo");

-- CreateIndex
CREATE INDEX "ReturnPolicy_sellerProfileId_isActive_idx" ON "ReturnPolicy"("sellerProfileId", "isActive");

-- CreateIndex
CREATE INDEX "ReturnPolicy_categoryId_isActive_idx" ON "ReturnPolicy"("categoryId", "isActive");

-- CreateIndex
CREATE INDEX "ReturnPolicy_productOfferId_isActive_idx" ON "ReturnPolicy"("productOfferId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "ReturnRequest_returnNumber_key" ON "ReturnRequest"("returnNumber");

-- CreateIndex
CREATE INDEX "ReturnRequest_checkoutGroupId_idx" ON "ReturnRequest"("checkoutGroupId");

-- CreateIndex
CREATE INDEX "ReturnRequest_vendorOrderId_status_createdAt_idx" ON "ReturnRequest"("vendorOrderId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "ReturnRequest_buyerUserId_status_createdAt_idx" ON "ReturnRequest"("buyerUserId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "ReturnRequest_sellerProfileId_status_createdAt_idx" ON "ReturnRequest"("sellerProfileId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "ReturnRequest_shopId_status_createdAt_idx" ON "ReturnRequest"("shopId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "ReturnRequest_status_createdAt_idx" ON "ReturnRequest"("status", "createdAt");

-- CreateIndex
CREATE INDEX "ReturnItem_orderItemId_idx" ON "ReturnItem"("orderItemId");

-- CreateIndex
CREATE INDEX "ReturnItem_productOfferId_idx" ON "ReturnItem"("productOfferId");

-- CreateIndex
CREATE UNIQUE INDEX "ReturnItem_returnRequestId_orderItemId_key" ON "ReturnItem"("returnRequestId", "orderItemId");

-- CreateIndex
CREATE INDEX "ReturnEvent_returnRequestId_createdAt_idx" ON "ReturnEvent"("returnRequestId", "createdAt");

-- CreateIndex
CREATE INDEX "ReturnEvent_vendorOrderId_createdAt_idx" ON "ReturnEvent"("vendorOrderId", "createdAt");

-- CreateIndex
CREATE INDEX "ReturnEvent_actorId_createdAt_idx" ON "ReturnEvent"("actorId", "createdAt");

-- CreateIndex
CREATE INDEX "ReturnEvidence_returnRequestId_createdAt_idx" ON "ReturnEvidence"("returnRequestId", "createdAt");

-- CreateIndex
CREATE INDEX "ReturnEvidence_returnItemId_idx" ON "ReturnEvidence"("returnItemId");

-- CreateIndex
CREATE INDEX "ReturnEvidence_uploadedByUserId_idx" ON "ReturnEvidence"("uploadedByUserId");

-- CreateIndex
CREATE INDEX "ReturnEvidence_mediaAssetId_idx" ON "ReturnEvidence"("mediaAssetId");

-- CreateIndex
CREATE UNIQUE INDEX "Refund_refundNumber_key" ON "Refund"("refundNumber");

-- CreateIndex
CREATE INDEX "Refund_checkoutGroupId_idx" ON "Refund"("checkoutGroupId");

-- CreateIndex
CREATE INDEX "Refund_vendorOrderId_status_createdAt_idx" ON "Refund"("vendorOrderId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "Refund_buyerUserId_status_createdAt_idx" ON "Refund"("buyerUserId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "Refund_sellerProfileId_status_createdAt_idx" ON "Refund"("sellerProfileId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "Refund_returnRequestId_idx" ON "Refund"("returnRequestId");

-- CreateIndex
CREATE INDEX "Refund_paymentAllocationId_idx" ON "Refund"("paymentAllocationId");

-- CreateIndex
CREATE INDEX "Refund_status_createdAt_idx" ON "Refund"("status", "createdAt");

-- CreateIndex
CREATE INDEX "RefundItem_orderItemId_idx" ON "RefundItem"("orderItemId");

-- CreateIndex
CREATE INDEX "RefundItem_returnItemId_idx" ON "RefundItem"("returnItemId");

-- CreateIndex
CREATE UNIQUE INDEX "RefundItem_refundId_orderItemId_key" ON "RefundItem"("refundId", "orderItemId");

-- CreateIndex
CREATE UNIQUE INDEX "RefundAuthorization_refundId_key" ON "RefundAuthorization"("refundId");

-- CreateIndex
CREATE UNIQUE INDEX "RefundAuthorization_authorizationRef_key" ON "RefundAuthorization"("authorizationRef");

-- CreateIndex
CREATE UNIQUE INDEX "RefundAuthorization_idempotencyKey_key" ON "RefundAuthorization"("idempotencyKey");

-- CreateIndex
CREATE INDEX "RefundAuthorization_paymentAllocationId_idx" ON "RefundAuthorization"("paymentAllocationId");

-- CreateIndex
CREATE INDEX "RefundAuthorization_authorizingUserId_idx" ON "RefundAuthorization"("authorizingUserId");

-- CreateIndex
CREATE UNIQUE INDEX "RefundAttempt_attemptNumber_key" ON "RefundAttempt"("attemptNumber");

-- CreateIndex
CREATE UNIQUE INDEX "RefundAttempt_merchantReference_key" ON "RefundAttempt"("merchantReference");

-- CreateIndex
CREATE UNIQUE INDEX "RefundAttempt_providerRequestId_key" ON "RefundAttempt"("providerRequestId");

-- CreateIndex
CREATE INDEX "RefundAttempt_refundId_createdAt_idx" ON "RefundAttempt"("refundId", "createdAt");

-- CreateIndex
CREATE INDEX "RefundAttempt_authorizationId_idx" ON "RefundAttempt"("authorizationId");

-- CreateIndex
CREATE INDEX "RefundAttempt_status_createdAt_idx" ON "RefundAttempt"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "RefundAttempt_provider_providerTransactionRef_key" ON "RefundAttempt"("provider", "providerTransactionRef");

-- CreateIndex
CREATE INDEX "RefundEvent_refundId_createdAt_idx" ON "RefundEvent"("refundId", "createdAt");

-- CreateIndex
CREATE INDEX "RefundEvent_refundAttemptId_createdAt_idx" ON "RefundEvent"("refundAttemptId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "RefundEvent_provider_providerEventId_key" ON "RefundEvent"("provider", "providerEventId");

-- CreateIndex
CREATE INDEX "RefundReconciliationRecord_status_issueType_createdAt_idx" ON "RefundReconciliationRecord"("status", "issueType", "createdAt");

-- CreateIndex
CREATE INDEX "RefundReconciliationRecord_refundId_idx" ON "RefundReconciliationRecord"("refundId");

-- CreateIndex
CREATE UNIQUE INDEX "Dispute_disputeNumber_key" ON "Dispute"("disputeNumber");

-- CreateIndex
CREATE INDEX "Dispute_checkoutGroupId_idx" ON "Dispute"("checkoutGroupId");

-- CreateIndex
CREATE INDEX "Dispute_vendorOrderId_status_createdAt_idx" ON "Dispute"("vendorOrderId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "Dispute_buyerUserId_status_createdAt_idx" ON "Dispute"("buyerUserId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "Dispute_sellerProfileId_status_createdAt_idx" ON "Dispute"("sellerProfileId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "Dispute_returnRequestId_idx" ON "Dispute"("returnRequestId");

-- CreateIndex
CREATE INDEX "Dispute_refundId_idx" ON "Dispute"("refundId");

-- CreateIndex
CREATE INDEX "Dispute_status_createdAt_idx" ON "Dispute"("status", "createdAt");

-- CreateIndex
CREATE INDEX "DisputeEvidence_disputeId_createdAt_idx" ON "DisputeEvidence"("disputeId", "createdAt");

-- CreateIndex
CREATE INDEX "DisputeEvidence_submittedByUserId_idx" ON "DisputeEvidence"("submittedByUserId");

-- CreateIndex
CREATE INDEX "DisputeEvidence_mediaAssetId_idx" ON "DisputeEvidence"("mediaAssetId");

-- CreateIndex
CREATE INDEX "DisputeEvent_disputeId_createdAt_idx" ON "DisputeEvent"("disputeId", "createdAt");

-- CreateIndex
CREATE INDEX "DisputeEvent_actorId_createdAt_idx" ON "DisputeEvent"("actorId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "DisputeResolution_disputeId_key" ON "DisputeResolution"("disputeId");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryAdjustment_adjustmentNumber_key" ON "InventoryAdjustment"("adjustmentNumber");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryAdjustment_idempotencyKey_key" ON "InventoryAdjustment"("idempotencyKey");

-- CreateIndex
CREATE INDEX "InventoryAdjustment_productOfferId_createdAt_idx" ON "InventoryAdjustment"("productOfferId", "createdAt");

-- CreateIndex
CREATE INDEX "InventoryAdjustment_returnRequestId_idx" ON "InventoryAdjustment"("returnRequestId");

-- CreateIndex
CREATE INDEX "InventoryAdjustment_returnItemId_idx" ON "InventoryAdjustment"("returnItemId");

-- AddForeignKey
ALTER TABLE "ReturnPolicy" ADD CONSTRAINT "ReturnPolicy_sellerProfileId_fkey" FOREIGN KEY ("sellerProfileId") REFERENCES "SellerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReturnPolicy" ADD CONSTRAINT "ReturnPolicy_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReturnPolicy" ADD CONSTRAINT "ReturnPolicy_productOfferId_fkey" FOREIGN KEY ("productOfferId") REFERENCES "ProductOffer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReturnPolicy" ADD CONSTRAINT "ReturnPolicy_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReturnRequest" ADD CONSTRAINT "ReturnRequest_checkoutGroupId_fkey" FOREIGN KEY ("checkoutGroupId") REFERENCES "CheckoutGroup"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReturnRequest" ADD CONSTRAINT "ReturnRequest_vendorOrderId_fkey" FOREIGN KEY ("vendorOrderId") REFERENCES "VendorOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReturnRequest" ADD CONSTRAINT "ReturnRequest_buyerUserId_fkey" FOREIGN KEY ("buyerUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReturnRequest" ADD CONSTRAINT "ReturnRequest_sellerProfileId_fkey" FOREIGN KEY ("sellerProfileId") REFERENCES "SellerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReturnRequest" ADD CONSTRAINT "ReturnRequest_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReturnItem" ADD CONSTRAINT "ReturnItem_returnRequestId_fkey" FOREIGN KEY ("returnRequestId") REFERENCES "ReturnRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReturnItem" ADD CONSTRAINT "ReturnItem_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "OrderItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReturnItem" ADD CONSTRAINT "ReturnItem_productOfferId_fkey" FOREIGN KEY ("productOfferId") REFERENCES "ProductOffer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReturnItem" ADD CONSTRAINT "ReturnItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReturnItem" ADD CONSTRAINT "ReturnItem_inspectedByUserId_fkey" FOREIGN KEY ("inspectedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReturnEvent" ADD CONSTRAINT "ReturnEvent_returnRequestId_fkey" FOREIGN KEY ("returnRequestId") REFERENCES "ReturnRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReturnEvent" ADD CONSTRAINT "ReturnEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReturnEvidence" ADD CONSTRAINT "ReturnEvidence_returnRequestId_fkey" FOREIGN KEY ("returnRequestId") REFERENCES "ReturnRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReturnEvidence" ADD CONSTRAINT "ReturnEvidence_returnItemId_fkey" FOREIGN KEY ("returnItemId") REFERENCES "ReturnItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReturnEvidence" ADD CONSTRAINT "ReturnEvidence_uploadedByUserId_fkey" FOREIGN KEY ("uploadedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReturnEvidence" ADD CONSTRAINT "ReturnEvidence_mediaAssetId_fkey" FOREIGN KEY ("mediaAssetId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_checkoutGroupId_fkey" FOREIGN KEY ("checkoutGroupId") REFERENCES "CheckoutGroup"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_vendorOrderId_fkey" FOREIGN KEY ("vendorOrderId") REFERENCES "VendorOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_paymentIntentId_fkey" FOREIGN KEY ("paymentIntentId") REFERENCES "PaymentIntent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_paymentAllocationId_fkey" FOREIGN KEY ("paymentAllocationId") REFERENCES "PaymentAllocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_returnRequestId_fkey" FOREIGN KEY ("returnRequestId") REFERENCES "ReturnRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_buyerUserId_fkey" FOREIGN KEY ("buyerUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_sellerProfileId_fkey" FOREIGN KEY ("sellerProfileId") REFERENCES "SellerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_initiatingActorId_fkey" FOREIGN KEY ("initiatingActorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_approvedByUserId_fkey" FOREIGN KEY ("approvedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_rejectedByUserId_fkey" FOREIGN KEY ("rejectedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefundItem" ADD CONSTRAINT "RefundItem_refundId_fkey" FOREIGN KEY ("refundId") REFERENCES "Refund"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefundItem" ADD CONSTRAINT "RefundItem_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "OrderItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefundItem" ADD CONSTRAINT "RefundItem_returnItemId_fkey" FOREIGN KEY ("returnItemId") REFERENCES "ReturnItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefundAuthorization" ADD CONSTRAINT "RefundAuthorization_refundId_fkey" FOREIGN KEY ("refundId") REFERENCES "Refund"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefundAuthorization" ADD CONSTRAINT "RefundAuthorization_paymentAllocationId_fkey" FOREIGN KEY ("paymentAllocationId") REFERENCES "PaymentAllocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefundAuthorization" ADD CONSTRAINT "RefundAuthorization_authorizingUserId_fkey" FOREIGN KEY ("authorizingUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefundAttempt" ADD CONSTRAINT "RefundAttempt_refundId_fkey" FOREIGN KEY ("refundId") REFERENCES "Refund"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefundAttempt" ADD CONSTRAINT "RefundAttempt_authorizationId_fkey" FOREIGN KEY ("authorizationId") REFERENCES "RefundAuthorization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefundEvent" ADD CONSTRAINT "RefundEvent_refundId_fkey" FOREIGN KEY ("refundId") REFERENCES "Refund"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefundEvent" ADD CONSTRAINT "RefundEvent_refundAttemptId_fkey" FOREIGN KEY ("refundAttemptId") REFERENCES "RefundAttempt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefundEvent" ADD CONSTRAINT "RefundEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefundReconciliationRecord" ADD CONSTRAINT "RefundReconciliationRecord_refundId_fkey" FOREIGN KEY ("refundId") REFERENCES "Refund"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefundReconciliationRecord" ADD CONSTRAINT "RefundReconciliationRecord_refundAttemptId_fkey" FOREIGN KEY ("refundAttemptId") REFERENCES "RefundAttempt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefundReconciliationRecord" ADD CONSTRAINT "RefundReconciliationRecord_resolvedByUserId_fkey" FOREIGN KEY ("resolvedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Dispute" ADD CONSTRAINT "Dispute_checkoutGroupId_fkey" FOREIGN KEY ("checkoutGroupId") REFERENCES "CheckoutGroup"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Dispute" ADD CONSTRAINT "Dispute_vendorOrderId_fkey" FOREIGN KEY ("vendorOrderId") REFERENCES "VendorOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Dispute" ADD CONSTRAINT "Dispute_fulfillmentId_fkey" FOREIGN KEY ("fulfillmentId") REFERENCES "Fulfillment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Dispute" ADD CONSTRAINT "Dispute_returnRequestId_fkey" FOREIGN KEY ("returnRequestId") REFERENCES "ReturnRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Dispute" ADD CONSTRAINT "Dispute_refundId_fkey" FOREIGN KEY ("refundId") REFERENCES "Refund"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Dispute" ADD CONSTRAINT "Dispute_openedByUserId_fkey" FOREIGN KEY ("openedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Dispute" ADD CONSTRAINT "Dispute_buyerUserId_fkey" FOREIGN KEY ("buyerUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Dispute" ADD CONSTRAINT "Dispute_sellerProfileId_fkey" FOREIGN KEY ("sellerProfileId") REFERENCES "SellerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Dispute" ADD CONSTRAINT "Dispute_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Dispute" ADD CONSTRAINT "Dispute_assignedAdminUserId_fkey" FOREIGN KEY ("assignedAdminUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DisputeEvidence" ADD CONSTRAINT "DisputeEvidence_disputeId_fkey" FOREIGN KEY ("disputeId") REFERENCES "Dispute"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DisputeEvidence" ADD CONSTRAINT "DisputeEvidence_submittedByUserId_fkey" FOREIGN KEY ("submittedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DisputeEvidence" ADD CONSTRAINT "DisputeEvidence_mediaAssetId_fkey" FOREIGN KEY ("mediaAssetId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DisputeEvent" ADD CONSTRAINT "DisputeEvent_disputeId_fkey" FOREIGN KEY ("disputeId") REFERENCES "Dispute"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DisputeEvent" ADD CONSTRAINT "DisputeEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DisputeResolution" ADD CONSTRAINT "DisputeResolution_disputeId_fkey" FOREIGN KEY ("disputeId") REFERENCES "Dispute"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DisputeResolution" ADD CONSTRAINT "DisputeResolution_resolvedByUserId_fkey" FOREIGN KEY ("resolvedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryAdjustment" ADD CONSTRAINT "InventoryAdjustment_productOfferId_fkey" FOREIGN KEY ("productOfferId") REFERENCES "ProductOffer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryAdjustment" ADD CONSTRAINT "InventoryAdjustment_returnRequestId_fkey" FOREIGN KEY ("returnRequestId") REFERENCES "ReturnRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryAdjustment" ADD CONSTRAINT "InventoryAdjustment_returnItemId_fkey" FOREIGN KEY ("returnItemId") REFERENCES "ReturnItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryAdjustment" ADD CONSTRAINT "InventoryAdjustment_authorizedByUserId_fkey" FOREIGN KEY ("authorizedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

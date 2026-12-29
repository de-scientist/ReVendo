-- CreateEnum
CREATE TYPE "FinancialAccountType" AS ENUM ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE');

-- CreateEnum
CREATE TYPE "NormalBalance" AS ENUM ('DEBIT', 'CREDIT');

-- CreateEnum
CREATE TYPE "AccountManagementType" AS ENUM ('SYSTEM_MANAGED', 'MANUAL');

-- CreateEnum
CREATE TYPE "JournalEntryStatus" AS ENUM ('DRAFT', 'POSTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "JournalReconciliationStatus" AS ENUM ('NOT_APPLICABLE', 'UNRECONCILED', 'RECONCILED', 'DISCREPANCY');

-- CreateEnum
CREATE TYPE "FinancialSourceDomain" AS ENUM ('PAYMENT', 'COMMISSION', 'VENDOR_PAYABLE', 'REFUND', 'SETTLEMENT', 'REVERSAL', 'ADJUSTMENT', 'RECONCILIATION');

-- CreateEnum
CREATE TYPE "FinancialReconciliationType" AS ENUM ('PAYMENT_PROVIDER_TO_RECORD', 'PAYMENT_ALLOCATION_TO_LEDGER', 'REFUND_PROVIDER_TO_RECORD', 'REFUND_TO_LEDGER', 'VENDOR_PAYABLE_TO_SETTLEMENT', 'SETTLEMENT_TO_PAYOUT');

-- CreateEnum
CREATE TYPE "FinancialReconciliationStatus" AS ENUM ('MATCHED', 'PENDING', 'MISMATCH', 'UNKNOWN', 'RECONCILIATION_REQUIRED', 'RESOLVED', 'MANUAL_REVIEW_REQUIRED');

-- CreateEnum
CREATE TYPE "FinancialHoldReason" AS ENUM ('PENDING_BUYER_CONFIRMATION', 'ACTIVE_RETURN_REQUEST', 'OPEN_DISPUTE', 'REFUND_AUTHORIZATION', 'PAYMENT_RECONCILIATION_MISMATCH', 'FRAUD_SECURITY_REVIEW', 'VENDOR_SUSPENSION', 'ADMINISTRATIVE_REVIEW');

-- CreateEnum
CREATE TYPE "FinancialHoldScope" AS ENUM ('VENDOR_ORDER', 'SELLER_PROFILE', 'SETTLEMENT');

-- CreateEnum
CREATE TYPE "FinancialHoldStatus" AS ENUM ('ACTIVE', 'RELEASED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SettlementStatus" AS ENUM ('DRAFT', 'CALCULATED', 'PENDING_APPROVAL', 'APPROVED', 'READY_FOR_EXECUTION', 'REJECTED', 'CANCELLED', 'BLOCKED', 'RECONCILIATION_REQUIRED', 'PAID', 'FAILED');

-- CreateEnum
CREATE TYPE "PayoutProvider" AS ENUM ('SIMULATION', 'MPESA_B2C', 'BANK_TRANSFER');

-- CreateEnum
CREATE TYPE "PayoutInstructionStatus" AS ENUM ('CREATED', 'SUBMITTED', 'CONFIRMED', 'FAILED', 'REQUIRES_RECONCILIATION');

-- CreateTable
CREATE TABLE "FinancialAccount" (
    "id" VARCHAR(30) NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "accountType" "FinancialAccountType" NOT NULL,
    "normalBalance" "NormalBalance" NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'KES',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "managementType" "AccountManagementType" NOT NULL DEFAULT 'SYSTEM_MANAGED',
    "parentAccountId" VARCHAR(30),
    "description" VARCHAR(500),
    "createdByUserId" VARCHAR(30),
    "updatedByUserId" VARCHAR(30),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FinancialAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JournalEntry" (
    "id" VARCHAR(30) NOT NULL,
    "journalRef" VARCHAR(45) NOT NULL,
    "status" "JournalEntryStatus" NOT NULL DEFAULT 'DRAFT',
    "accountingDate" TIMESTAMP(3) NOT NULL,
    "sourceDomain" "FinancialSourceDomain" NOT NULL,
    "sourceRecordId" VARCHAR(45) NOT NULL,
    "sourceEventRef" VARCHAR(120) NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'KES',
    "description" VARCHAR(500) NOT NULL,
    "idempotencyKey" VARCHAR(160) NOT NULL,
    "correlationId" VARCHAR(80),
    "reversesJournalEntryId" VARCHAR(30),
    "createdByActorType" VARCHAR(30) NOT NULL,
    "createdByUserId" VARCHAR(30),
    "postedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "cancellationReason" VARCHAR(500),
    "reconciliationStatus" "JournalReconciliationStatus" NOT NULL DEFAULT 'NOT_APPLICABLE',
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JournalEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JournalLine" (
    "id" VARCHAR(30) NOT NULL,
    "journalEntryId" VARCHAR(30) NOT NULL,
    "lineNumber" INTEGER NOT NULL,
    "accountId" VARCHAR(30) NOT NULL,
    "debitMinor" BIGINT NOT NULL DEFAULT 0,
    "creditMinor" BIGINT NOT NULL DEFAULT 0,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'KES',
    "description" VARCHAR(300) NOT NULL,
    "sellerProfileId" VARCHAR(30),
    "checkoutGroupId" VARCHAR(30),
    "vendorOrderId" VARCHAR(30),
    "paymentAllocationId" VARCHAR(30),
    "refundId" VARCHAR(30),
    "settlementId" VARCHAR(30),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JournalLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinancialReconciliationRecord" (
    "id" VARCHAR(30) NOT NULL,
    "reconciliationRef" VARCHAR(45) NOT NULL,
    "reconciliationType" "FinancialReconciliationType" NOT NULL,
    "sourceDomain" "FinancialSourceDomain" NOT NULL,
    "sourceRecordId" VARCHAR(45) NOT NULL,
    "expectedAmountMinor" BIGINT,
    "observedAmountMinor" BIGINT,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'KES',
    "status" "FinancialReconciliationStatus" NOT NULL DEFAULT 'PENDING',
    "discrepancyCode" VARCHAR(60),
    "discrepancySummary" VARCHAR(500) NOT NULL,
    "evidenceRef" VARCHAR(120),
    "details" JSONB,
    "detectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedByUserId" VARCHAR(30),
    "resolutionNote" VARCHAR(1000),
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FinancialReconciliationRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinancialHold" (
    "id" VARCHAR(30) NOT NULL,
    "holdRef" VARCHAR(45) NOT NULL,
    "sellerProfileId" VARCHAR(30) NOT NULL,
    "vendorOrderId" VARCHAR(30),
    "settlementId" VARCHAR(30),
    "reason" "FinancialHoldReason" NOT NULL,
    "scope" "FinancialHoldScope" NOT NULL,
    "amountMinor" BIGINT,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'KES',
    "status" "FinancialHoldStatus" NOT NULL DEFAULT 'ACTIVE',
    "releaseCondition" VARCHAR(300) NOT NULL,
    "createdByActorType" VARCHAR(30) NOT NULL,
    "createdByUserId" VARCHAR(30),
    "releasedByUserId" VARCHAR(30),
    "releaseNote" VARCHAR(500),
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "releasedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FinancialHold_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VendorSettlement" (
    "id" VARCHAR(30) NOT NULL,
    "settlementRef" VARCHAR(45) NOT NULL,
    "sellerProfileId" VARCHAR(30) NOT NULL,
    "shopId" VARCHAR(30),
    "currency" VARCHAR(3) NOT NULL DEFAULT 'KES',
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "grossEligibleMinor" BIGINT NOT NULL,
    "commissionDeductedMinor" BIGINT NOT NULL,
    "refundDeductionsMinor" BIGINT NOT NULL DEFAULT 0,
    "adjustmentsMinor" BIGINT NOT NULL DEFAULT 0,
    "heldAmountMinor" BIGINT NOT NULL DEFAULT 0,
    "netPayableMinor" BIGINT NOT NULL,
    "status" "SettlementStatus" NOT NULL DEFAULT 'DRAFT',
    "calculationRef" VARCHAR(80) NOT NULL,
    "isSimulated" BOOLEAN NOT NULL DEFAULT true,
    "createdByUserId" VARCHAR(30) NOT NULL,
    "approvedByUserId" VARCHAR(30),
    "approvedAt" TIMESTAMP(3),
    "approvalNote" VARCHAR(500),
    "rejectedByUserId" VARCHAR(30),
    "rejectedAt" TIMESTAMP(3),
    "rejectionReason" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VendorSettlement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SettlementItem" (
    "id" VARCHAR(30) NOT NULL,
    "settlementId" VARCHAR(30) NOT NULL,
    "vendorOrderId" VARCHAR(30) NOT NULL,
    "paymentAllocationId" VARCHAR(30),
    "journalEntryId" VARCHAR(30),
    "grossAmountMinor" BIGINT NOT NULL,
    "commissionMinor" BIGINT NOT NULL,
    "refundDeductionMinor" BIGINT NOT NULL DEFAULT 0,
    "netEligibleMinor" BIGINT NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'KES',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SettlementItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayoutInstruction" (
    "id" VARCHAR(30) NOT NULL,
    "instructionRef" VARCHAR(45) NOT NULL,
    "settlementId" VARCHAR(30) NOT NULL,
    "provider" "PayoutProvider" NOT NULL,
    "isSimulated" BOOLEAN NOT NULL DEFAULT true,
    "amountMinor" BIGINT NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'KES',
    "status" "PayoutInstructionStatus" NOT NULL DEFAULT 'CREATED',
    "idempotencyKey" VARCHAR(160) NOT NULL,
    "providerRequestRef" VARCHAR(120),
    "providerTransactionRef" VARCHAR(120),
    "evidencePayload" JSONB,
    "createdByUserId" VARCHAR(30) NOT NULL,
    "submittedAt" TIMESTAMP(3),
    "confirmedAt" TIMESTAMP(3),
    "failedAt" TIMESTAMP(3),
    "failureReason" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayoutInstruction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinancialAuditLog" (
    "id" VARCHAR(30) NOT NULL,
    "actorId" VARCHAR(30),
    "actorRole" VARCHAR(30) NOT NULL,
    "action" VARCHAR(100) NOT NULL,
    "entityType" VARCHAR(60) NOT NULL,
    "entityId" VARCHAR(45) NOT NULL,
    "beforeState" JSONB,
    "afterState" JSONB,
    "reason" VARCHAR(500),
    "correlationId" VARCHAR(80),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FinancialAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FinancialAccount_code_key" ON "FinancialAccount"("code");

-- CreateIndex
CREATE INDEX "FinancialAccount_accountType_isActive_idx" ON "FinancialAccount"("accountType", "isActive");

-- CreateIndex
CREATE INDEX "FinancialAccount_parentAccountId_idx" ON "FinancialAccount"("parentAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "JournalEntry_journalRef_key" ON "JournalEntry"("journalRef");

-- CreateIndex
CREATE UNIQUE INDEX "JournalEntry_idempotencyKey_key" ON "JournalEntry"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "JournalEntry_reversesJournalEntryId_key" ON "JournalEntry"("reversesJournalEntryId");

-- CreateIndex
CREATE INDEX "JournalEntry_status_accountingDate_idx" ON "JournalEntry"("status", "accountingDate");

-- CreateIndex
CREATE INDEX "JournalEntry_sourceDomain_sourceRecordId_idx" ON "JournalEntry"("sourceDomain", "sourceRecordId");

-- CreateIndex
CREATE INDEX "JournalEntry_correlationId_idx" ON "JournalEntry"("correlationId");

-- CreateIndex
CREATE INDEX "JournalEntry_postedAt_idx" ON "JournalEntry"("postedAt");

-- CreateIndex
CREATE INDEX "JournalLine_accountId_createdAt_idx" ON "JournalLine"("accountId", "createdAt");

-- CreateIndex
CREATE INDEX "JournalLine_sellerProfileId_accountId_createdAt_idx" ON "JournalLine"("sellerProfileId", "accountId", "createdAt");

-- CreateIndex
CREATE INDEX "JournalLine_vendorOrderId_idx" ON "JournalLine"("vendorOrderId");

-- CreateIndex
CREATE INDEX "JournalLine_checkoutGroupId_idx" ON "JournalLine"("checkoutGroupId");

-- CreateIndex
CREATE INDEX "JournalLine_paymentAllocationId_idx" ON "JournalLine"("paymentAllocationId");

-- CreateIndex
CREATE INDEX "JournalLine_refundId_idx" ON "JournalLine"("refundId");

-- CreateIndex
CREATE INDEX "JournalLine_settlementId_idx" ON "JournalLine"("settlementId");

-- CreateIndex
CREATE UNIQUE INDEX "JournalLine_journalEntryId_lineNumber_key" ON "JournalLine"("journalEntryId", "lineNumber");

-- CreateIndex
CREATE UNIQUE INDEX "FinancialReconciliationRecord_reconciliationRef_key" ON "FinancialReconciliationRecord"("reconciliationRef");

-- CreateIndex
CREATE INDEX "FinancialReconciliationRecord_status_reconciliationType_det_idx" ON "FinancialReconciliationRecord"("status", "reconciliationType", "detectedAt");

-- CreateIndex
CREATE INDEX "FinancialReconciliationRecord_sourceDomain_sourceRecordId_idx" ON "FinancialReconciliationRecord"("sourceDomain", "sourceRecordId");

-- CreateIndex
CREATE UNIQUE INDEX "FinancialHold_holdRef_key" ON "FinancialHold"("holdRef");

-- CreateIndex
CREATE INDEX "FinancialHold_sellerProfileId_status_createdAt_idx" ON "FinancialHold"("sellerProfileId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "FinancialHold_vendorOrderId_status_idx" ON "FinancialHold"("vendorOrderId", "status");

-- CreateIndex
CREATE INDEX "FinancialHold_settlementId_status_idx" ON "FinancialHold"("settlementId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "VendorSettlement_settlementRef_key" ON "VendorSettlement"("settlementRef");

-- CreateIndex
CREATE UNIQUE INDEX "VendorSettlement_calculationRef_key" ON "VendorSettlement"("calculationRef");

-- CreateIndex
CREATE INDEX "VendorSettlement_sellerProfileId_status_createdAt_idx" ON "VendorSettlement"("sellerProfileId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "VendorSettlement_status_createdAt_idx" ON "VendorSettlement"("status", "createdAt");

-- CreateIndex
CREATE INDEX "SettlementItem_vendorOrderId_idx" ON "SettlementItem"("vendorOrderId");

-- CreateIndex
CREATE INDEX "SettlementItem_paymentAllocationId_idx" ON "SettlementItem"("paymentAllocationId");

-- CreateIndex
CREATE UNIQUE INDEX "SettlementItem_settlementId_vendorOrderId_key" ON "SettlementItem"("settlementId", "vendorOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "PayoutInstruction_instructionRef_key" ON "PayoutInstruction"("instructionRef");

-- CreateIndex
CREATE UNIQUE INDEX "PayoutInstruction_idempotencyKey_key" ON "PayoutInstruction"("idempotencyKey");

-- CreateIndex
CREATE INDEX "PayoutInstruction_settlementId_createdAt_idx" ON "PayoutInstruction"("settlementId", "createdAt");

-- CreateIndex
CREATE INDEX "PayoutInstruction_status_createdAt_idx" ON "PayoutInstruction"("status", "createdAt");

-- CreateIndex
CREATE INDEX "FinancialAuditLog_entityType_entityId_createdAt_idx" ON "FinancialAuditLog"("entityType", "entityId", "createdAt");

-- CreateIndex
CREATE INDEX "FinancialAuditLog_actorId_createdAt_idx" ON "FinancialAuditLog"("actorId", "createdAt");

-- CreateIndex
CREATE INDEX "FinancialAuditLog_action_createdAt_idx" ON "FinancialAuditLog"("action", "createdAt");

-- AddForeignKey
ALTER TABLE "FinancialAccount" ADD CONSTRAINT "FinancialAccount_parentAccountId_fkey" FOREIGN KEY ("parentAccountId") REFERENCES "FinancialAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinancialAccount" ADD CONSTRAINT "FinancialAccount_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinancialAccount" ADD CONSTRAINT "FinancialAccount_updatedByUserId_fkey" FOREIGN KEY ("updatedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalEntry" ADD CONSTRAINT "JournalEntry_reversesJournalEntryId_fkey" FOREIGN KEY ("reversesJournalEntryId") REFERENCES "JournalEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalEntry" ADD CONSTRAINT "JournalEntry_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalLine" ADD CONSTRAINT "JournalLine_journalEntryId_fkey" FOREIGN KEY ("journalEntryId") REFERENCES "JournalEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalLine" ADD CONSTRAINT "JournalLine_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "FinancialAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalLine" ADD CONSTRAINT "JournalLine_sellerProfileId_fkey" FOREIGN KEY ("sellerProfileId") REFERENCES "SellerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalLine" ADD CONSTRAINT "JournalLine_checkoutGroupId_fkey" FOREIGN KEY ("checkoutGroupId") REFERENCES "CheckoutGroup"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalLine" ADD CONSTRAINT "JournalLine_vendorOrderId_fkey" FOREIGN KEY ("vendorOrderId") REFERENCES "VendorOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalLine" ADD CONSTRAINT "JournalLine_paymentAllocationId_fkey" FOREIGN KEY ("paymentAllocationId") REFERENCES "PaymentAllocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalLine" ADD CONSTRAINT "JournalLine_refundId_fkey" FOREIGN KEY ("refundId") REFERENCES "Refund"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalLine" ADD CONSTRAINT "JournalLine_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "VendorSettlement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinancialReconciliationRecord" ADD CONSTRAINT "FinancialReconciliationRecord_resolvedByUserId_fkey" FOREIGN KEY ("resolvedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinancialHold" ADD CONSTRAINT "FinancialHold_sellerProfileId_fkey" FOREIGN KEY ("sellerProfileId") REFERENCES "SellerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinancialHold" ADD CONSTRAINT "FinancialHold_vendorOrderId_fkey" FOREIGN KEY ("vendorOrderId") REFERENCES "VendorOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinancialHold" ADD CONSTRAINT "FinancialHold_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "VendorSettlement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinancialHold" ADD CONSTRAINT "FinancialHold_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinancialHold" ADD CONSTRAINT "FinancialHold_releasedByUserId_fkey" FOREIGN KEY ("releasedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorSettlement" ADD CONSTRAINT "VendorSettlement_sellerProfileId_fkey" FOREIGN KEY ("sellerProfileId") REFERENCES "SellerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorSettlement" ADD CONSTRAINT "VendorSettlement_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorSettlement" ADD CONSTRAINT "VendorSettlement_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorSettlement" ADD CONSTRAINT "VendorSettlement_approvedByUserId_fkey" FOREIGN KEY ("approvedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorSettlement" ADD CONSTRAINT "VendorSettlement_rejectedByUserId_fkey" FOREIGN KEY ("rejectedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SettlementItem" ADD CONSTRAINT "SettlementItem_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "VendorSettlement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SettlementItem" ADD CONSTRAINT "SettlementItem_vendorOrderId_fkey" FOREIGN KEY ("vendorOrderId") REFERENCES "VendorOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SettlementItem" ADD CONSTRAINT "SettlementItem_paymentAllocationId_fkey" FOREIGN KEY ("paymentAllocationId") REFERENCES "PaymentAllocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SettlementItem" ADD CONSTRAINT "SettlementItem_journalEntryId_fkey" FOREIGN KEY ("journalEntryId") REFERENCES "JournalEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayoutInstruction" ADD CONSTRAINT "PayoutInstruction_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "VendorSettlement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayoutInstruction" ADD CONSTRAINT "PayoutInstruction_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinancialAuditLog" ADD CONSTRAINT "FinancialAuditLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- =========================================================================
-- Phase 6.8 PostgreSQL Integrity Constraints & Immutability Triggers
-- =========================================================================

ALTER TABLE "JournalLine"
  ADD CONSTRAINT "JournalLine_single_positive_side_check"
  CHECK (
    "debitMinor" >= 0
    AND "creditMinor" >= 0
    AND (
      ("debitMinor" > 0 AND "creditMinor" = 0)
      OR ("creditMinor" > 0 AND "debitMinor" = 0)
    )
  );

ALTER TABLE "VendorSettlement"
  ADD CONSTRAINT "VendorSettlement_non_negative_amounts_check"
  CHECK (
    "grossEligibleMinor" >= 0
    AND "commissionDeductedMinor" >= 0
    AND "refundDeductionsMinor" >= 0
    AND "heldAmountMinor" >= 0
    AND "netPayableMinor" >= 0
  );

ALTER TABLE "PayoutInstruction"
  ADD CONSTRAINT "PayoutInstruction_positive_amount_check"
  CHECK ("amountMinor" > 0);

ALTER TABLE "FinancialHold"
  ADD CONSTRAINT "FinancialHold_positive_optional_amount_check"
  CHECK ("amountMinor" IS NULL OR "amountMinor" > 0);

CREATE OR REPLACE FUNCTION enforce_journal_entry_integrity()
RETURNS TRIGGER AS $$
DECLARE
  line_count INTEGER;
  total_debit NUMERIC;
  total_credit NUMERIC;
  currency_mismatch_count INTEGER;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."status" = 'POSTED' THEN
      RAISE EXCEPTION 'Posted JournalEntry % is immutable and cannot be deleted', OLD."id";
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD."status" = 'POSTED' THEN
      RAISE EXCEPTION 'Posted JournalEntry % is immutable and cannot be modified', OLD."id";
    END IF;

    IF NEW."status" = 'POSTED' AND OLD."status" <> 'POSTED' THEN
      IF OLD."status" <> 'DRAFT' THEN
        RAISE EXCEPTION 'JournalEntry % can only transition to POSTED from DRAFT', OLD."id";
      END IF;

      SELECT
        COUNT(*),
        COALESCE(SUM("debitMinor"), 0),
        COALESCE(SUM("creditMinor"), 0),
        COUNT(*) FILTER (WHERE "currency" <> NEW."currency")
      INTO line_count, total_debit, total_credit, currency_mismatch_count
      FROM "JournalLine"
      WHERE "journalEntryId" = NEW."id";

      IF line_count < 2 THEN
        RAISE EXCEPTION 'JournalEntry % must have at least 2 lines before posting', NEW."id";
      END IF;
      IF currency_mismatch_count > 0 THEN
        RAISE EXCEPTION 'JournalEntry % has lines with mismatched currency', NEW."id";
      END IF;
      IF total_debit <= 0 OR total_debit <> total_credit THEN
        RAISE EXCEPTION 'JournalEntry % is unbalanced (debit=%, credit=%)', NEW."id", total_debit, total_credit;
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_journal_entry_integrity
  BEFORE UPDATE OR DELETE ON "JournalEntry"
  FOR EACH ROW
  EXECUTE FUNCTION enforce_journal_entry_integrity();

CREATE OR REPLACE FUNCTION enforce_journal_line_immutability()
RETURNS TRIGGER AS $$
DECLARE
  entry_status "JournalEntryStatus";
  target_entry_id VARCHAR(30);
BEGIN
  IF TG_OP = 'DELETE' THEN
    target_entry_id := OLD."journalEntryId";
  ELSE
    target_entry_id := NEW."journalEntryId";
  END IF;

  SELECT "status" INTO entry_status
  FROM "JournalEntry"
  WHERE "id" = target_entry_id;

  IF entry_status = 'POSTED' THEN
    RAISE EXCEPTION 'JournalLine mutation is forbidden for POSTED JournalEntry %', target_entry_id;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_journal_line_immutability
  BEFORE INSERT OR UPDATE OR DELETE ON "JournalLine"
  FOR EACH ROW
  EXECUTE FUNCTION enforce_journal_line_immutability();


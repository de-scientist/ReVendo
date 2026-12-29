import { z } from 'zod';
import {
  CurrencySchema,
  MinorUnitsSchema,
  PaginationInputSchema,
  PositiveMinorUnitsSchema,
  paginatedResponse,
} from './primitives';

// ---------------------------------------------------------------- enums
export const FinancialAccountTypeSchema = z.enum([
  'ASSET',
  'LIABILITY',
  'EQUITY',
  'REVENUE',
  'EXPENSE',
]);
export type FinancialAccountType = z.infer<typeof FinancialAccountTypeSchema>;

export const NormalBalanceSchema = z.enum(['DEBIT', 'CREDIT']);
export type NormalBalance = z.infer<typeof NormalBalanceSchema>;

export const AccountManagementTypeSchema = z.enum(['SYSTEM_MANAGED', 'MANUAL']);
export type AccountManagementType = z.infer<typeof AccountManagementTypeSchema>;

export const JournalEntryStatusSchema = z.enum(['DRAFT', 'POSTED', 'CANCELLED']);
export type JournalEntryStatus = z.infer<typeof JournalEntryStatusSchema>;

export const JournalReconciliationStatusSchema = z.enum([
  'NOT_APPLICABLE',
  'UNRECONCILED',
  'RECONCILED',
  'DISCREPANCY',
]);
export type JournalReconciliationStatus = z.infer<typeof JournalReconciliationStatusSchema>;

export const FinancialSourceDomainSchema = z.enum([
  'PAYMENT',
  'COMMISSION',
  'VENDOR_PAYABLE',
  'REFUND',
  'SETTLEMENT',
  'REVERSAL',
  'ADJUSTMENT',
  'RECONCILIATION',
]);
export type FinancialSourceDomain = z.infer<typeof FinancialSourceDomainSchema>;

export const FinancialReconciliationTypeSchema = z.enum([
  'PAYMENT_PROVIDER_TO_RECORD',
  'PAYMENT_ALLOCATION_TO_LEDGER',
  'REFUND_PROVIDER_TO_RECORD',
  'REFUND_TO_LEDGER',
  'VENDOR_PAYABLE_TO_SETTLEMENT',
  'SETTLEMENT_TO_PAYOUT',
]);
export type FinancialReconciliationType = z.infer<typeof FinancialReconciliationTypeSchema>;

export const FinancialReconciliationStatusSchema = z.enum([
  'MATCHED',
  'PENDING',
  'MISMATCH',
  'UNKNOWN',
  'RECONCILIATION_REQUIRED',
  'RESOLVED',
  'MANUAL_REVIEW_REQUIRED',
]);
export type FinancialReconciliationStatus = z.infer<typeof FinancialReconciliationStatusSchema>;

export const FinancialHoldReasonSchema = z.enum([
  'PENDING_BUYER_CONFIRMATION',
  'ACTIVE_RETURN_REQUEST',
  'OPEN_DISPUTE',
  'REFUND_AUTHORIZATION',
  'PAYMENT_RECONCILIATION_MISMATCH',
  'FRAUD_SECURITY_REVIEW',
  'VENDOR_SUSPENSION',
  'ADMINISTRATIVE_REVIEW',
]);
export type FinancialHoldReason = z.infer<typeof FinancialHoldReasonSchema>;

export const FinancialHoldScopeSchema = z.enum([
  'VENDOR_ORDER',
  'SELLER_PROFILE',
  'SETTLEMENT',
]);
export type FinancialHoldScope = z.infer<typeof FinancialHoldScopeSchema>;

export const FinancialHoldStatusSchema = z.enum(['ACTIVE', 'RELEASED', 'CANCELLED']);
export type FinancialHoldStatus = z.infer<typeof FinancialHoldStatusSchema>;

export const SettlementStatusSchema = z.enum([
  'DRAFT',
  'CALCULATED',
  'PENDING_APPROVAL',
  'APPROVED',
  'READY_FOR_EXECUTION',
  'REJECTED',
  'CANCELLED',
  'BLOCKED',
  'RECONCILIATION_REQUIRED',
  'PAID',
  'FAILED',
]);
export type SettlementStatus = z.infer<typeof SettlementStatusSchema>;

export const PayoutProviderSchema = z.enum(['SIMULATION', 'MPESA_B2C', 'BANK_TRANSFER']);
export type PayoutProvider = z.infer<typeof PayoutProviderSchema>;

export const PayoutInstructionStatusSchema = z.enum([
  'CREATED',
  'SUBMITTED',
  'CONFIRMED',
  'FAILED',
  'REQUIRES_RECONCILIATION',
]);
export type PayoutInstructionStatus = z.infer<typeof PayoutInstructionStatusSchema>;

// ---------------------------------------------------------------- Chart of Accounts
export const FinancialAccountSummarySchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  accountType: FinancialAccountTypeSchema,
  normalBalance: NormalBalanceSchema,
  currency: CurrencySchema,
  isActive: z.boolean(),
  managementType: AccountManagementTypeSchema,
  parentAccountId: z.string().nullable(),
  description: z.string().nullable(),
  debitBalanceMinor: MinorUnitsSchema,
  creditBalanceMinor: MinorUnitsSchema,
  netBalanceMinor: z.string(),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
});
export type FinancialAccountSummary = z.infer<typeof FinancialAccountSummarySchema>;

// ---------------------------------------------------------------- Journal Entries & Lines
export const JournalLineDtoSchema = z.object({
  id: z.string(),
  journalEntryId: z.string(),
  lineNumber: z.number().int().min(1),
  accountId: z.string(),
  accountCode: z.string(),
  accountName: z.string(),
  accountType: FinancialAccountTypeSchema,
  debitMinor: MinorUnitsSchema,
  creditMinor: MinorUnitsSchema,
  currency: CurrencySchema,
  description: z.string(),
  sellerProfileId: z.string().nullable(),
  checkoutGroupId: z.string().nullable(),
  vendorOrderId: z.string().nullable(),
  paymentAllocationId: z.string().nullable(),
  refundId: z.string().nullable(),
  settlementId: z.string().nullable(),
  createdAt: z.string().datetime({ offset: true }),
});
export type JournalLineDto = z.infer<typeof JournalLineDtoSchema>;

export const JournalEntrySummarySchema = z.object({
  id: z.string(),
  journalRef: z.string(),
  status: JournalEntryStatusSchema,
  accountingDate: z.string().datetime({ offset: true }),
  sourceDomain: FinancialSourceDomainSchema,
  sourceRecordId: z.string(),
  sourceEventRef: z.string(),
  currency: CurrencySchema,
  description: z.string(),
  idempotencyKey: z.string(),
  correlationId: z.string().nullable(),
  reversesJournalEntryId: z.string().nullable(),
  createdByActorType: z.string(),
  createdByUserId: z.string().nullable(),
  postedAt: z.string().datetime({ offset: true }).nullable(),
  reconciliationStatus: JournalReconciliationStatusSchema,
  totalDebitMinor: MinorUnitsSchema,
  totalCreditMinor: MinorUnitsSchema,
  lineCount: z.number().int().min(0),
  createdAt: z.string().datetime({ offset: true }),
});
export type JournalEntrySummary = z.infer<typeof JournalEntrySummarySchema>;

export const JournalEntryDetailSchema = JournalEntrySummarySchema.extend({
  cancelledAt: z.string().datetime({ offset: true }).nullable(),
  cancellationReason: z.string().nullable(),
  metadata: z.record(z.string(), z.unknown()).nullable(),
  lines: z.array(JournalLineDtoSchema),
});
export type JournalEntryDetail = z.infer<typeof JournalEntryDetailSchema>;

export const ListJournalsQuerySchema = PaginationInputSchema.extend({
  status: JournalEntryStatusSchema.optional(),
  sourceDomain: FinancialSourceDomainSchema.optional(),
  sourceRecordId: z.string().trim().min(1).optional(),
  accountId: z.string().trim().min(1).optional(),
  sellerProfileId: z.string().trim().min(1).optional(),
});
export type ListJournalsQuery = z.infer<typeof ListJournalsQuerySchema>;

export const ListJournalsResponseSchema = paginatedResponse(JournalEntrySummarySchema);
export type ListJournalsResponse = z.infer<typeof ListJournalsResponseSchema>;

// ---------------------------------------------------------------- Reconciliation
export const FinancialReconciliationRecordDtoSchema = z.object({
  id: z.string(),
  reconciliationRef: z.string(),
  reconciliationType: FinancialReconciliationTypeSchema,
  sourceDomain: FinancialSourceDomainSchema,
  sourceRecordId: z.string(),
  expectedAmountMinor: MinorUnitsSchema.nullable(),
  observedAmountMinor: MinorUnitsSchema.nullable(),
  currency: CurrencySchema,
  status: FinancialReconciliationStatusSchema,
  discrepancyCode: z.string().nullable(),
  discrepancySummary: z.string(),
  evidenceRef: z.string().nullable(),
  detectedAt: z.string().datetime({ offset: true }),
  resolvedByUserId: z.string().nullable(),
  resolutionNote: z.string().nullable(),
  resolvedAt: z.string().datetime({ offset: true }).nullable(),
  createdAt: z.string().datetime({ offset: true }),
});
export type FinancialReconciliationRecordDto = z.infer<typeof FinancialReconciliationRecordDtoSchema>;

export const ResolveFinancialReconciliationSchema = z.object({
  status: z.enum(['RESOLVED', 'MANUAL_REVIEW_REQUIRED']),
  resolutionNote: z.string().trim().min(5).max(1000),
});
export type ResolveFinancialReconciliation = z.infer<typeof ResolveFinancialReconciliationSchema>;

// ---------------------------------------------------------------- Vendor Payable Projection
export const VendorBalanceSummarySchema = z.object({
  sellerProfileId: z.string(),
  shopId: z.string().nullable(),
  shopName: z.string().nullable(),
  currency: CurrencySchema,
  totalEarnedPayableMinor: MinorUnitsSchema,
  pendingPayableMinor: MinorUnitsSchema,
  heldPayableMinor: MinorUnitsSchema,
  eligibleForSettlementMinor: MinorUnitsSchema,
  settledPaidMinor: MinorUnitsSchema,
  reservedInActiveSettlementsMinor: MinorUnitsSchema,
  refundDeductionsMinor: MinorUnitsSchema,
  commissionDeductedMinor: MinorUnitsSchema,
  adjustmentsMinor: z.string(),
  outstandingDiscrepancyCount: z.number().int().min(0),
  activeHoldCount: z.number().int().min(0),
  asOf: z.string().datetime({ offset: true }),
});
export type VendorBalanceSummary = z.infer<typeof VendorBalanceSummarySchema>;

// ---------------------------------------------------------------- Financial Holds
export const FinancialHoldDtoSchema = z.object({
  id: z.string(),
  holdRef: z.string(),
  sellerProfileId: z.string(),
  vendorOrderId: z.string().nullable(),
  settlementId: z.string().nullable(),
  reason: FinancialHoldReasonSchema,
  scope: FinancialHoldScopeSchema,
  amountMinor: MinorUnitsSchema.nullable(),
  currency: CurrencySchema,
  status: FinancialHoldStatusSchema,
  releaseCondition: z.string(),
  createdByActorType: z.string(),
  createdByUserId: z.string().nullable(),
  releasedByUserId: z.string().nullable(),
  releaseNote: z.string().nullable(),
  startedAt: z.string().datetime({ offset: true }),
  releasedAt: z.string().datetime({ offset: true }).nullable(),
});
export type FinancialHoldDto = z.infer<typeof FinancialHoldDtoSchema>;

export const CreateFinancialHoldSchema = z.object({
  sellerProfileId: z.string().trim().min(1),
  vendorOrderId: z.string().trim().min(1).optional(),
  settlementId: z.string().trim().min(1).optional(),
  reason: FinancialHoldReasonSchema,
  scope: FinancialHoldScopeSchema,
  amountMinor: PositiveMinorUnitsSchema.optional(),
  releaseCondition: z.string().trim().min(5).max(300),
});
export type CreateFinancialHold = z.infer<typeof CreateFinancialHoldSchema>;

export const ReleaseFinancialHoldSchema = z.object({
  releaseNote: z.string().trim().min(5).max(500),
});
export type ReleaseFinancialHold = z.infer<typeof ReleaseFinancialHoldSchema>;

// ---------------------------------------------------------------- Settlements & Payout Boundary
export const SettlementItemDtoSchema = z.object({
  id: z.string(),
  vendorOrderId: z.string(),
  vendorOrderNumber: z.string().optional(),
  paymentAllocationId: z.string().nullable(),
  journalEntryId: z.string().nullable(),
  grossAmountMinor: MinorUnitsSchema,
  commissionMinor: MinorUnitsSchema,
  refundDeductionMinor: MinorUnitsSchema,
  netEligibleMinor: MinorUnitsSchema,
  currency: CurrencySchema,
  createdAt: z.string().datetime({ offset: true }),
});
export type SettlementItemDto = z.infer<typeof SettlementItemDtoSchema>;

export const PayoutInstructionDtoSchema = z.object({
  id: z.string(),
  instructionRef: z.string(),
  settlementId: z.string(),
  provider: PayoutProviderSchema,
  isSimulated: z.boolean(),
  amountMinor: MinorUnitsSchema,
  currency: CurrencySchema,
  status: PayoutInstructionStatusSchema,
  providerRequestRef: z.string().nullable(),
  providerTransactionRef: z.string().nullable(),
  submittedAt: z.string().datetime({ offset: true }).nullable(),
  confirmedAt: z.string().datetime({ offset: true }).nullable(),
  failedAt: z.string().datetime({ offset: true }).nullable(),
  failureReason: z.string().nullable(),
  createdAt: z.string().datetime({ offset: true }),
});
export type PayoutInstructionDto = z.infer<typeof PayoutInstructionDtoSchema>;

export const VendorSettlementSummarySchema = z.object({
  id: z.string(),
  settlementRef: z.string(),
  sellerProfileId: z.string(),
  shopId: z.string().nullable(),
  currency: CurrencySchema,
  periodStart: z.string().datetime({ offset: true }),
  periodEnd: z.string().datetime({ offset: true }),
  grossEligibleMinor: MinorUnitsSchema,
  commissionDeductedMinor: MinorUnitsSchema,
  refundDeductionsMinor: MinorUnitsSchema,
  adjustmentsMinor: z.string(),
  heldAmountMinor: MinorUnitsSchema,
  netPayableMinor: MinorUnitsSchema,
  status: SettlementStatusSchema,
  calculationRef: z.string(),
  isSimulated: z.boolean(),
  livePayoutsEnabled: z.boolean(),
  createdByUserId: z.string(),
  approvedByUserId: z.string().nullable(),
  approvedAt: z.string().datetime({ offset: true }).nullable(),
  approvalNote: z.string().nullable(),
  rejectedByUserId: z.string().nullable(),
  rejectedAt: z.string().datetime({ offset: true }).nullable(),
  rejectionReason: z.string().nullable(),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
});
export type VendorSettlementSummary = z.infer<typeof VendorSettlementSummarySchema>;

export const VendorSettlementDetailSchema = VendorSettlementSummarySchema.extend({
  items: z.array(SettlementItemDtoSchema),
  payoutInstructions: z.array(PayoutInstructionDtoSchema),
});
export type VendorSettlementDetail = z.infer<typeof VendorSettlementDetailSchema>;

export const CalculateSettlementSchema = z.object({
  sellerProfileId: z.string().trim().min(1),
  periodStart: z.string().datetime({ offset: true }).optional(),
  periodEnd: z.string().datetime({ offset: true }).optional(),
  holdHoursOverride: z.number().int().min(0).max(720).optional(),
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
});
export type CalculateSettlement = z.infer<typeof CalculateSettlementSchema>;

export const ApproveSettlementSchema = z.object({
  approvalNote: z.string().trim().min(5).max(500),
});
export type ApproveSettlement = z.infer<typeof ApproveSettlementSchema>;

export const RejectSettlementSchema = z.object({
  rejectionReason: z.string().trim().min(5).max(500),
});
export type RejectSettlement = z.infer<typeof RejectSettlementSchema>;

export const HoldSettlementSchema = z.object({
  reason: FinancialHoldReasonSchema,
  releaseCondition: z.string().trim().min(5).max(300),
  amountMinor: PositiveMinorUnitsSchema.optional(),
});
export type HoldSettlement = z.infer<typeof HoldSettlementSchema>;

export const SimulatePayoutSchema = z.object({
  provider: PayoutProviderSchema.default('SIMULATION'),
  outcome: z.enum(['SUCCEED', 'FAIL']).default('SUCCEED'),
  idempotencyKey: z.string().trim().min(8).max(120),
  note: z.string().trim().max(300).optional(),
});
export type SimulatePayout = z.infer<typeof SimulatePayoutSchema>;

export const FinancialAuditLogDtoSchema = z.object({
  id: z.string(),
  actorId: z.string().nullable(),
  actorRole: z.string(),
  action: z.string(),
  entityType: z.string(),
  entityId: z.string(),
  reason: z.string().nullable(),
  correlationId: z.string().nullable(),
  createdAt: z.string().datetime({ offset: true }),
});
export type FinancialAuditLogDto = z.infer<typeof FinancialAuditLogDtoSchema>;

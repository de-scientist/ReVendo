import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  FinancialHoldReason,
  FinancialHoldScope,
  FinancialHoldStatus,
  FinancialSourceDomain,
  PayoutInstructionStatus,
  PayoutProvider,
  Prisma,
  SettlementStatus,
} from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { ChartOfAccountsService } from './chart-of-accounts.service';
import {
  generateFinanceRef,
  isLivePayoutsEnabled,
  SYSTEM_ACCOUNT_CODES,
} from './finance.constants';
import { FinancialAuditService } from './financial-audit.service';
import { JournalEntryService } from './journal-entry.service';
import { SettlementEligibilityService } from './settlement-eligibility.service';

@Injectable()
export class SettlementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly eligibilityService: SettlementEligibilityService,
    private readonly coa: ChartOfAccountsService,
    private readonly journalEntryService: JournalEntryService,
    private readonly financialAudit: FinancialAuditService,
  ) {}

  async createHold(
    adminUserId: string,
    input: {
      sellerProfileId: string;
      vendorOrderId?: string;
      settlementId?: string;
      reason: FinancialHoldReason;
      scope: FinancialHoldScope;
      amountMinor?: string;
      releaseCondition: string;
    },
  ) {
    return this.prisma.$transaction(async (tx) => {
      const seller = await tx.sellerProfile.findUnique({
        where: { id: input.sellerProfileId },
      });
      if (!seller) {
        throw new NotFoundException(`SellerProfile ${input.sellerProfileId} not found`);
      }

      const amountMinor = input.amountMinor ? BigInt(input.amountMinor) : null;
      if (amountMinor !== null && amountMinor <= 0n) {
        throw new BadRequestException('Hold amountMinor must be greater than zero');
      }

      const hold = await tx.financialHold.create({
        data: {
          holdRef: generateFinanceRef('HLD'),
          sellerProfileId: input.sellerProfileId,
          vendorOrderId: input.vendorOrderId ?? null,
          settlementId: input.settlementId ?? null,
          reason: input.reason,
          scope: input.scope,
          amountMinor,
          currency: 'KES',
          status: FinancialHoldStatus.ACTIVE,
          releaseCondition: input.releaseCondition.trim(),
          createdByActorType: 'ADMIN',
          createdByUserId: adminUserId,
        },
      });

      await this.financialAudit.record(tx, {
        actorId: adminUserId,
        actorRole: 'ADMIN',
        action: 'FINANCIAL_HOLD_CREATED',
        entityType: 'FinancialHold',
        entityId: hold.id,
        afterState: {
          holdRef: hold.holdRef,
          sellerProfileId: hold.sellerProfileId,
          reason: hold.reason,
          scope: hold.scope,
          amountMinor: hold.amountMinor?.toString() ?? null,
        },
        reason: input.releaseCondition.trim(),
      });

      return this.toHoldDto(hold);
    });
  }

  async releaseHold(
    adminUserId: string,
    holdId: string,
    releaseNote: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.financialHold.findUnique({
        where: { id: holdId },
      });
      if (!existing) {
        throw new NotFoundException(`FinancialHold ${holdId} not found`);
      }
      if (existing.status !== FinancialHoldStatus.ACTIVE) {
        throw new ConflictException(`FinancialHold ${existing.holdRef} is already ${existing.status}.`);
      }

      const updated = await tx.financialHold.update({
        where: { id: holdId },
        data: {
          status: FinancialHoldStatus.RELEASED,
          releasedByUserId: adminUserId,
          releaseNote: releaseNote.trim(),
          releasedAt: new Date(),
        },
      });

      await this.financialAudit.record(tx, {
        actorId: adminUserId,
        actorRole: 'ADMIN',
        action: 'FINANCIAL_HOLD_RELEASED',
        entityType: 'FinancialHold',
        entityId: holdId,
        beforeState: { status: existing.status },
        afterState: { status: updated.status },
        reason: releaseNote.trim(),
      });

      return this.toHoldDto(updated);
    });
  }

  async listHolds(params: { sellerProfileId?: string; status?: FinancialHoldStatus }) {
    const holds = await this.prisma.financialHold.findMany({
      where: {
        ...(params.sellerProfileId ? { sellerProfileId: params.sellerProfileId } : {}),
        ...(params.status ? { status: params.status } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
    return holds.map((h) => this.toHoldDto(h));
  }

  /**
   * Calculates and persists a VendorSettlement batch atomically with row-level locking
   * on SellerProfile and eligible VendorOrders to prevent duplicate claims.
   */
  async calculateSettlement(
    adminUserId: string,
    input: {
      sellerProfileId: string;
      periodStart?: string;
      periodEnd?: string;
      holdHoursOverride?: number;
      idempotencyKey?: string;
    },
  ) {
    return this.prisma.$transaction(async (tx) => {
      if (input.idempotencyKey) {
        const existing = await tx.vendorSettlement.findUnique({
          where: { calculationRef: input.idempotencyKey },
          include: { items: true, payoutInstructions: true },
        });
        if (existing) {
          return this.toDetailDto(existing);
        }
      }

      // Deterministic lock on SellerProfile
      const lockedSellers = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "SellerProfile"
        WHERE "id" = ${input.sellerProfileId}
        FOR UPDATE
      `;
      if (lockedSellers.length === 0) {
        throw new NotFoundException(`SellerProfile ${input.sellerProfileId} not found`);
      }

      // Lock all VendorOrders for this seller in ascending ID order
      await tx.$queryRaw`
        SELECT "id" FROM "VendorOrder"
        WHERE "sellerProfileId" = ${input.sellerProfileId}
        ORDER BY "id" ASC
        FOR UPDATE
      `;

      const now = new Date();
      const periodStart = input.periodStart ? new Date(input.periodStart) : new Date(0);
      const periodEnd = input.periodEnd ? new Date(input.periodEnd) : now;

      const evalResult = await this.eligibilityService.evaluateEligibility(tx, {
        sellerProfileId: input.sellerProfileId,
        periodStart: input.periodStart ? periodStart : undefined,
        periodEnd: input.periodEnd ? periodEnd : undefined,
        holdHoursOverride: input.holdHoursOverride,
        now,
      });

      if (evalResult.sellerBlockedReason) {
        throw new ConflictException(evalResult.sellerBlockedReason);
      }

      if (evalResult.eligibleOrders.length === 0) {
        throw new ConflictException(
          'No eligible vendor orders available for settlement.',
        );
      }

      const grossEligibleMinor = evalResult.eligibleOrders.reduce(
        (acc, o) => acc + o.grossAmountMinor,
        0n,
      );
      const commissionDeductedMinor = evalResult.eligibleOrders.reduce(
        (acc, o) => acc + o.commissionMinor,
        0n,
      );
      const refundDeductionsMinor = evalResult.eligibleOrders.reduce(
        (acc, o) => acc + o.refundDeductionMinor,
        0n,
      );
      const netBeforeHolds = evalResult.eligibleOrders.reduce(
        (acc, o) => acc + o.netEligibleMinor,
        0n,
      );
      const heldAmountMinor =
        evalResult.sellerHoldAmountMinor > netBeforeHolds
          ? netBeforeHolds
          : evalResult.sellerHoldAmountMinor;
      const netPayableMinor = netBeforeHolds - heldAmountMinor;

      if (netPayableMinor <= 0n) {
        throw new ConflictException(
          'Net payable settlement amount is zero after active holds.',
        );
      }

      const shop = await tx.shop.findUnique({
        where: { sellerProfileId: input.sellerProfileId },
        select: { id: true },
      });

      const settlement = await tx.vendorSettlement.create({
        data: {
          settlementRef: generateFinanceRef('STL'),
          sellerProfileId: input.sellerProfileId,
          shopId: shop?.id ?? null,
          currency: 'KES',
          periodStart,
          periodEnd,
          grossEligibleMinor,
          commissionDeductedMinor,
          refundDeductionsMinor,
          adjustmentsMinor: 0n,
          heldAmountMinor,
          netPayableMinor,
          status: SettlementStatus.CALCULATED,
          calculationRef: input.idempotencyKey ?? generateFinanceRef('CALC'),
          isSimulated: true,
          createdByUserId: adminUserId,
          items: {
            create: evalResult.eligibleOrders.map((o) => ({
              vendorOrderId: o.vendorOrderId,
              paymentAllocationId: o.paymentAllocationId,
              journalEntryId: o.journalEntryId,
              grossAmountMinor: o.grossAmountMinor,
              commissionMinor: o.commissionMinor,
              refundDeductionMinor: o.refundDeductionMinor,
              netEligibleMinor: o.netEligibleMinor,
              currency: o.currency,
            })),
          },
        },
        include: { items: true, payoutInstructions: true },
      });

      await this.financialAudit.record(tx, {
        actorId: adminUserId,
        actorRole: 'ADMIN',
        action: 'SETTLEMENT_CALCULATED',
        entityType: 'VendorSettlement',
        entityId: settlement.id,
        afterState: {
          settlementRef: settlement.settlementRef,
          sellerProfileId: settlement.sellerProfileId,
          itemCount: evalResult.eligibleOrders.length,
          netPayableMinor: netPayableMinor.toString(),
          heldAmountMinor: heldAmountMinor.toString(),
        },
      });

      return this.toDetailDto(settlement);
    });
  }

  async approveSettlement(
    adminUserId: string,
    settlementId: string,
    approvalNote: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<
        Array<{ id: string; status: string; createdByUserId: string }>
      >`
        SELECT "id", "status"::text AS "status", "createdByUserId"
        FROM "VendorSettlement"
        WHERE "id" = ${settlementId}
        FOR UPDATE
      `;
      const row = locked[0];
      if (!row) {
        throw new NotFoundException(`VendorSettlement ${settlementId} not found`);
      }

      if (row.createdByUserId === adminUserId) {
        throw new ForbiddenException(
          'Maker/checker separation: settlement creator cannot approve their own settlement.',
        );
      }

      if (
        row.status === SettlementStatus.APPROVED ||
        row.status === SettlementStatus.READY_FOR_EXECUTION ||
        row.status === SettlementStatus.PAID
      ) {
        throw new ConflictException(
          `Settlement is already ${row.status}; duplicate approval is blocked.`,
        );
      }

      if (
        row.status !== SettlementStatus.CALCULATED &&
        row.status !== SettlementStatus.PENDING_APPROVAL
      ) {
        throw new ConflictException(
          `Settlement in status ${row.status} cannot be approved.`,
        );
      }

      const updated = await tx.vendorSettlement.update({
        where: { id: settlementId },
        data: {
          status: SettlementStatus.APPROVED,
          approvedByUserId: adminUserId,
          approvedAt: new Date(),
          approvalNote: approvalNote.trim(),
        },
        include: { items: true, payoutInstructions: true },
      });

      await this.financialAudit.record(tx, {
        actorId: adminUserId,
        actorRole: 'ADMIN',
        action: 'SETTLEMENT_APPROVED',
        entityType: 'VendorSettlement',
        entityId: settlementId,
        beforeState: { status: row.status },
        afterState: { status: SettlementStatus.APPROVED },
        reason: approvalNote.trim(),
      });

      return this.toDetailDto(updated);
    });
  }

  async rejectSettlement(
    adminUserId: string,
    settlementId: string,
    rejectionReason: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string; status: string }>>`
        SELECT "id", "status"::text AS "status"
        FROM "VendorSettlement"
        WHERE "id" = ${settlementId}
        FOR UPDATE
      `;
      const row = locked[0];
      if (!row) {
        throw new NotFoundException(`VendorSettlement ${settlementId} not found`);
      }

      if (
        row.status === SettlementStatus.PAID ||
        row.status === SettlementStatus.REJECTED ||
        row.status === SettlementStatus.CANCELLED
      ) {
        throw new ConflictException(
          `Settlement in status ${row.status} cannot be rejected.`,
        );
      }

      const updated = await tx.vendorSettlement.update({
        where: { id: settlementId },
        data: {
          status: SettlementStatus.REJECTED,
          rejectedByUserId: adminUserId,
          rejectedAt: new Date(),
          rejectionReason: rejectionReason.trim(),
        },
        include: { items: true, payoutInstructions: true },
      });

      await this.financialAudit.record(tx, {
        actorId: adminUserId,
        actorRole: 'ADMIN',
        action: 'SETTLEMENT_REJECTED',
        entityType: 'VendorSettlement',
        entityId: settlementId,
        beforeState: { status: row.status },
        afterState: { status: SettlementStatus.REJECTED },
        reason: rejectionReason.trim(),
      });

      return this.toDetailDto(updated);
    });
  }

  async holdSettlement(
    adminUserId: string,
    settlementId: string,
    input: {
      reason: FinancialHoldReason;
      releaseCondition: string;
      amountMinor?: string;
    },
  ) {
    return this.prisma.$transaction(async (tx) => {
      const settlement = await tx.vendorSettlement.findUnique({
        where: { id: settlementId },
      });
      if (!settlement) {
        throw new NotFoundException(`VendorSettlement ${settlementId} not found`);
      }
      if (settlement.status === SettlementStatus.PAID) {
        throw new ConflictException('Cannot hold a PAID settlement.');
      }

      await tx.financialHold.create({
        data: {
          holdRef: generateFinanceRef('HLD'),
          sellerProfileId: settlement.sellerProfileId,
          settlementId: settlement.id,
          reason: input.reason,
          scope: FinancialHoldScope.SETTLEMENT,
          amountMinor: input.amountMinor ? BigInt(input.amountMinor) : null,
          currency: settlement.currency,
          status: FinancialHoldStatus.ACTIVE,
          releaseCondition: input.releaseCondition.trim(),
          createdByActorType: 'ADMIN',
          createdByUserId: adminUserId,
        },
      });

      const updated = await tx.vendorSettlement.update({
        where: { id: settlementId },
        data: { status: SettlementStatus.BLOCKED },
        include: { items: true, payoutInstructions: true },
      });

      await this.financialAudit.record(tx, {
        actorId: adminUserId,
        actorRole: 'ADMIN',
        action: 'SETTLEMENT_HELD',
        entityType: 'VendorSettlement',
        entityId: settlementId,
        beforeState: { status: settlement.status },
        afterState: { status: SettlementStatus.BLOCKED },
        reason: input.releaseCondition.trim(),
      });

      return this.toDetailDto(updated);
    });
  }

  /**
   * Executes a strictly simulated payout lifecycle for an APPROVED settlement.
   * Non-simulation providers (MPESA_B2C, BANK_TRANSFER) are blocked fail-closed.
   */
  async simulatePayout(
    adminUserId: string,
    settlementId: string,
    input: {
      provider: PayoutProvider;
      outcome: 'SUCCEED' | 'FAIL';
      idempotencyKey: string;
      note?: string;
    },
  ) {
    if (isLivePayoutsEnabled() || input.provider !== PayoutProvider.SIMULATION) {
      throw new ForbiddenException(
        `Provider ${input.provider} is blocked. PAYOUTS_LIVE_ENABLED=false in Phase 6.8; only SIMULATION is permitted.`,
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const existingInstr = await tx.payoutInstruction.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
      });
      if (existingInstr) {
        const current = await tx.vendorSettlement.findUniqueOrThrow({
          where: { id: existingInstr.settlementId },
          include: { items: true, payoutInstructions: true },
        });
        return this.toDetailDto(current);
      }

      const locked = await tx.$queryRaw<Array<{ id: string; status: string }>>`
        SELECT "id", "status"::text AS "status"
        FROM "VendorSettlement"
        WHERE "id" = ${settlementId}
        FOR UPDATE
      `;
      const row = locked[0];
      if (!row) {
        throw new NotFoundException(`VendorSettlement ${settlementId} not found`);
      }

      if (
        row.status !== SettlementStatus.APPROVED &&
        row.status !== SettlementStatus.READY_FOR_EXECUTION
      ) {
        throw new ConflictException(
          `Settlement must be APPROVED or READY_FOR_EXECUTION before payout simulation (current=${row.status}).`,
        );
      }

      const settlement = await tx.vendorSettlement.findUniqueOrThrow({
        where: { id: settlementId },
        include: { items: true },
      });

      const now = new Date();
      const instrRef = generateFinanceRef('SIMPAY');

      if (input.outcome === 'FAIL') {
        await tx.payoutInstruction.create({
          data: {
            instructionRef: instrRef,
            settlementId: settlement.id,
            provider: PayoutProvider.SIMULATION,
            isSimulated: true,
            amountMinor: settlement.netPayableMinor,
            currency: settlement.currency,
            status: PayoutInstructionStatus.FAILED,
            idempotencyKey: input.idempotencyKey,
            providerRequestRef: `SIM-REQ-${instrRef}`,
            createdByUserId: adminUserId,
            submittedAt: now,
            failedAt: now,
            failureReason: input.note ?? 'Simulated payout failure.',
            evidencePayload: { isSimulated: true, outcome: 'FAIL' },
          },
        });

        const updated = await tx.vendorSettlement.update({
          where: { id: settlement.id },
          data: { status: SettlementStatus.FAILED },
          include: { items: true, payoutInstructions: true },
        });

        await this.financialAudit.record(tx, {
          actorId: adminUserId,
          actorRole: 'SIMULATION',
          action: 'SETTLEMENT_PAYOUT_SIMULATION_FAILED',
          entityType: 'VendorSettlement',
          entityId: settlement.id,
          beforeState: { status: row.status },
          afterState: { status: SettlementStatus.FAILED, isSimulated: true },
          reason: input.note ?? 'Simulated payout failure',
        });

        return this.toDetailDto(updated);
      }

      // Simulated SUCCEED
      const providerTxRef = `SIM-TX-${instrRef}`;
      await tx.payoutInstruction.create({
        data: {
          instructionRef: instrRef,
          settlementId: settlement.id,
          provider: PayoutProvider.SIMULATION,
          isSimulated: true,
          amountMinor: settlement.netPayableMinor,
          currency: settlement.currency,
          status: PayoutInstructionStatus.CONFIRMED,
          idempotencyKey: input.idempotencyKey,
          providerRequestRef: `SIM-REQ-${instrRef}`,
          providerTransactionRef: providerTxRef,
          createdByUserId: adminUserId,
          submittedAt: now,
          confirmedAt: now,
          evidencePayload: {
            isSimulated: true,
            outcome: 'SUCCEED',
            note: 'Simulated settlement payout; no real funds transferred.',
          },
        },
      });

      const vendorPendingAcc = await this.coa.getAccountByCodeOrThrow(
        SYSTEM_ACCOUNT_CODES.VENDOR_PENDING_PAYABLES,
        tx,
      );
      const clearingAcc = await this.coa.getAccountByCodeOrThrow(
        SYSTEM_ACCOUNT_CODES.PAYMENT_CLEARING,
        tx,
      );

      await this.journalEntryService.postJournalEntry(tx, {
        sourceDomain: FinancialSourceDomain.SETTLEMENT,
        sourceRecordId: settlement.id,
        sourceEventRef: `SIMULATED_SETTLEMENT_PAYOUT:${settlement.settlementRef}`,
        currency: settlement.currency,
        description: `[SIMULATED] Settlement payout ${settlement.settlementRef} (${providerTxRef})`,
        idempotencyKey: `SETTLEMENT_PAYOUT:${settlement.id}`,
        createdByActorType: 'SIMULATION',
        createdByUserId: adminUserId,
        metadata: {
          isSimulated: true,
          settlementRef: settlement.settlementRef,
          providerTransactionRef: providerTxRef,
        },
        lines: [
          {
            accountId: vendorPendingAcc.id,
            debitMinor: settlement.netPayableMinor,
            creditMinor: 0n,
            currency: settlement.currency,
            description: `[SIMULATED] Clear vendor payable for ${settlement.settlementRef}`,
            sellerProfileId: settlement.sellerProfileId,
            settlementId: settlement.id,
          },
          {
            accountId: clearingAcc.id,
            debitMinor: 0n,
            creditMinor: settlement.netPayableMinor,
            currency: settlement.currency,
            description: `[SIMULATED] Payout disbursement for ${settlement.settlementRef}`,
            sellerProfileId: settlement.sellerProfileId,
            settlementId: settlement.id,
          },
        ],
      });

      const updated = await tx.vendorSettlement.update({
        where: { id: settlement.id },
        data: { status: SettlementStatus.PAID, isSimulated: true },
        include: { items: true, payoutInstructions: true },
      });

      await this.financialAudit.record(tx, {
        actorId: adminUserId,
        actorRole: 'SIMULATION',
        action: 'SETTLEMENT_PAYOUT_SIMULATED_PAID',
        entityType: 'VendorSettlement',
        entityId: settlement.id,
        beforeState: { status: row.status },
        afterState: {
          status: SettlementStatus.PAID,
          isSimulated: true,
          providerTransactionRef: providerTxRef,
        },
        reason: input.note ?? 'Simulated settlement payout',
      });

      return this.toDetailDto(updated);
    });
  }

  async listSettlements(params: {
    page: number;
    pageSize: number;
    sellerProfileId?: string;
    status?: SettlementStatus;
  }) {
    const where: Prisma.VendorSettlementWhereInput = {
      ...(params.sellerProfileId ? { sellerProfileId: params.sellerProfileId } : {}),
      ...(params.status ? { status: params.status } : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.vendorSettlement.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (params.page - 1) * params.pageSize,
        take: params.pageSize,
      }),
      this.prisma.vendorSettlement.count({ where }),
    ]);

    return {
      data: rows.map((s) => this.toSummaryDto(s)),
      page: params.page,
      pageSize: params.pageSize,
      total,
    };
  }

  async getSettlementDetail(settlementId: string, sellerProfileId?: string) {
    const s = await this.prisma.vendorSettlement.findUnique({
      where: { id: settlementId },
      include: {
        items: {
          include: {
            vendorOrder: { select: { vendorOrderNumber: true } },
          },
        },
        payoutInstructions: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!s || (sellerProfileId && s.sellerProfileId !== sellerProfileId)) {
      throw new NotFoundException(`VendorSettlement ${settlementId} not found`);
    }
    return this.toDetailDto(s);
  }

  private toHoldDto(h: {
    id: string;
    holdRef: string;
    sellerProfileId: string;
    vendorOrderId: string | null;
    settlementId: string | null;
    reason: FinancialHoldReason;
    scope: FinancialHoldScope;
    amountMinor: bigint | null;
    currency: string;
    status: FinancialHoldStatus;
    releaseCondition: string;
    createdByActorType: string;
    createdByUserId: string | null;
    releasedByUserId: string | null;
    releaseNote: string | null;
    startedAt: Date;
    releasedAt: Date | null;
  }) {
    return {
      id: h.id,
      holdRef: h.holdRef,
      sellerProfileId: h.sellerProfileId,
      vendorOrderId: h.vendorOrderId,
      settlementId: h.settlementId,
      reason: h.reason,
      scope: h.scope,
      amountMinor: h.amountMinor?.toString() ?? null,
      currency: h.currency,
      status: h.status,
      releaseCondition: h.releaseCondition,
      createdByActorType: h.createdByActorType,
      createdByUserId: h.createdByUserId,
      releasedByUserId: h.releasedByUserId,
      releaseNote: h.releaseNote,
      startedAt: h.startedAt.toISOString(),
      releasedAt: h.releasedAt?.toISOString() ?? null,
    };
  }

  private toSummaryDto(s: {
    id: string;
    settlementRef: string;
    sellerProfileId: string;
    shopId: string | null;
    currency: string;
    periodStart: Date;
    periodEnd: Date;
    grossEligibleMinor: bigint;
    commissionDeductedMinor: bigint;
    refundDeductionsMinor: bigint;
    adjustmentsMinor: bigint;
    heldAmountMinor: bigint;
    netPayableMinor: bigint;
    status: SettlementStatus;
    calculationRef: string;
    isSimulated: boolean;
    createdByUserId: string;
    approvedByUserId: string | null;
    approvedAt: Date | null;
    approvalNote: string | null;
    rejectedByUserId: string | null;
    rejectedAt: Date | null;
    rejectionReason: string | null;
    createdAt: Date;
    updatedAt: Date;
  }) {
    return {
      id: s.id,
      settlementRef: s.settlementRef,
      sellerProfileId: s.sellerProfileId,
      shopId: s.shopId,
      currency: s.currency,
      periodStart: s.periodStart.toISOString(),
      periodEnd: s.periodEnd.toISOString(),
      grossEligibleMinor: s.grossEligibleMinor.toString(),
      commissionDeductedMinor: s.commissionDeductedMinor.toString(),
      refundDeductionsMinor: s.refundDeductionsMinor.toString(),
      adjustmentsMinor: s.adjustmentsMinor.toString(),
      heldAmountMinor: s.heldAmountMinor.toString(),
      netPayableMinor: s.netPayableMinor.toString(),
      status: s.status,
      calculationRef: s.calculationRef,
      isSimulated: s.isSimulated,
      livePayoutsEnabled: isLivePayoutsEnabled(),
      createdByUserId: s.createdByUserId,
      approvedByUserId: s.approvedByUserId,
      approvedAt: s.approvedAt?.toISOString() ?? null,
      approvalNote: s.approvalNote,
      rejectedByUserId: s.rejectedByUserId,
      rejectedAt: s.rejectedAt?.toISOString() ?? null,
      rejectionReason: s.rejectionReason,
      createdAt: s.createdAt.toISOString(),
      updatedAt: s.updatedAt.toISOString(),
    };
  }

  private toDetailDto(
    s: Parameters<SettlementService['toSummaryDto']>[0] & {
      items: Array<{
        id: string;
        vendorOrderId: string;
        vendorOrder?: { vendorOrderNumber: string };
        paymentAllocationId: string | null;
        journalEntryId: string | null;
        grossAmountMinor: bigint;
        commissionMinor: bigint;
        refundDeductionMinor: bigint;
        netEligibleMinor: bigint;
        currency: string;
        createdAt: Date;
      }>;
      payoutInstructions: Array<{
        id: string;
        instructionRef: string;
        settlementId: string;
        provider: PayoutProvider;
        isSimulated: boolean;
        amountMinor: bigint;
        currency: string;
        status: PayoutInstructionStatus;
        providerRequestRef: string | null;
        providerTransactionRef: string | null;
        submittedAt: Date | null;
        confirmedAt: Date | null;
        failedAt: Date | null;
        failureReason: string | null;
        createdAt: Date;
      }>;
    },
  ) {
    return {
      ...this.toSummaryDto(s),
      items: s.items.map((item) => ({
        id: item.id,
        vendorOrderId: item.vendorOrderId,
        vendorOrderNumber: item.vendorOrder?.vendorOrderNumber,
        paymentAllocationId: item.paymentAllocationId,
        journalEntryId: item.journalEntryId,
        grossAmountMinor: item.grossAmountMinor.toString(),
        commissionMinor: item.commissionMinor.toString(),
        refundDeductionMinor: item.refundDeductionMinor.toString(),
        netEligibleMinor: item.netEligibleMinor.toString(),
        currency: item.currency,
        createdAt: item.createdAt.toISOString(),
      })),
      payoutInstructions: s.payoutInstructions.map((p) => ({
        id: p.id,
        instructionRef: p.instructionRef,
        settlementId: p.settlementId,
        provider: p.provider,
        isSimulated: p.isSimulated,
        amountMinor: p.amountMinor.toString(),
        currency: p.currency,
        status: p.status,
        providerRequestRef: p.providerRequestRef,
        providerTransactionRef: p.providerTransactionRef,
        submittedAt: p.submittedAt?.toISOString() ?? null,
        confirmedAt: p.confirmedAt?.toISOString() ?? null,
        failedAt: p.failedAt?.toISOString() ?? null,
        failureReason: p.failureReason,
        createdAt: p.createdAt.toISOString(),
      })),
    };
  }
}

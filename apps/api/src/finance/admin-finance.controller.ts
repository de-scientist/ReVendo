import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { PayoutProvider } from '@prisma/client';
import { SessionAuthGuard, type AuthenticatedRequest } from '../auth/session-auth.guard';
import { RequireAdminPermissions } from '../authorization/admin-permissions.decorator';
import { RequireCapabilities } from '../authorization/capabilities.decorator';
import { CapabilitiesGuard } from '../authorization/capabilities.guard';
import { CurrentAuth } from '../authorization/current-auth.decorator';
import { PrismaService } from '../database/prisma.service';
import { ChartOfAccountsService } from './chart-of-accounts.service';
import {
  ApproveSettlementDto,
  CalculateSettlementDto,
  CreateFinancialAccountDto,
  CreateHoldDto,
  HoldSettlementDto,
  ListFinancialAuditQueryDto,
  ListHoldsQueryDto,
  ListJournalsQueryDto,
  ListReconciliationsQueryDto,
  ListSettlementsQueryDto,
  PaginationQueryDto,
  RejectSettlementDto,
  ReleaseHoldDto,
  ResolveReconciliationDto,
  ReverseJournalDto,
  SimulatePayoutDto,
} from './finance.dto';
import { FinancialAuditService } from './financial-audit.service';
import { FinancialReconciliationService } from './financial-reconciliation.service';
import { JournalEntryService } from './journal-entry.service';
import { SettlementService } from './settlement.service';
import { VendorPayableService } from './vendor-payable.service';

@Controller('admin/finance')
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
@RequireCapabilities('ADMIN')
@RequireAdminPermissions('ADMIN_FINANCE_READ')
export class AdminFinanceController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly coa: ChartOfAccountsService,
    private readonly journalEntryService: JournalEntryService,
    private readonly reconciliationService: FinancialReconciliationService,
    private readonly vendorPayableService: VendorPayableService,
    private readonly settlementService: SettlementService,
    private readonly financialAudit: FinancialAuditService,
  ) {}

  // ---------------------------------------------------------------- Chart of Accounts
  @Get('accounts')
  listAccounts() {
    return this.coa.listAccounts();
  }

  @Post('accounts')
  @RequireAdminPermissions('ADMIN_FINANCE_PREPARE')
  createAccount(
    @CurrentAuth() auth: NonNullable<AuthenticatedRequest['auth']>,
    @Body() dto: CreateFinancialAccountDto,
  ) {
    return this.coa.createAccount(auth.user.id, dto);
  }

  @Get('accounts/:accountId')
  getAccount(@Param('accountId') accountId: string) {
    return this.coa.getAccountDetail(accountId);
  }

  @Get('accounts/:accountId/ledger')
  getAccountLedger(
    @Param('accountId') accountId: string,
    @Query() query: PaginationQueryDto,
  ) {
    return this.coa.getAccountLedger(accountId, query.page ?? 1, query.pageSize ?? 20);
  }

  @Delete('accounts/:accountId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequireAdminPermissions('ADMIN_FINANCE_APPROVE')
  deleteAccount(
    @CurrentAuth() auth: NonNullable<AuthenticatedRequest['auth']>,
    @Param('accountId') accountId: string,
  ) {
    return this.coa.deleteAccount(auth.user.id, accountId);
  }

  // ---------------------------------------------------------------- Ledger Journals
  @Get('journals')
  listJournals(@Query() query: ListJournalsQueryDto) {
    return this.journalEntryService.listJournals({
      page: query.page ?? 1,
      pageSize: query.pageSize ?? 20,
      status: query.status,
      sourceDomain: query.sourceDomain,
      sourceRecordId: query.sourceRecordId,
      accountId: query.accountId,
      sellerProfileId: query.sellerProfileId,
    });
  }

  @Get('journals/:journalId')
  getJournal(@Param('journalId') journalId: string) {
    return this.journalEntryService.getJournalDetail(journalId);
  }

  @Post('journals/:journalId/reverse')
  @HttpCode(HttpStatus.OK)
  @RequireAdminPermissions('ADMIN_FINANCE_APPROVE')
  reverseJournal(
    @CurrentAuth() auth: NonNullable<AuthenticatedRequest['auth']>,
    @Param('journalId') journalId: string,
    @Body() dto: ReverseJournalDto,
  ) {
    return this.prisma.$transaction((tx) =>
      this.journalEntryService.reverseJournalEntry(tx, {
        journalEntryId: journalId,
        reason: dto.reason,
        actorUserId: auth.user.id,
        actorRole: 'ADMIN',
        idempotencyKey: dto.idempotencyKey,
      }),
    );
  }

  // ---------------------------------------------------------------- Reconciliation
  @Get('reconciliations')
  listReconciliations(@Query() query: ListReconciliationsQueryDto) {
    return this.reconciliationService.listReconciliations({
      page: query.page ?? 1,
      pageSize: query.pageSize ?? 20,
      status: query.status,
      reconciliationType: query.reconciliationType,
    });
  }

  @Get('reconciliations/:reconciliationId')
  getReconciliation(@Param('reconciliationId') reconciliationId: string) {
    return this.reconciliationService.getReconciliation(reconciliationId);
  }

  @Post('reconciliations/scan')
  @HttpCode(HttpStatus.OK)
  @RequireAdminPermissions('ADMIN_FINANCE_RECONCILE')
  scanReconciliations(@CurrentAuth() auth: NonNullable<AuthenticatedRequest['auth']>) {
    return this.reconciliationService.detectLedgerDiscrepancies(auth.user.id);
  }

  @Post('reconciliations/:reconciliationId/resolve')
  @HttpCode(HttpStatus.OK)
  @RequireAdminPermissions('ADMIN_FINANCE_RECONCILE')
  resolveReconciliation(
    @CurrentAuth() auth: NonNullable<AuthenticatedRequest['auth']>,
    @Param('reconciliationId') reconciliationId: string,
    @Body() dto: ResolveReconciliationDto,
  ) {
    return this.reconciliationService.resolveReconciliation(
      auth.user.id,
      reconciliationId,
      dto,
    );
  }

  // ---------------------------------------------------------------- Vendor Payable
  @Get('vendors/:vendorId/balance')
  getVendorBalance(@Param('vendorId') vendorId: string) {
    return this.vendorPayableService.getVendorBalanceSummary(vendorId);
  }

  // ---------------------------------------------------------------- Financial Holds
  @Get('holds')
  listHolds(@Query() query: ListHoldsQueryDto) {
    return this.settlementService.listHolds(query);
  }

  @Post('holds')
  @RequireAdminPermissions('ADMIN_FINANCE_PREPARE')
  createHold(
    @CurrentAuth() auth: NonNullable<AuthenticatedRequest['auth']>,
    @Body() dto: CreateHoldDto,
  ) {
    return this.settlementService.createHold(auth.user.id, dto);
  }

  @Post('holds/:holdId/release')
  @HttpCode(HttpStatus.OK)
  @RequireAdminPermissions('ADMIN_FINANCE_APPROVE')
  releaseHold(
    @CurrentAuth() auth: NonNullable<AuthenticatedRequest['auth']>,
    @Param('holdId') holdId: string,
    @Body() dto: ReleaseHoldDto,
  ) {
    return this.settlementService.releaseHold(auth.user.id, holdId, dto.releaseNote);
  }

  // ---------------------------------------------------------------- Settlements
  @Get('settlements')
  listSettlements(@Query() query: ListSettlementsQueryDto) {
    return this.settlementService.listSettlements({
      page: query.page ?? 1,
      pageSize: query.pageSize ?? 20,
      sellerProfileId: query.sellerProfileId,
      status: query.status,
    });
  }

  @Post('settlements/calculate')
  @RequireAdminPermissions('ADMIN_FINANCE_PREPARE')
  calculateSettlement(
    @CurrentAuth() auth: NonNullable<AuthenticatedRequest['auth']>,
    @Body() dto: CalculateSettlementDto,
  ) {
    return this.settlementService.calculateSettlement(auth.user.id, dto);
  }

  @Get('settlements/:settlementId')
  getSettlement(@Param('settlementId') settlementId: string) {
    return this.settlementService.getSettlementDetail(settlementId);
  }

  @Post('settlements/:settlementId/approve')
  @HttpCode(HttpStatus.OK)
  @RequireAdminPermissions('ADMIN_FINANCE_APPROVE')
  approveSettlement(
    @CurrentAuth() auth: NonNullable<AuthenticatedRequest['auth']>,
    @Param('settlementId') settlementId: string,
    @Body() dto: ApproveSettlementDto,
  ) {
    return this.settlementService.approveSettlement(
      auth.user.id,
      settlementId,
      dto.approvalNote,
    );
  }

  @Post('settlements/:settlementId/reject')
  @HttpCode(HttpStatus.OK)
  @RequireAdminPermissions('ADMIN_FINANCE_APPROVE')
  rejectSettlement(
    @CurrentAuth() auth: NonNullable<AuthenticatedRequest['auth']>,
    @Param('settlementId') settlementId: string,
    @Body() dto: RejectSettlementDto,
  ) {
    return this.settlementService.rejectSettlement(
      auth.user.id,
      settlementId,
      dto.rejectionReason,
    );
  }

  @Post('settlements/:settlementId/hold')
  @HttpCode(HttpStatus.OK)
  @RequireAdminPermissions('ADMIN_FINANCE_APPROVE')
  holdSettlement(
    @CurrentAuth() auth: NonNullable<AuthenticatedRequest['auth']>,
    @Param('settlementId') settlementId: string,
    @Body() dto: HoldSettlementDto,
  ) {
    return this.settlementService.holdSettlement(auth.user.id, settlementId, dto);
  }

  @Post('settlements/:settlementId/simulate-payout')
  @HttpCode(HttpStatus.OK)
  @RequireAdminPermissions('ADMIN_FINANCE_APPROVE')
  simulatePayout(
    @CurrentAuth() auth: NonNullable<AuthenticatedRequest['auth']>,
    @Param('settlementId') settlementId: string,
    @Body() dto: SimulatePayoutDto,
  ) {
    return this.settlementService.simulatePayout(auth.user.id, settlementId, {
      provider: dto.provider ?? PayoutProvider.SIMULATION,
      outcome: dto.outcome ?? 'SUCCEED',
      idempotencyKey: dto.idempotencyKey,
      note: dto.note,
    });
  }

  // ---------------------------------------------------------------- Financial Audit
  @Get('audit')
  listAuditLogs(@Query() query: ListFinancialAuditQueryDto) {
    return this.financialAudit.listAuditLogs({
      page: query.page ?? 1,
      pageSize: query.pageSize ?? 20,
      entityType: query.entityType,
      entityId: query.entityId,
      action: query.action,
    });
  }
}

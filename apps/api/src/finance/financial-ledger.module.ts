import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AuthorizationModule } from '../authorization/authorization.module';
import { DatabaseModule } from '../database/database.module';
import { AdminFinanceController } from './admin-finance.controller';
import { ChartOfAccountsService } from './chart-of-accounts.service';
import { CommissionAccountingService } from './commission-accounting.service';
import { FinancialAuditService } from './financial-audit.service';
import { FinancialPostingService } from './financial-posting.service';
import { FinancialReconciliationService } from './financial-reconciliation.service';
import { JournalEntryService } from './journal-entry.service';
import { RefundAccountingService } from './refund-accounting.service';
import { SettlementEligibilityService } from './settlement-eligibility.service';
import { SettlementService } from './settlement.service';
import { VendorFinanceController } from './vendor-finance.controller';
import { VendorPayableService } from './vendor-payable.service';

@Module({
  imports: [DatabaseModule, AuthModule, AuthorizationModule],
  controllers: [AdminFinanceController, VendorFinanceController],
  providers: [
    FinancialAuditService,
    ChartOfAccountsService,
    JournalEntryService,
    CommissionAccountingService,
    FinancialPostingService,
    RefundAccountingService,
    VendorPayableService,
    FinancialReconciliationService,
    SettlementEligibilityService,
    SettlementService,
  ],
  exports: [
    FinancialAuditService,
    ChartOfAccountsService,
    JournalEntryService,
    CommissionAccountingService,
    FinancialPostingService,
    RefundAccountingService,
    VendorPayableService,
    FinancialReconciliationService,
    SettlementEligibilityService,
    SettlementService,
  ],
})
export class FinancialLedgerModule {}

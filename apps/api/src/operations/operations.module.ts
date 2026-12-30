import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AuthorizationModule } from '../authorization/authorization.module';
import { DatabaseModule } from '../database/database.module';
import { FinancialLedgerModule } from '../finance/financial-ledger.module';
import { AdminDashboardController } from './admin-dashboard.controller';
import { AdminDashboardService } from './admin-dashboard.service';
import { AdminOperationsController } from './admin-operations.controller';
import { OperationsService } from './operations.service';
import { ReconciliationOrchestratorService } from './reconciliation-orchestrator.service';
import { SlaMonitorService } from './sla-monitor.service';

@Module({
  imports: [DatabaseModule, AuthModule, AuthorizationModule, FinancialLedgerModule],
  controllers: [AdminOperationsController, AdminDashboardController],
  providers: [
    OperationsService,
    AdminDashboardService,
    ReconciliationOrchestratorService,
    SlaMonitorService,
  ],
  exports: [
    OperationsService,
    ReconciliationOrchestratorService,
    SlaMonitorService,
  ],
})
export class OperationsModule {}

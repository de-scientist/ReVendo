import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AuthorizationModule } from '../authorization/authorization.module';
import { DatabaseModule } from '../database/database.module';
import { FinancialLedgerModule } from '../finance/financial-ledger.module';
import { AdminRefundsController } from './admin-refunds.controller';
import { SimulationRefundAdapter } from './refund-execution.adapter';
import { RefundsController } from './refunds.controller';
import { RefundsService } from './refunds.service';

@Module({
  imports: [DatabaseModule, AuthModule, AuthorizationModule, FinancialLedgerModule],
  controllers: [RefundsController, AdminRefundsController],
  providers: [SimulationRefundAdapter, RefundsService],
  exports: [SimulationRefundAdapter, RefundsService],
})
export class RefundsModule {}

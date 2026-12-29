import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AuthorizationModule } from '../authorization/authorization.module';
import { DatabaseModule } from '../database/database.module';
import { FinancialLedgerModule } from '../finance/financial-ledger.module';
import { ManualBankTransferVerificationAdapter } from './adapters/bank-transfer-verification.adapter';
import { MpesaDarajaSandboxProvider } from './adapters/mpesa-daraja-sandbox.provider';
import { MpesaPaybillReconciliationAdapter } from './adapters/paybill-reconciliation.adapter';
import { SimulationPaymentProvider } from './adapters/simulation-payment.provider';
import { AdminPaymentsController } from './admin-payments.controller';
import { PaymentAllocationService } from './payment-allocation.service';
import { PaymentConfigService } from './payment-config.service';
import { PaymentEventProcessorService } from './payment-event-processor.service';
import { PaymentReconciliationService } from './payment-reconciliation.service';
import { PaymentWebhooksController } from './payment-webhooks.controller';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';

@Module({
  imports: [DatabaseModule, AuthModule, AuthorizationModule, FinancialLedgerModule],
  controllers: [PaymentsController, PaymentWebhooksController, AdminPaymentsController],
  providers: [
    PaymentConfigService,
    SimulationPaymentProvider,
    MpesaDarajaSandboxProvider,
    MpesaPaybillReconciliationAdapter,
    ManualBankTransferVerificationAdapter,
    PaymentAllocationService,
    PaymentEventProcessorService,
    PaymentsService,
    PaymentReconciliationService,
  ],
  exports: [
    PaymentConfigService,
    PaymentsService,
    PaymentEventProcessorService,
    PaymentReconciliationService,
  ],
})
export class PaymentsModule {}

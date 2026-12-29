import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AccountModule } from './account/account.module';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { AuthorizationModule } from './authorization/authorization.module';
import { CartModule } from './cart/cart.module';
import { CatalogueModule } from './catalogue/catalogue.module';
import { CheckoutModule } from './checkout/checkout.module';
import { CommissionModule } from './commission/commission.module';
import { AppConfigModule } from './config/app-config.module';
import { DatabaseModule } from './database/database.module';
import { DisputesModule } from './disputes/disputes.module';
import { EmailModule } from './email/email.module';
import { FinancialLedgerModule } from './finance/financial-ledger.module';
import { FulfillmentModule } from './fulfillment/fulfillment.module';
import { HealthModule } from './health/health.module';
import { IdentityModule } from './identity/identity.module';
import { InventoryModule } from './inventory/inventory.module';
import { JobsModule } from './jobs/jobs.module';
import { MediaModule } from './media/media.module';
import { NotificationsModule } from './notifications/notifications.module';
import { OffersModule } from './offers/offers.module';
import { OperationsModule } from './operations/operations.module';
import { OrdersModule } from './orders/orders.module';
import { OutboxModule } from './outbox/outbox.module';
import { PaymentsModule } from './payments/payments.module';
import { QueueModule } from './queue/queue.module';
import { RefundsModule } from './refunds/refunds.module';
import { ReturnsModule } from './returns/returns.module';
import { ShopsModule } from './shops/shops.module';
import { VendorsModule } from './vendors/vendors.module';

/**
 * Phase 1 + Phase 2.1 + Phase 2.2 module graph.
 * Future modules (catalog, cart, orders, payments, ledger, payouts,
 * admin, notifications, audit) are added here behind reviewed PRs — see docs/architecture.md.
 */
@Module({
  imports: [
    AppConfigModule,
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 120 }]),
    DatabaseModule,
    QueueModule,
    OutboxModule,
    JobsModule,
    NotificationsModule,
    HealthModule,
    IdentityModule,
    EmailModule,
    MediaModule,
    AuthModule,
    AuthorizationModule,
    AccountModule,
    VendorsModule,
    ShopsModule,
    CatalogueModule,
    OffersModule,
    CartModule,
    CommissionModule,
    CheckoutModule,
    InventoryModule,
    OrdersModule,
    PaymentsModule,
    FulfillmentModule,
    ReturnsModule,
    RefundsModule,
    DisputesModule,
    FinancialLedgerModule,
    AuditModule,
    OperationsModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}

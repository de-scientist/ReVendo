import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AuthorizationModule } from '../authorization/authorization.module';
import { DatabaseModule } from '../database/database.module';
import { IdentityModule } from '../identity/identity.module';
import { InventoryModule } from '../inventory/inventory.module';
import { AdminFulfillmentController } from './admin-fulfillment.controller';
import { BuyerFulfillmentController } from './buyer-fulfillment.controller';
import { FulfillmentService } from './fulfillment.service';
import { VendorFulfillmentController } from './vendor-fulfillment.controller';

@Module({
  imports: [DatabaseModule, AuthModule, AuthorizationModule, IdentityModule, InventoryModule],
  controllers: [
    BuyerFulfillmentController,
    VendorFulfillmentController,
    AdminFulfillmentController,
  ],
  providers: [FulfillmentService],
  exports: [FulfillmentService],
})
export class FulfillmentModule {}

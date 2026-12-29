import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AuthorizationModule } from '../authorization/authorization.module';
import { DatabaseModule } from '../database/database.module';
import { InventoryModule } from '../inventory/inventory.module';
import { OrdersController } from './orders.controller';
import { OrdersRepository } from './orders.repository';
import { OrdersService } from './orders.service';
import { ReservationExpirationService } from './reservation-expiration.service';
import { VendorOrdersController } from './vendor-orders.controller';

@Module({
  imports: [DatabaseModule, AuthModule, AuthorizationModule, InventoryModule],
  controllers: [OrdersController, VendorOrdersController],
  providers: [OrdersRepository, OrdersService, ReservationExpirationService],
  exports: [OrdersService, ReservationExpirationService],
})
export class OrdersModule {}

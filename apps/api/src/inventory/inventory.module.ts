import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AuthorizationModule } from '../authorization/authorization.module';
import { DatabaseModule } from '../database/database.module';
import { AdminInventoryRestockController } from './admin-inventory-restock.controller';
import { InventoryRestockService } from './inventory-restock.service';
import { InventoryService } from './inventory.service';

@Module({
  imports: [DatabaseModule, AuthModule, AuthorizationModule],
  controllers: [AdminInventoryRestockController],
  providers: [InventoryService, InventoryRestockService],
  exports: [InventoryService, InventoryRestockService],
})
export class InventoryModule {}

import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AuthorizationModule } from '../authorization/authorization.module';
import { DatabaseModule } from '../database/database.module';
import { AdminShopsController } from './admin-shops.controller';
import { PublicShopsController } from './public-shops.controller';
import { ShopsService } from './shops.service';
import { VendorShopsController } from './vendor-shops.controller';

@Module({
  imports: [DatabaseModule, AuthModule, AuthorizationModule],
  controllers: [VendorShopsController, AdminShopsController, PublicShopsController],
  providers: [ShopsService],
  exports: [ShopsService],
})
export class ShopsModule {}

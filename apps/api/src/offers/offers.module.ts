import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AuthorizationModule } from '../authorization/authorization.module';
import { DatabaseModule } from '../database/database.module';
import { AdminOffersController } from './admin-offers.controller';
import { OffersService } from './offers.service';
import { PublicOffersController } from './public-offers.controller';
import { VendorOffersController } from './vendor-offers.controller';

@Module({
  imports: [DatabaseModule, AuthModule, AuthorizationModule],
  controllers: [VendorOffersController, AdminOffersController, PublicOffersController],
  providers: [OffersService],
  exports: [OffersService],
})
export class OffersModule {}

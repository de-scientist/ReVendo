import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AuthorizationModule } from '../authorization/authorization.module';
import { DatabaseModule } from '../database/database.module';
import { AdminDisputesController } from './admin-disputes.controller';
import { BuyerDisputesController } from './buyer-disputes.controller';
import { DisputesService } from './disputes.service';
import { VendorDisputesController } from './vendor-disputes.controller';

@Module({
  imports: [DatabaseModule, AuthModule, AuthorizationModule],
  controllers: [
    BuyerDisputesController,
    VendorDisputesController,
    AdminDisputesController,
  ],
  providers: [DisputesService],
  exports: [DisputesService],
})
export class DisputesModule {}

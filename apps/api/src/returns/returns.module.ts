import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AuthorizationModule } from '../authorization/authorization.module';
import { DatabaseModule } from '../database/database.module';
import { AdminReturnsController } from './admin-returns.controller';
import { BuyerReturnsController } from './buyer-returns.controller';
import { ReturnPolicyService } from './return-policy.service';
import { ReturnsService } from './returns.service';
import { VendorReturnsController } from './vendor-returns.controller';

@Module({
  imports: [DatabaseModule, AuthModule, AuthorizationModule],
  controllers: [
    BuyerReturnsController,
    VendorReturnsController,
    AdminReturnsController,
  ],
  providers: [ReturnPolicyService, ReturnsService],
  exports: [ReturnPolicyService, ReturnsService],
})
export class ReturnsModule {}

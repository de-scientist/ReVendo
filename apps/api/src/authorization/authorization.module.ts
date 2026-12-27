import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CapabilitiesGuard } from './capabilities.guard';
import { OwnershipService } from './ownership.service';

@Module({
  imports: [AuthModule],
  providers: [CapabilitiesGuard, OwnershipService],
  exports: [AuthModule, CapabilitiesGuard, OwnershipService],
})
export class AuthorizationModule {}

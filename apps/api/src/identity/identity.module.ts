import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { IdentityService } from './identity.service';
import { PasswordHasherService } from './password-hasher.service';
import { TokenHasherService } from './token-hasher.service';

@Module({
  imports: [DatabaseModule],
  providers: [IdentityService, PasswordHasherService, TokenHasherService],
  exports: [IdentityService, PasswordHasherService, TokenHasherService],
})
export class IdentityModule {}

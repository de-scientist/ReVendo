import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { EmailModule } from '../email/email.module';
import { IdentityModule } from '../identity/identity.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { CsrfGuard } from './csrf.guard';
import { CsrfService } from './csrf.service';
import { SessionAuthGuard } from './session-auth.guard';
import { SessionService } from './session.service';

@Module({
  imports: [DatabaseModule, IdentityModule, EmailModule],
  controllers: [AuthController],
  providers: [AuthService, SessionService, CsrfService, CsrfGuard, SessionAuthGuard],
  exports: [SessionService, SessionAuthGuard, CsrfService, CsrfGuard],
})
export class AuthModule {}

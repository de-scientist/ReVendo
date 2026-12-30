import { Module } from '@nestjs/common';
import { AuthorizationModule } from '../authorization/authorization.module';
import { DatabaseModule } from '../database/database.module';
import { IdentityModule } from '../identity/identity.module';
import { AccountController } from './account.controller';
import { AccountService } from './account.service';
import { AdminAccountsController } from './admin-accounts.controller';
import { AdminAccountsService } from './admin-accounts.service';

@Module({
  imports: [DatabaseModule, IdentityModule, AuthorizationModule],
  controllers: [AccountController, AdminAccountsController],
  providers: [AccountService, AdminAccountsService],
})
export class AccountModule {}

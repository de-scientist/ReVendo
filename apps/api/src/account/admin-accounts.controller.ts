import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { AdminAccountDetail, AdminAccountListResponse } from '@revendo/contracts';
import { CsrfGuard } from '../auth/csrf.guard';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import type { AuthenticatedContext } from '../auth/session.service';
import { RequireAdminPermissions } from '../authorization/admin-permissions.decorator';
import { RequireCapabilities } from '../authorization/capabilities.decorator';
import { CapabilitiesGuard } from '../authorization/capabilities.guard';
import { CurrentAuth } from '../authorization/current-auth.decorator';
import { AdminAccountsService } from './admin-accounts.service';

@Controller('admin/accounts')
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
@RequireCapabilities('ADMIN')
export class AdminAccountsController {
  constructor(private readonly adminAccountsService: AdminAccountsService) {}

  @Get()
  @RequireAdminPermissions('ADMIN_ACCOUNT_READ')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  listAccounts(@Query() query: Record<string, unknown>): Promise<AdminAccountListResponse> {
    return this.adminAccountsService.listAccounts(query);
  }

  @Get(':userId')
  @RequireAdminPermissions('ADMIN_ACCOUNT_READ')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  getAccountDetail(@Param('userId') userId: string): Promise<AdminAccountDetail> {
    return this.adminAccountsService.getAccountDetail(userId);
  }

  @Post(':userId/suspend')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_ACCOUNT_MANAGE')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  suspendAccount(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('userId') userId: string,
    @Body() body: unknown,
  ): Promise<AdminAccountDetail> {
    return this.adminAccountsService.suspendAccount(auth.user.id, userId, body);
  }

  @Post(':userId/reactivate')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_ACCOUNT_MANAGE')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  reactivateAccount(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('userId') userId: string,
    @Body() body: unknown,
  ): Promise<AdminAccountDetail> {
    return this.adminAccountsService.reactivateAccount(auth.user.id, userId, body);
  }

  @Post(':userId/revoke-sessions')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_ACCOUNT_MANAGE')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  revokeSessions(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('userId') userId: string,
    @Body() body: unknown,
  ): Promise<AdminAccountDetail> {
    return this.adminAccountsService.revokeAllSessions(auth.user.id, userId, body);
  }

  @Post(':userId/permissions')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_PERMISSION_MANAGE')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  updatePermissions(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('userId') userId: string,
    @Body() body: unknown,
  ): Promise<AdminAccountDetail> {
    return this.adminAccountsService.updateAdminPermissions(auth.user.id, userId, body);
  }
}

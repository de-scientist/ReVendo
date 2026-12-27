import { Body, Controller, Delete, Get, Param, Patch, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { AccountSessionsResponse, AuthMessageResponse, PublicUser } from '@revendo/contracts';
import type { Request } from 'express';
import type { RequestMetadata } from '../auth/auth.service';
import { CsrfGuard } from '../auth/csrf.guard';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import type { AuthenticatedContext } from '../auth/session.service';
import { RequireCapabilities } from '../authorization/capabilities.decorator';
import { CapabilitiesGuard } from '../authorization/capabilities.guard';
import { CurrentAuth } from '../authorization/current-auth.decorator';
import { AccountService } from './account.service';
import { UpdateAccountProfileDto } from './dto/account.dto';

@Controller('account')
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
@RequireCapabilities('BUYER')
export class AccountController {
  constructor(private readonly accountService: AccountService) {}

  @Get('profile')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  getProfile(@CurrentAuth() auth: AuthenticatedContext): Promise<PublicUser> {
    return this.accountService.getProfile(auth.user.id);
  }

  @Patch('profile')
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  updateProfile(
    @CurrentAuth() auth: AuthenticatedContext,
    @Body() dto: UpdateAccountProfileDto,
    @Req() req: Request,
  ): Promise<PublicUser> {
    return this.accountService.updateProfile(auth.user.id, dto, extractMeta(req));
  }

  @Get('sessions')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  listSessions(@CurrentAuth() auth: AuthenticatedContext): Promise<AccountSessionsResponse> {
    return this.accountService.listOwnSessions(auth.user.id, auth.sessionId);
  }

  @Delete('sessions/:sessionId')
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  revokeSession(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('sessionId') sessionId: string,
    @Req() req: Request,
  ): Promise<AuthMessageResponse> {
    return this.accountService.revokeOwnSession(auth.user.id, sessionId, extractMeta(req));
  }
}

function extractMeta(req: Request): RequestMetadata {
  const userAgentHeader = req.headers['user-agent'];
  const userAgent =
    typeof userAgentHeader === 'string' ? userAgentHeader.slice(0, 512) : undefined;
  const ip = typeof req.ip === 'string' ? req.ip.slice(0, 64) : undefined;
  return { ip, userAgent };
}

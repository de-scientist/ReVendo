import { Body, Controller, Get, HttpCode, HttpStatus, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { VendorApplicationResponse } from '@revendo/contracts';
import type { Request } from 'express';
import type { RequestMetadata } from '../auth/auth.service';
import { CsrfGuard } from '../auth/csrf.guard';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import type { AuthenticatedContext } from '../auth/session.service';
import { RequireCapabilities } from '../authorization/capabilities.decorator';
import { CapabilitiesGuard } from '../authorization/capabilities.guard';
import { CurrentAuth } from '../authorization/current-auth.decorator';
import {
  CreateVendorApplicationDto,
  UpdateVendorApplicationDto,
  WithdrawVendorApplicationDto,
} from './dto/vendors.dto';
import { VendorsService } from './vendors.service';

@Controller('vendors')
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
@RequireCapabilities('BUYER')
export class VendorsController {
  constructor(private readonly vendorsService: VendorsService) {}

  @Post('applications')
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  createApplication(
    @CurrentAuth() auth: AuthenticatedContext,
    @Body() dto: CreateVendorApplicationDto,
    @Req() req: Request,
  ): Promise<VendorApplicationResponse> {
    return this.vendorsService.createApplication(auth.user.id, dto, extractMeta(req));
  }

  @Get('me/application')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  getOwnApplication(@CurrentAuth() auth: AuthenticatedContext): Promise<VendorApplicationResponse> {
    return this.vendorsService.getOwnApplication(auth.user.id);
  }

  @Patch('me/application')
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  updateOwnApplication(
    @CurrentAuth() auth: AuthenticatedContext,
    @Body() dto: UpdateVendorApplicationDto,
    @Req() req: Request,
  ): Promise<VendorApplicationResponse> {
    return this.vendorsService.updateOwnApplication(auth.user.id, dto, extractMeta(req));
  }

  @Post('me/application/submit')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  submitOwnApplication(
    @CurrentAuth() auth: AuthenticatedContext,
    @Req() req: Request,
  ): Promise<VendorApplicationResponse> {
    return this.vendorsService.submitOwnApplication(auth.user.id, extractMeta(req));
  }

  @Post('me/application/withdraw')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  withdrawOwnApplication(
    @CurrentAuth() auth: AuthenticatedContext,
    @Body() dto: WithdrawVendorApplicationDto,
    @Req() req: Request,
  ): Promise<VendorApplicationResponse> {
    return this.vendorsService.withdrawOwnApplication(auth.user.id, dto, extractMeta(req));
  }
}

function extractMeta(req: Request): RequestMetadata {
  const userAgentHeader = req.headers['user-agent'];
  const userAgent =
    typeof userAgentHeader === 'string' ? userAgentHeader.slice(0, 512) : undefined;
  const ip = typeof req.ip === 'string' ? req.ip.slice(0, 64) : undefined;
  return { ip, userAgent };
}

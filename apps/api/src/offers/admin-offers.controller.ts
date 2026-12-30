import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { AdminOfferListResponse, AdminOfferResponse } from '@revendo/contracts';
import type { Request } from 'express';
import type { RequestMetadata } from '../auth/auth.service';
import { CsrfGuard } from '../auth/csrf.guard';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import type { AuthenticatedContext } from '../auth/session.service';
import { RequireAdminPermissions } from '../authorization/admin-permissions.decorator';
import { RequireCapabilities } from '../authorization/capabilities.decorator';
import { CapabilitiesGuard } from '../authorization/capabilities.guard';
import { CurrentAuth } from '../authorization/current-auth.decorator';
import {
  AdminListOffersQueryDto,
  AdminOfferModerationReasonDto,
  AdminOfferOptionalReasonDto,
} from './dto/offers.dto';
import { OffersService } from './offers.service';

@Controller('admin/offers')
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
@RequireCapabilities('ADMIN')
@RequireAdminPermissions('ADMIN_CATALOGUE_READ')
export class AdminOffersController {
  constructor(private readonly offersService: OffersService) {}

  @Get()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  listOffers(@Query() query: AdminListOffersQueryDto): Promise<AdminOfferListResponse> {
    return this.offersService.listOffersAdmin(query);
  }

  @Get(':offerId')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  getOffer(@Param('offerId') offerId: string): Promise<AdminOfferResponse> {
    return this.offersService.getOfferAdmin(offerId);
  }

  @Post(':offerId/approve')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_CATALOGUE_MODERATE')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  approveOffer(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('offerId') offerId: string,
    @Body() dto: AdminOfferOptionalReasonDto,
    @Req() req: Request,
  ): Promise<AdminOfferResponse> {
    return this.offersService.approveOfferAdmin(auth.user.id, offerId, dto, extractMeta(req));
  }

  @Post(':offerId/reject')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_CATALOGUE_MODERATE')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  rejectOffer(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('offerId') offerId: string,
    @Body() dto: AdminOfferModerationReasonDto,
    @Req() req: Request,
  ): Promise<AdminOfferResponse> {
    return this.offersService.rejectOfferAdmin(auth.user.id, offerId, dto, extractMeta(req));
  }

  @Post(':offerId/suspend')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_CATALOGUE_MODERATE')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  suspendOffer(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('offerId') offerId: string,
    @Body() dto: AdminOfferModerationReasonDto,
    @Req() req: Request,
  ): Promise<AdminOfferResponse> {
    return this.offersService.suspendOfferAdmin(auth.user.id, offerId, dto, extractMeta(req));
  }

  @Post(':offerId/reactivate')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_CATALOGUE_MODERATE')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  reactivateOffer(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('offerId') offerId: string,
    @Body() dto: AdminOfferOptionalReasonDto,
    @Req() req: Request,
  ): Promise<AdminOfferResponse> {
    return this.offersService.reactivateOfferAdmin(auth.user.id, offerId, dto, extractMeta(req));
  }

  @Post(':offerId/archive')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_CATALOGUE_MODERATE')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  archiveOffer(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('offerId') offerId: string,
    @Body() dto: AdminOfferOptionalReasonDto,
    @Req() req: Request,
  ): Promise<AdminOfferResponse> {
    return this.offersService.archiveOfferAdmin(auth.user.id, offerId, dto, extractMeta(req));
  }
}

function extractMeta(req: Request): RequestMetadata {
  const userAgentHeader = req.headers['user-agent'];
  const userAgent =
    typeof userAgentHeader === 'string' ? userAgentHeader.slice(0, 512) : undefined;
  const ip = typeof req.ip === 'string' ? req.ip.slice(0, 64) : undefined;
  return { ip, userAgent };
}

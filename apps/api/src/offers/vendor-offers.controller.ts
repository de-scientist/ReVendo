import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type {
  EntityMediaItem,
  VendorOfferListResponse,
  VendorOfferResponse,
} from '@revendo/contracts';
import type { Request } from 'express';
import type { RequestMetadata } from '../auth/auth.service';
import { CsrfGuard } from '../auth/csrf.guard';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import type { AuthenticatedContext } from '../auth/session.service';
import { RequireCapabilities } from '../authorization/capabilities.decorator';
import { CapabilitiesGuard } from '../authorization/capabilities.guard';
import { CurrentAuth } from '../authorization/current-auth.decorator';
import {
  AttachEntityMediaDto,
  ReorderEntityMediaDto,
} from '../media/dto/media.dto';
import { EntityMediaService } from '../media/entity-media.service';
import {
  ArchiveOfferDto,
  CreateOfferDto,
  UpdateOfferDto,
  VendorListOffersQueryDto,
} from './dto/offers.dto';
import { OffersService } from './offers.service';

@Controller('vendors/me/offers')
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
@RequireCapabilities('VENDOR')
export class VendorOffersController {
  constructor(
    private readonly offersService: OffersService,
    private readonly entityMediaService: EntityMediaService,
  ) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  createOffer(
    @CurrentAuth() auth: AuthenticatedContext,
    @Body() dto: CreateOfferDto,
    @Req() req: Request,
  ): Promise<VendorOfferResponse> {
    return this.offersService.createOfferOwn(auth.user.id, dto, extractMeta(req));
  }

  @Get()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  listOffers(
    @CurrentAuth() auth: AuthenticatedContext,
    @Query() query: VendorListOffersQueryDto,
  ): Promise<VendorOfferListResponse> {
    return this.offersService.listOffersOwn(auth.user.id, query);
  }

  @Get(':offerId')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  getOffer(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('offerId') offerId: string,
  ): Promise<VendorOfferResponse> {
    return this.offersService.getOfferOwn(auth.user.id, offerId);
  }

  @Patch(':offerId')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  updateOffer(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('offerId') offerId: string,
    @Body() dto: UpdateOfferDto,
    @Req() req: Request,
  ): Promise<VendorOfferResponse> {
    return this.offersService.updateOfferOwn(auth.user.id, offerId, dto, extractMeta(req));
  }

  @Post(':offerId/submit')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  submitOffer(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('offerId') offerId: string,
    @Req() req: Request,
  ): Promise<VendorOfferResponse> {
    return this.offersService.submitOfferOwn(auth.user.id, offerId, extractMeta(req));
  }

  @Post(':offerId/archive')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  archiveOffer(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('offerId') offerId: string,
    @Body() dto: ArchiveOfferDto,
    @Req() req: Request,
  ): Promise<VendorOfferResponse> {
    return this.offersService.archiveOfferOwn(auth.user.id, offerId, dto, extractMeta(req));
  }

  @Post(':offerId/media')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  attachOfferMedia(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('offerId') offerId: string,
    @Body() dto: AttachEntityMediaDto,
    @Req() req: Request,
  ): Promise<EntityMediaItem[]> {
    return this.entityMediaService.attachOfferMedia(
      auth.user.id,
      offerId,
      dto,
      extractMeta(req),
    );
  }

  @Patch(':offerId/media/reorder')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  reorderOfferMedia(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('offerId') offerId: string,
    @Body() dto: ReorderEntityMediaDto,
    @Req() req: Request,
  ): Promise<EntityMediaItem[]> {
    return this.entityMediaService.reorderOfferMedia(
      auth.user.id,
      offerId,
      dto,
      extractMeta(req),
    );
  }

  @Post(':offerId/media/:mediaId/primary')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  setPrimaryOfferMedia(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('offerId') offerId: string,
    @Param('mediaId') mediaId: string,
    @Req() req: Request,
  ): Promise<EntityMediaItem[]> {
    return this.entityMediaService.setPrimaryOfferMedia(
      auth.user.id,
      offerId,
      mediaId,
      extractMeta(req),
    );
  }

  @Delete(':offerId/media/:mediaId')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  detachOfferMedia(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('offerId') offerId: string,
    @Param('mediaId') mediaId: string,
    @Req() req: Request,
  ): Promise<EntityMediaItem[]> {
    return this.entityMediaService.detachOfferMedia(
      auth.user.id,
      offerId,
      mediaId,
      extractMeta(req),
    );
  }
}

function extractMeta(req: Request): RequestMetadata {
  const userAgentHeader = req.headers['user-agent'];
  const userAgent =
    typeof userAgentHeader === 'string' ? userAgentHeader.slice(0, 512) : undefined;
  const ip = typeof req.ip === 'string' ? req.ip.slice(0, 64) : undefined;
  return { ip, userAgent };
}

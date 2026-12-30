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
import type {
  AdminMediaAssetResponse,
  AdminMediaListResponse,
  MediaCleanupResponse,
} from '@revendo/contracts';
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
  AdminListMediaQueryDto,
  AdminMediaCleanupDto,
  AdminMediaModerationReasonDto,
  AdminMediaOptionalReasonDto,
} from './dto/media.dto';
import { MediaService } from './media.service';

@Controller('admin/media')
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
@RequireCapabilities('ADMIN')
@RequireAdminPermissions('ADMIN_CATALOGUE_READ')
export class AdminMediaController {
  constructor(private readonly mediaService: MediaService) {}

  @Get()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  listMedia(@Query() query: AdminListMediaQueryDto): Promise<AdminMediaListResponse> {
    return this.mediaService.listMediaAdmin(query);
  }

  @Post('cleanup')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_CATALOGUE_MODERATE')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  cleanupOrphans(
    @CurrentAuth() auth: AuthenticatedContext,
    @Body() dto: AdminMediaCleanupDto,
    @Req() req: Request,
  ): Promise<MediaCleanupResponse> {
    return this.mediaService.cleanupOrphanedMediaAdmin(auth.user.id, dto, extractMeta(req));
  }

  @Get(':mediaId')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  getMedia(@Param('mediaId') mediaId: string): Promise<AdminMediaAssetResponse> {
    return this.mediaService.getMediaAdmin(mediaId);
  }

  @Post(':mediaId/approve')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_CATALOGUE_MODERATE')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  approveMedia(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('mediaId') mediaId: string,
    @Body() dto: AdminMediaOptionalReasonDto,
    @Req() req: Request,
  ): Promise<AdminMediaAssetResponse> {
    return this.mediaService.approveMediaAdmin(auth.user.id, mediaId, dto, extractMeta(req));
  }

  @Post(':mediaId/reject')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_CATALOGUE_MODERATE')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  rejectMedia(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('mediaId') mediaId: string,
    @Body() dto: AdminMediaModerationReasonDto,
    @Req() req: Request,
  ): Promise<AdminMediaAssetResponse> {
    return this.mediaService.rejectMediaAdmin(auth.user.id, mediaId, dto, extractMeta(req));
  }

  @Post(':mediaId/remove')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_CATALOGUE_MODERATE')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  removeMedia(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('mediaId') mediaId: string,
    @Body() dto: AdminMediaModerationReasonDto,
    @Req() req: Request,
  ): Promise<AdminMediaAssetResponse> {
    return this.mediaService.removeMediaAdmin(auth.user.id, mediaId, dto, extractMeta(req));
  }
}

function extractMeta(req: Request): RequestMetadata {
  const userAgentHeader = req.headers['user-agent'];
  const userAgent =
    typeof userAgentHeader === 'string' ? userAgentHeader.slice(0, 512) : undefined;
  const ip = typeof req.ip === 'string' ? req.ip.slice(0, 64) : undefined;
  return { ip, userAgent };
}

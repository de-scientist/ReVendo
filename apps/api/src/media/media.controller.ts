import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type {
  MediaAssetResponse,
  MediaDeleteResponse,
  MediaListResponse,
  UploadAuthorizationResponse,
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
  ConfirmMediaUploadDto,
  OwnListMediaQueryDto,
  RequestUploadAuthorizationDto,
} from './dto/media.dto';
import { MediaService } from './media.service';

@Controller('media')
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
@RequireCapabilities()
export class MediaController {
  constructor(private readonly mediaService: MediaService) {}

  @Get()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  listOwnMedia(
    @CurrentAuth() auth: AuthenticatedContext,
    @Query() query: OwnListMediaQueryDto,
  ): Promise<MediaListResponse> {
    return this.mediaService.listMediaOwn(auth, query);
  }

  @Post('upload-authorizations')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  requestUploadAuthorization(
    @CurrentAuth() auth: AuthenticatedContext,
    @Body() dto: RequestUploadAuthorizationDto,
    @Req() req: Request,
  ): Promise<UploadAuthorizationResponse> {
    return this.mediaService.requestUploadAuthorization(auth, dto, extractMeta(req));
  }

  @Put('uploads/:mediaId/content')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  uploadLocalContent(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('mediaId') mediaId: string,
    @Req() req: Request,
  ): Promise<MediaAssetResponse> {
    const uploadTokenHeader = req.headers['x-upload-token'];
    const uploadToken =
      typeof uploadTokenHeader === 'string' ? uploadTokenHeader.trim() : undefined;
    const body = req.body as unknown;
    if (!Buffer.isBuffer(body)) {
      throw new BadRequestException('Binary image payload is required');
    }
    return this.mediaService.uploadLocalContent(
      auth,
      mediaId,
      uploadToken,
      body,
      extractMeta(req),
    );
  }

  @Post(':mediaId/confirm')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  confirmUpload(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('mediaId') mediaId: string,
    @Body() dto: ConfirmMediaUploadDto,
    @Req() req: Request,
  ): Promise<MediaAssetResponse> {
    return this.mediaService.confirmUpload(auth, mediaId, dto, extractMeta(req));
  }

  @Get(':mediaId')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  getMediaAsset(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('mediaId') mediaId: string,
  ): Promise<MediaAssetResponse> {
    return this.mediaService.getMediaAssetOwn(auth, mediaId);
  }

  @Delete(':mediaId')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  deleteMediaAsset(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('mediaId') mediaId: string,
    @Req() req: Request,
  ): Promise<MediaDeleteResponse> {
    return this.mediaService.deleteMediaAsset(auth, mediaId, extractMeta(req));
  }
}

function extractMeta(req: Request): RequestMetadata {
  const userAgentHeader = req.headers['user-agent'];
  const userAgent =
    typeof userAgentHeader === 'string' ? userAgentHeader.slice(0, 512) : undefined;
  const ip = typeof req.ip === 'string' ? req.ip.slice(0, 64) : undefined;
  return { ip, userAgent };
}

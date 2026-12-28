import { Controller, Get, Param, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { MediaService } from './media.service';

@Controller('media/public')
export class PublicMediaController {
  constructor(private readonly mediaService: MediaService) {}

  @Get(':mediaId')
  @Throttle({ default: { limit: 240, ttl: 60_000 } })
  async getPublicMedia(
    @Param('mediaId') mediaId: string,
    @Res() res: Response,
  ): Promise<void> {
    const { buffer, mimeType } = await this.mediaService.getPublicMediaContent(mediaId);
    res.setHeader('Content-Type', mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(buffer);
  }
}

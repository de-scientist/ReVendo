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
import { SessionAuthGuard } from '../auth/session-auth.guard';
import { CapabilitiesGuard } from '../authorization/capabilities.guard';
import { RequireCapabilities } from '../authorization/capabilities.decorator';
import { CurrentAuth } from '../authorization/current-auth.decorator';
import type { AuthenticatedContext } from '../auth/session.service';
import { NotificationsService } from './notifications.service';

@Controller('notifications')
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
@RequireCapabilities()
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get()
  listNotifications(
    @CurrentAuth() auth: AuthenticatedContext,
    @Query() query: Record<string, unknown>,
  ) {
    return this.notificationsService.listForUser(auth.user.id, query);
  }

  @Get('unread-count')
  getUnreadCount(@CurrentAuth() auth: AuthenticatedContext) {
    return this.notificationsService.getUnreadCount(auth.user.id);
  }

  @Get(':id')
  getNotification(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('id') id: string,
  ) {
    return this.notificationsService.getNotificationForUser(auth.user.id, id);
  }

  @Post(':id/read')
  @HttpCode(HttpStatus.OK)
  markOneRead(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('id') id: string,
  ) {
    return this.notificationsService.markOneRead(auth.user.id, id);
  }

  @Post('read-bulk')
  @HttpCode(HttpStatus.OK)
  markManyRead(
    @CurrentAuth() auth: AuthenticatedContext,
    @Body() body: Record<string, unknown>,
  ) {
    return this.notificationsService.markManyRead(auth.user.id, body);
  }
}

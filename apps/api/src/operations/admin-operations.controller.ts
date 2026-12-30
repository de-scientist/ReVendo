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
import type { Request } from 'express';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import { CapabilitiesGuard } from '../authorization/capabilities.guard';
import { RequireAdminPermissions } from '../authorization/admin-permissions.decorator';
import { RequireCapabilities } from '../authorization/capabilities.decorator';
import { CurrentAuth } from '../authorization/current-auth.decorator';
import type { AuthenticatedContext } from '../auth/session.service';
import { OperationsService } from './operations.service';

@Controller('admin/operations')
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
@RequireCapabilities('ADMIN')
@RequireAdminPermissions('ADMIN_OPERATIONS_READ')
export class AdminOperationsController {
  constructor(private readonly operationsService: OperationsService) {}

  @Get('health')
  getOperationalHealth() {
    return this.operationsService.getOperationalHealth();
  }

  @Get('outbox')
  listOutbox(@Query() query: Record<string, unknown>) {
    return this.operationsService.listOutboxEvents(query);
  }

  @Post('outbox/:id/requeue')
  @HttpCode(HttpStatus.OK)
  @RequireAdminPermissions('ADMIN_OPERATIONS_MANAGE')
  requeueOutbox(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    return this.operationsService.requeueOutboxEvent(id, auth.user.id, {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  @Get('jobs')
  listJobs(@Query() query: Record<string, unknown>) {
    return this.operationsService.listJobExecutions(query);
  }

  @Post('jobs/:id/retry')
  @HttpCode(HttpStatus.OK)
  @RequireAdminPermissions('ADMIN_OPERATIONS_MANAGE')
  retryJob(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    return this.operationsService.retryJobExecution(id, auth.user.id, {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  @Get('alerts')
  listAlerts(@Query() query: Record<string, unknown>) {
    return this.operationsService.listAlerts(query);
  }

  @Post('alerts/:id/acknowledge')
  @HttpCode(HttpStatus.OK)
  @RequireAdminPermissions('ADMIN_OPERATIONS_MANAGE')
  acknowledgeAlert(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    return this.operationsService.acknowledgeAlert(id, auth.user.id, {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  @Post('reconciliations/trigger')
  @HttpCode(HttpStatus.OK)
  @RequireAdminPermissions('ADMIN_OPERATIONS_MANAGE')
  triggerReconciliation(
    @CurrentAuth() auth: AuthenticatedContext,
    @Body() body: { runType?: string },
    @Req() req: Request,
  ) {
    return this.operationsService.triggerReconciliation(
      String(body?.runType ?? ''),
      auth.user.id,
      {
        ip: req.ip,
        userAgent: req.headers['user-agent'],
      },
    );
  }
}

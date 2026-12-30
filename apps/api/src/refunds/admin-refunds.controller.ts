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
import type { RefundDetail, RefundListResponse } from '@revendo/contracts';
import { CsrfGuard } from '../auth/csrf.guard';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import type { AuthenticatedContext } from '../auth/session.service';
import { RequireAdminPermissions } from '../authorization/admin-permissions.decorator';
import { RequireCapabilities } from '../authorization/capabilities.decorator';
import { CapabilitiesGuard } from '../authorization/capabilities.guard';
import { CurrentAuth } from '../authorization/current-auth.decorator';
import {
  ApproveRefundDto,
  AuthorizeRefundDto,
  CreateRefundDto,
  ExecuteSimulationRefundDto,
  ListRefundsQueryDto,
  ProcessRefundCallbackDto,
  RejectRefundDto,
} from './refunds.dto';
import { RefundsService } from './refunds.service';

@Controller('admin/refunds')
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
@RequireCapabilities('ADMIN')
@RequireAdminPermissions('ADMIN_FINANCE_READ')
export class AdminRefundsController {
  constructor(private readonly refundsService: RefundsService) {}

  @Get()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  listRefunds(@Query() query: ListRefundsQueryDto): Promise<RefundListResponse> {
    return this.refundsService.listAdminRefunds(query);
  }

  @Get(':refundId')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  getRefund(@Param('refundId') refundId: string): Promise<RefundDetail> {
    return this.refundsService.getAdminRefund(refundId);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_FINANCE_PREPARE')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  createRefund(
    @CurrentAuth() auth: AuthenticatedContext,
    @Body() dto: CreateRefundDto,
  ): Promise<RefundDetail> {
    return this.refundsService.createRefundRequest(auth.user.id, 'ADMIN', dto);
  }

  @Post(':refundId/approve')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_FINANCE_APPROVE')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  approveRefund(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('refundId') refundId: string,
    @Body() dto: ApproveRefundDto,
  ): Promise<RefundDetail> {
    return this.refundsService.approveRefund(auth.user.id, refundId, dto);
  }

  @Post(':refundId/reject')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_FINANCE_APPROVE')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  rejectRefund(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('refundId') refundId: string,
    @Body() dto: RejectRefundDto,
  ): Promise<RefundDetail> {
    return this.refundsService.rejectRefund(auth.user.id, refundId, dto);
  }

  @Post(':refundId/authorize')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_FINANCE_APPROVE')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  authorizeRefund(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('refundId') refundId: string,
    @Body() dto: AuthorizeRefundDto,
  ): Promise<RefundDetail> {
    return this.refundsService.authorizeRefund(auth.user.id, refundId, dto);
  }

  @Post(':refundId/simulate-execution')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_FINANCE_APPROVE')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  simulateExecution(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('refundId') refundId: string,
    @Body() dto: ExecuteSimulationRefundDto,
  ): Promise<RefundDetail> {
    return this.refundsService.executeSimulationRefund(auth.user.id, refundId, dto);
  }

  @Post('simulation-callback')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_FINANCE_RECONCILE')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  processCallback(
    @CurrentAuth() auth: AuthenticatedContext,
    @Body() dto: ProcessRefundCallbackDto,
  ): Promise<{ deduplicated: boolean; refund: RefundDetail }> {
    return this.refundsService.processProviderCallback(auth.user.id, dto);
  }
}

import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { DisputeDetail, DisputeEvidenceSummary } from '@revendo/contracts';
import { CsrfGuard } from '../auth/csrf.guard';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import type { AuthenticatedContext } from '../auth/session.service';
import { RequireCapabilities } from '../authorization/capabilities.decorator';
import { CapabilitiesGuard } from '../authorization/capabilities.guard';
import { CurrentAuth } from '../authorization/current-auth.decorator';
import { CreateDisputeDto, SubmitDisputeEvidenceDto } from './disputes.dto';
import { DisputesService } from './disputes.service';

@Controller()
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
@RequireCapabilities('BUYER')
export class BuyerDisputesController {
  constructor(private readonly disputesService: DisputesService) {}

  @Post('returns/:returnId/disputes')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  openReturnDispute(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('returnId') returnId: string,
    @Body() dto: CreateDisputeDto,
  ): Promise<DisputeDetail> {
    return this.disputesService.openReturnDispute(auth.user.id, returnId, dto);
  }

  @Post('orders/:orderId/disputes')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  openOrderDispute(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('orderId') orderId: string,
    @Body() dto: CreateDisputeDto,
  ): Promise<DisputeDetail> {
    return this.disputesService.openOrderDispute(auth.user.id, orderId, dto);
  }

  @Get('orders/:orderId/disputes')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  listOrderDisputes(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('orderId') orderId: string,
  ): Promise<DisputeDetail[]> {
    return this.disputesService.listBuyerOrderDisputes(auth.user.id, orderId);
  }

  @Get('disputes/:disputeId')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  getDispute(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('disputeId') disputeId: string,
  ): Promise<DisputeDetail> {
    return this.disputesService.getBuyerDispute(auth.user.id, disputeId);
  }

  @Post('disputes/:disputeId/evidence')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  submitEvidence(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('disputeId') disputeId: string,
    @Body() dto: SubmitDisputeEvidenceDto,
  ): Promise<DisputeEvidenceSummary> {
    return this.disputesService.submitEvidence(auth.user.id, 'BUYER', disputeId, dto);
  }
}

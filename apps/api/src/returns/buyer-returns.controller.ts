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
import type {
  ReturnEligibilityResponse,
  ReturnEvidenceSummary,
  ReturnRequestDetail,
} from '@revendo/contracts';
import { CsrfGuard } from '../auth/csrf.guard';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import type { AuthenticatedContext } from '../auth/session.service';
import { RequireCapabilities } from '../authorization/capabilities.decorator';
import { CapabilitiesGuard } from '../authorization/capabilities.guard';
import { CurrentAuth } from '../authorization/current-auth.decorator';
import {
  CreateReturnRequestDto,
  DispatchReturnDto,
  SubmitReturnEvidenceDto,
  WithdrawReturnDto,
} from './returns.dto';
import { ReturnsService } from './returns.service';

@Controller()
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
@RequireCapabilities('BUYER')
export class BuyerReturnsController {
  constructor(private readonly returnsService: ReturnsService) {}

  @Get('orders/:orderId/returns/eligibility')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  getEligibility(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('orderId') orderId: string,
  ): Promise<ReturnEligibilityResponse> {
    return this.returnsService.getBuyerEligibility(auth.user.id, orderId);
  }

  @Get('orders/:orderId/returns')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  listOrderReturns(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('orderId') orderId: string,
  ): Promise<ReturnRequestDetail[]> {
    return this.returnsService.listBuyerOrderReturns(auth.user.id, orderId);
  }

  @Post('orders/:orderId/returns')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  createReturn(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('orderId') orderId: string,
    @Body() dto: CreateReturnRequestDto,
  ): Promise<ReturnRequestDetail> {
    return this.returnsService.createReturnRequest(auth.user.id, orderId, dto);
  }

  @Get('returns/:returnId')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  getReturn(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('returnId') returnId: string,
  ): Promise<ReturnRequestDetail> {
    return this.returnsService.getBuyerReturn(auth.user.id, returnId);
  }

  @Post('returns/:returnId/withdraw')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  withdrawReturn(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('returnId') returnId: string,
    @Body() dto: WithdrawReturnDto,
  ): Promise<ReturnRequestDetail> {
    return this.returnsService.withdrawBuyerReturn(auth.user.id, returnId, dto);
  }

  @Post('returns/:returnId/dispatch')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  dispatchReturn(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('returnId') returnId: string,
    @Body() dto: DispatchReturnDto,
  ): Promise<ReturnRequestDetail> {
    return this.returnsService.dispatchBuyerReturn(auth.user.id, returnId, dto);
  }

  @Post('returns/:returnId/evidence')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  submitEvidence(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('returnId') returnId: string,
    @Body() dto: SubmitReturnEvidenceDto,
  ): Promise<ReturnEvidenceSummary> {
    return this.returnsService.submitReturnEvidence(auth.user.id, 'BUYER', returnId, dto);
  }

  @Get('returns/:returnId/evidence/:evidenceId')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  getEvidence(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('returnId') returnId: string,
    @Param('evidenceId') evidenceId: string,
  ): Promise<ReturnEvidenceSummary> {
    return this.returnsService.getAuthorizedReturnEvidence(
      auth.user.id,
      'BUYER',
      returnId,
      evidenceId,
    );
  }
}

import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { RefundDetail } from '@revendo/contracts';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import type { AuthenticatedContext } from '../auth/session.service';
import { RequireCapabilities } from '../authorization/capabilities.decorator';
import { CapabilitiesGuard } from '../authorization/capabilities.guard';
import { CurrentAuth } from '../authorization/current-auth.decorator';
import { RefundsService } from './refunds.service';

@Controller()
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
@RequireCapabilities('BUYER')
export class RefundsController {
  constructor(private readonly refundsService: RefundsService) {}

  @Get('refunds/:refundId')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  getBuyerRefund(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('refundId') refundId: string,
  ): Promise<RefundDetail> {
    return this.refundsService.getBuyerRefund(auth.user.id, refundId);
  }

  @Get('orders/:orderId/refunds')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  listOrderRefunds(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('orderId') orderId: string,
  ): Promise<RefundDetail[]> {
    return this.refundsService.listBuyerOrderRefunds(auth.user.id, orderId);
  }
}

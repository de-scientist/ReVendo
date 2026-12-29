import {
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type {
  BuyerPaymentHistoryResponse,
  CheckoutGroupPaymentStatusResponse,
  InitiatePaymentResponse,
  PaymentAttemptSummary,
  PaymentIntentSummary,
} from '@revendo/contracts';
import type { Request } from 'express';
import { CsrfGuard } from '../auth/csrf.guard';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import type { AuthenticatedContext } from '../auth/session.service';
import { RequireCapabilities } from '../authorization/capabilities.decorator';
import { CapabilitiesGuard } from '../authorization/capabilities.guard';
import { CurrentAuth } from '../authorization/current-auth.decorator';
import { PaymentsService } from './payments.service';

@Controller()
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
@RequireCapabilities('BUYER')
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post('payments/intents')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  initiatePayment(
    @CurrentAuth() auth: AuthenticatedContext,
    @Req() req: Request,
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<InitiatePaymentResponse> {
    return this.paymentsService.initiatePayment(auth.user.id, req.body, idempotencyKey, {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  @Get('payments/history')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  listBuyerPaymentHistory(
    @CurrentAuth() auth: AuthenticatedContext,
    @Req() req: Request,
  ): Promise<BuyerPaymentHistoryResponse> {
    return this.paymentsService.listBuyerPaymentHistory(auth.user.id, req.query);
  }

  @Get('payments/intents/:paymentIntentId')
  @RequireCapabilities('BUYER', 'ADMIN')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  getPaymentIntent(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('paymentIntentId') paymentIntentId: string,
  ): Promise<PaymentIntentSummary> {
    const isAdmin = auth.user.role === 'ADMIN';
    return this.paymentsService.getPaymentIntentForBuyer(auth.user.id, paymentIntentId, isAdmin);
  }

  @Get('payments/intents/:paymentIntentId/attempts')
  @RequireCapabilities('BUYER', 'ADMIN')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  getPaymentAttempts(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('paymentIntentId') paymentIntentId: string,
  ): Promise<PaymentAttemptSummary[]> {
    const isAdmin = auth.user.role === 'ADMIN';
    return this.paymentsService.getPaymentAttemptsForBuyer(auth.user.id, paymentIntentId, isAdmin);
  }

  @Get('orders/groups/:checkoutGroupId/payment')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  getCheckoutGroupPaymentStatus(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('checkoutGroupId') checkoutGroupId: string,
  ): Promise<CheckoutGroupPaymentStatusResponse> {
    return this.paymentsService.getCheckoutGroupPaymentStatus(auth.user.id, checkoutGroupId);
  }
}

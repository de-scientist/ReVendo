import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type {
  AdminPaymentDetailResponse,
  AdminPaymentIntentListResponse,
  AdminReconciliationListResponse,
  AdminReconciliationRecord,
} from '@revendo/contracts';
import type { Request } from 'express';
import { CsrfGuard } from '../auth/csrf.guard';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import type { AuthenticatedContext } from '../auth/session.service';
import { RequireAdminPermissions } from '../authorization/admin-permissions.decorator';
import { RequireCapabilities } from '../authorization/capabilities.decorator';
import { CapabilitiesGuard } from '../authorization/capabilities.guard';
import { CurrentAuth } from '../authorization/current-auth.decorator';
import { PaymentReconciliationService } from './payment-reconciliation.service';

@Controller('admin/payments')
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
@RequireCapabilities('ADMIN')
@RequireAdminPermissions('ADMIN_FINANCE_READ')
export class AdminPaymentsController {
  constructor(private readonly reconciliationService: PaymentReconciliationService) {}

  @Get()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  listAdminPayments(@Req() req: Request): Promise<AdminPaymentIntentListResponse> {
    return this.reconciliationService.listAdminPayments(req.query);
  }

  @Get('reconciliations')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  listReconciliations(@Req() req: Request): Promise<AdminReconciliationListResponse> {
    return this.reconciliationService.listReconciliations(req.query);
  }

  @Get(':paymentIntentId')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  getAdminPaymentDetail(
    @Param('paymentIntentId') paymentIntentId: string,
  ): Promise<AdminPaymentDetailResponse> {
    return this.reconciliationService.getAdminPaymentDetail(paymentIntentId);
  }

  @Post('reconciliations/:recordId/resolve')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_FINANCE_RECONCILE')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  resolveReconciliation(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('recordId') recordId: string,
    @Req() req: Request,
  ): Promise<AdminReconciliationRecord> {
    return this.reconciliationService.resolveReconciliation(auth.user.id, recordId, req.body, {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  @Post('attempts/:paymentAttemptId/verify-bank')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_FINANCE_RECONCILE')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  verifyBankTransfer(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('paymentAttemptId') paymentAttemptId: string,
    @Req() req: Request,
  ) {
    return this.reconciliationService.verifyBankTransfer(
      auth.user.id,
      paymentAttemptId,
      req.body,
      {
        ip: req.ip,
        userAgent: req.headers['user-agent'],
      },
    );
  }

  @Post('attempts/:paymentAttemptId/query')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_FINANCE_RECONCILE')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  queryAttemptStatus(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('paymentAttemptId') paymentAttemptId: string,
    @Req() req: Request,
  ) {
    return this.reconciliationService.queryAttemptStatus(auth.user.id, paymentAttemptId, {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  @Post('paybill/intake')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_FINANCE_RECONCILE')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  ingestPaybillReconciliation(
    @CurrentAuth() auth: AuthenticatedContext,
    @Req() req: Request,
  ) {
    return this.reconciliationService.ingestPaybillReconciliation(auth.user.id, req.body, {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }
}

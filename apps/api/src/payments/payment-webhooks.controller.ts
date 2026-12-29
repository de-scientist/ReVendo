import {
  BadRequestException,
  Controller,
  ForbiddenException,
  HttpCode,
  HttpStatus,
  Post,
  Req,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { MpesaStkCallbackBodySchema } from '@revendo/contracts';
import type { Request } from 'express';
import { MpesaDarajaSandboxProvider } from './adapters/mpesa-daraja-sandbox.provider';
import { PaymentConfigService } from './payment-config.service';
import { PaymentEventProcessorService } from './payment-event-processor.service';

/**
 * Provider webhook intake.
 * - No browser session or CSRF cookie required.
 * - Protected by rate limiting, payload size limit (64kb), strict schema validation,
 *   environment gate, persist-first PaymentEvent, and provider corroboration.
 */
@Controller('payments/webhooks')
export class PaymentWebhooksController {
  constructor(
    private readonly paymentConfig: PaymentConfigService,
    private readonly darajaSandbox: MpesaDarajaSandboxProvider,
    private readonly eventProcessor: PaymentEventProcessorService,
  ) {}

  @Post('mpesa')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  async receiveMpesaCallback(@Req() req: Request) {
    const env = this.paymentConfig.getActiveEnvironment();
    if (env === 'PRODUCTION') {
      throw new ForbiddenException('Production M-Pesa webhook intake is not authorized.');
    }

    const parsed = MpesaStkCallbackBodySchema.safeParse(req.body);
    if (!parsed.success) {
      throw new BadRequestException('Invalid M-Pesa STK callback payload');
    }

    const normalized = await this.darajaSandbox.processProviderEvent({
      environment: env,
      rawBody: parsed.data,
    });

    const result = await this.eventProcessor.ingestAndProcessEvent(normalized, env, {
      corroborateWithProvider: env === 'SANDBOX' && this.darajaSandbox.hasCredentials(),
    });

    return {
      ResultCode: 0,
      ResultDesc: 'Accepted',
      paymentEventId: result.paymentEventId,
      processingStatus: result.processingStatus,
      duplicate: result.duplicate,
    };
  }
}

import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { EmailDeliveryResult, EmailMessage, EmailTransport } from './email.types';

/**
 * In-memory email transport for automated unit and integration tests.
 * Captures messages without network I/O or logging raw secrets/tokens.
 */
@Injectable()
export class TestEmailAdapter implements EmailTransport {
  private readonly outbox: EmailMessage[] = [];

  async send(message: EmailMessage): Promise<EmailDeliveryResult> {
    this.outbox.push(message);
    return {
      accepted: true,
      provider: 'test',
      messageId: `test-${randomUUID()}`,
    };
  }

  getOutbox(): readonly EmailMessage[] {
    return this.outbox;
  }

  clear(): void {
    this.outbox.length = 0;
  }
}

/**
 * Development-only adapter.
 * Never logs raw tokens, passwords, or full verification links, and never claims
 * external delivery occurred when no mail server is configured.
 */
@Injectable()
export class DevelopmentEmailAdapter implements EmailTransport {
  private readonly logger = new Logger('DevelopmentEmailAdapter');

  constructor(private readonly nodeEnv: string) {}

  async send(message: EmailMessage): Promise<EmailDeliveryResult> {
    if (this.nodeEnv !== 'development') {
      throw new Error('DevelopmentEmailAdapter is strictly restricted to NODE_ENV=development');
    }
    const domain = message.to.split('@')[1] ?? 'unknown';
    this.logger.log(
      `[DevEmail] Suppressed external send to *@${domain} (subject="${message.subject}") — no external provider configured`,
    );
    return {
      accepted: false,
      provider: 'development-noop',
      detail: 'Development adapter does not transmit external email',
    };
  }
}

/**
 * Placeholder SMTP/production adapter until real provider credentials and transport are configured.
 * Explicitly reports accepted=false rather than simulating delivery.
 */
@Injectable()
export class UnconfiguredSmtpEmailAdapter implements EmailTransport {
  private readonly logger = new Logger('SmtpEmailAdapter');

  async send(message: EmailMessage): Promise<EmailDeliveryResult> {
    const domain = message.to.split('@')[1] ?? 'unknown';
    this.logger.warn(
      `Email delivery skipped for *@${domain} (subject="${message.subject}"): production email provider is not configured`,
    );
    return {
      accepted: false,
      provider: 'smtp-unconfigured',
      detail: 'Production email provider is not configured',
    };
  }
}

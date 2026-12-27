import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_ENV } from '../config/app-config.module';
import type { AppEnv } from '../config/env';
import { EMAIL_TRANSPORT, EmailDeliveryResult } from './email.types';
import type { EmailTransport } from './email.types';

export interface SendVerificationEmailInput {
  to: string;
  displayName: string;
  verificationUrl: string;
  expiresAt: Date;
}

export interface SendPasswordResetEmailInput {
  to: string;
  displayName: string;
  resetUrl: string;
  expiresAt: Date;
}

@Injectable()
export class EmailService {
  private readonly logger = new Logger('EmailService');

  constructor(
    @Inject(EMAIL_TRANSPORT) private readonly transport: EmailTransport,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  async sendVerificationEmail(input: SendVerificationEmailInput): Promise<EmailDeliveryResult> {
    const safeName = input.displayName.replace(/[\r\n<>]/g, '').trim() || 'there';
    const expiresIso = input.expiresAt.toISOString();

    const text = [
      `Hello ${safeName},`,
      '',
      'Verify your ReVendo account email address by opening the link below:',
      input.verificationUrl,
      '',
      `This link expires at ${expiresIso} (UTC) and can only be used once.`,
      'If you did not create a ReVendo account, you can safely ignore this message.',
    ].join('\n');

    const html = [
      `<p>Hello ${escapeHtml(safeName)},</p>`,
      '<p>Verify your ReVendo account email address using the link below:</p>',
      `<p><a href="${escapeHtml(input.verificationUrl)}">Verify my email</a></p>`,
      `<p>This link expires at ${escapeHtml(expiresIso)} (UTC) and can only be used once.</p>`,
      '<p>If you did not create a ReVendo account, you can safely ignore this message.</p>',
    ].join('\n');

    const result = await this.transport.send({
      to: input.to,
      from: this.env.EMAIL_FROM,
      subject: 'Verify your ReVendo account email',
      text,
      html,
    });

    if (!result.accepted) {
      this.logger.warn(`Verification email not accepted by provider=${result.provider}`);
    }

    return result;
  }

  async sendPasswordResetEmail(input: SendPasswordResetEmailInput): Promise<EmailDeliveryResult> {
    const safeName = input.displayName.replace(/[\r\n<>]/g, '').trim() || 'there';
    const expiresIso = input.expiresAt.toISOString();

    const text = [
      `Hello ${safeName},`,
      '',
      'We received a request to reset your ReVendo account password. Open the link below to set a new password:',
      input.resetUrl,
      '',
      `This link expires at ${expiresIso} (UTC) and can only be used once.`,
      'If you did not request a password reset, you can safely ignore this message.',
    ].join('\n');

    const html = [
      `<p>Hello ${escapeHtml(safeName)},</p>`,
      '<p>We received a request to reset your ReVendo account password. Use the link below to set a new password:</p>',
      `<p><a href="${escapeHtml(input.resetUrl)}">Reset my password</a></p>`,
      `<p>This link expires at ${escapeHtml(expiresIso)} (UTC) and can only be used once.</p>`,
      '<p>If you did not request a password reset, you can safely ignore this message.</p>',
    ].join('\n');

    const result = await this.transport.send({
      to: input.to,
      from: this.env.EMAIL_FROM,
      subject: 'Reset your ReVendo account password',
      text,
      html,
    });

    if (!result.accepted) {
      this.logger.warn(`Password reset email not accepted by provider=${result.provider}`);
    }

    return result;
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

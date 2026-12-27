import { loadEnv } from '../config/env';
import {
  DevelopmentEmailAdapter,
  TestEmailAdapter,
  UnconfiguredSmtpEmailAdapter,
} from './email.adapters';
import { EmailService } from './email.service';

describe('EmailService & Adapters', () => {
  const env = loadEnv({
    DATABASE_URL: 'postgresql://revendo:revendo_local_only@localhost:5432/revendo',
    SESSION_SECRET: 's'.repeat(32),
    NODE_ENV: 'test',
  } as NodeJS.ProcessEnv);

  it('captures verification email in TestEmailAdapter', async () => {
    const adapter = new TestEmailAdapter();
    const service = new EmailService(adapter, env);
    const expiresAt = new Date(Date.now() + 3_600_000);

    const result = await service.sendVerificationEmail({
      to: 'buyer@revendo.co.ke',
      displayName: 'Amina <script>',
      verificationUrl: 'http://localhost:3000/verify-email?token=secret-token',
      expiresAt,
    });

    expect(result.accepted).toBe(true);
    expect(result.provider).toBe('test');
    expect(adapter.getOutbox()).toHaveLength(1);
    expect(adapter.getOutbox()[0].to).toBe('buyer@revendo.co.ke');
    expect(adapter.getOutbox()[0].text).toContain('secret-token');
  });

  it('captures password reset email in TestEmailAdapter and escapes HTML', async () => {
    const adapter = new TestEmailAdapter();
    const service = new EmailService(adapter, env);
    const expiresAt = new Date(Date.now() + 1_800_000);

    const result = await service.sendPasswordResetEmail({
      to: 'buyer@revendo.co.ke',
      displayName: 'Amina <script>',
      resetUrl: 'http://localhost:3000/reset-password?token=reset-secret-token',
      expiresAt,
    });

    expect(result.accepted).toBe(true);
    expect(result.provider).toBe('test');
    expect(adapter.getOutbox()).toHaveLength(1);
    expect(adapter.getOutbox()[0].subject).toContain('Reset');
    expect(adapter.getOutbox()[0].text).toContain('reset-secret-token');
    expect(adapter.getOutbox()[0].html).not.toContain('<script>');
  });

  it('restricts DevelopmentEmailAdapter to development and does not claim external delivery', async () => {
    const blocked = new DevelopmentEmailAdapter('production');
    await expect(
      blocked.send({
        to: 'a@b.co.ke',
        from: 'no-reply@revendo.local',
        subject: 'Verify',
        text: 'hi',
        html: '<p>hi</p>',
      }),
    ).rejects.toThrow(/NODE_ENV=development/);

    const dev = new DevelopmentEmailAdapter('development');
    const result = await dev.send({
      to: 'a@b.co.ke',
      from: 'no-reply@revendo.local',
      subject: 'Verify',
      text: 'token=raw-secret-123',
      html: '<p>token=raw-secret-123</p>',
    });
    expect(result.accepted).toBe(false);
    expect(result.provider).toBe('development-noop');
  });

  it('reports accepted=false for unconfigured SMTP adapter', async () => {
    const smtp = new UnconfiguredSmtpEmailAdapter();
    const result = await smtp.send({
      to: 'a@b.co.ke',
      from: 'no-reply@revendo.local',
      subject: 'Verify',
      text: 'hi',
      html: '<p>hi</p>',
    });
    expect(result.accepted).toBe(false);
    expect(result.provider).toBe('smtp-unconfigured');
  });
});

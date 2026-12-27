import { Module } from '@nestjs/common';
import { APP_ENV } from '../config/app-config.module';
import { AppEnv, resolveEmailProvider } from '../config/env';
import {
  DevelopmentEmailAdapter,
  TestEmailAdapter,
  UnconfiguredSmtpEmailAdapter,
} from './email.adapters';
import { EmailService } from './email.service';
import { EMAIL_TRANSPORT, EmailTransport } from './email.types';

@Module({
  providers: [
    TestEmailAdapter,
    EmailService,
    {
      provide: EMAIL_TRANSPORT,
      inject: [APP_ENV, TestEmailAdapter],
      useFactory: (env: AppEnv, testAdapter: TestEmailAdapter): EmailTransport => {
        const mode = resolveEmailProvider(env);
        if (mode === 'test') {
          return testAdapter;
        }
        if (mode === 'development') {
          return new DevelopmentEmailAdapter(env.NODE_ENV);
        }
        return new UnconfiguredSmtpEmailAdapter();
      },
    },
  ],
  exports: [EmailService, EMAIL_TRANSPORT, TestEmailAdapter],
})
export class EmailModule {}

import { INestApplication, ValidationPipe } from '@nestjs/common';
import express from 'express';
import helmet from 'helmet';
import { AllExceptionsFilter } from './common/filters/http-exception.filter';
import { correlationMiddleware } from './common/logging/correlation.context';
import { AppEnv, resolveCorsOrigins } from './config/env';

/**
 * Shared HTTP pipeline configuration used by both runtime bootstrap and integration tests.
 */
export function configureHttpApp(app: INestApplication, env: AppEnv): void {
  if (env.NODE_ENV === 'production') {
    const httpAdapter = app.getHttpAdapter();
    const instance = httpAdapter?.getInstance?.() as { set?: (key: string, val: unknown) => void } | undefined;
    instance?.set?.('trust proxy', 1);
  }
  app.setGlobalPrefix('api/v1');
  app.enableShutdownHooks();
  app.use(correlationMiddleware);
  app.use(
    '/api/v1/media/uploads',
    express.raw({
      type: ['image/jpeg', 'image/png', 'image/webp', 'application/octet-stream'],
      limit: env.MEDIA_MAX_FILE_SIZE_BYTES,
    }),
  );
  app.use('/api/v1/payments/webhooks/mpesa', express.json({ limit: '64kb' }));
  app.use(express.json({ limit: '256kb' }));
  app.use(helmet());
  app.enableCors({
    origin: resolveCorsOrigins(env),
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'X-CSRF-Token',
      'X-Upload-Token',
      'Idempotency-Key',
      'X-Correlation-Id',
      'X-Request-Id',
    ],
  });
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());
}

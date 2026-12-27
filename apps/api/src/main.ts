import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureHttpApp } from './app.setup';
import { loadEnv, resolveCorsOrigins } from './config/env';

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  const env = loadEnv();
  logger.log(`Starting revendo-api (NODE_ENV=${env.NODE_ENV})`);
  logger.debug(
    `Config: ${JSON.stringify({
      port: env.API_PORT,
      webOrigin: env.WEB_ORIGIN,
      cors: resolveCorsOrigins(env),
      logLevel: env.LOG_LEVEL,
      payments: { enabled: env.PAYMENTS_ENABLED, live: env.PAYMENTS_LIVE_ENABLED, payouts: env.PAYOUTS_ENABLED },
    })}`,
  );

  const app = await NestFactory.create(AppModule, { bufferLogs: true, logger: ['log', 'error', 'warn'] });
  configureHttpApp(app, env);
  await app.listen(env.API_PORT, '0.0.0.0');
  logger.log(`Listening on port ${env.API_PORT}`);
}

// Only auto-boot when executed directly (importable for tests).
if (require.main === module) {
  void bootstrap();
}

export { bootstrap };

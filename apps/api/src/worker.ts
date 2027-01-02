import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { logStructured } from './common/logging/structured-logger';
import { loadEnv, resolveRedisRequired, resolveWorkersEnabled } from './config/env';

/**
 * Dedicated standalone background worker entrypoint (`PROCESS_ROLE=worker`).
 * Runs BullMQ workers, OutboxDispatcherService, ReconciliationOrchestratorService,
 * and SlaMonitorService without binding an HTTP listener.
 */
async function bootstrapWorker() {
  const logger = new Logger('WorkerBootstrap');
  process.env.PROCESS_ROLE = process.env.PROCESS_ROLE || 'worker';
  if (process.env.WORKERS_ENABLED === undefined) {
    process.env.WORKERS_ENABLED = 'true';
  }
  const env = loadEnv();

  logStructured(logger, 'info', {
    event: 'worker.process.starting',
    module: 'WorkerBootstrap',
    processRole: env.PROCESS_ROLE,
    workersEnabled: resolveWorkersEnabled(env),
    redisRequired: resolveRedisRequired(env),
  });

  const app = await NestFactory.createApplicationContext(AppModule, {
    bufferLogs: true,
    logger: ['log', 'error', 'warn'],
  });
  app.enableShutdownHooks();

  const shutdown = async (signal: string) => {
    logStructured(logger, 'info', {
      event: 'worker.process.stopping',
      module: 'WorkerBootstrap',
      signal,
    });
    await app.close();
    process.exit(0);
  };

  process.once('SIGTERM', () => void shutdown('SIGTERM'));
  process.once('SIGINT', () => void shutdown('SIGINT'));
}

if (require.main === module) {
  void bootstrapWorker();
}

export { bootstrapWorker };

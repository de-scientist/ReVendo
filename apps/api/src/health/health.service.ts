import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type { HealthResponse, ReadinessResponse } from '@revendo/contracts';
import { APP_ENV } from '../config/app-config.module';
import { type AppEnv, resolveRedisRequired } from '../config/env';
import { PrismaService, sanitizeDatabaseError } from '../database/prisma.service';
import { QueueService } from '../queue/queue.service';
import { RedisService } from '../queue/redis.service';

const VERSION = '0.1.0';

export interface ReadinessCheckResult {
  ready: boolean;
  body: ReadinessResponse;
}

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly redisService?: RedisService,
    @Optional() private readonly queueService?: QueueService,
    @Optional() @Inject(APP_ENV) private readonly env?: AppEnv,
  ) {}

  getLiveness(): HealthResponse {
    return {
      status: 'ok',
      service: 'revendo-api',
      version: VERSION,
      timestamp: new Date().toISOString(),
    };
  }

  async getReadiness(): Promise<ReadinessCheckResult> {
    const timestamp = new Date().toISOString();
    let databaseOk = false;

    try {
      await this.prisma.$queryRaw`SELECT 1`;
      databaseOk = true;
    } catch (error) {
      const safeMessage = sanitizeDatabaseError(error);
      this.logger.warn(`Database readiness check failed: ${safeMessage}`);
    }

    if (!this.redisService) {
      return {
        ready: databaseOk,
        body: {
          status: databaseOk ? 'ok' : 'error',
          service: 'revendo-api',
          version: VERSION,
          timestamp,
          checks: {
            application: 'ok',
            database: databaseOk ? 'ok' : 'error',
          },
        },
      };
    }

    const redisPing = await this.redisService.ping();
    const redisRequired = this.env ? resolveRedisRequired(this.env) : false;
    const queuesStatus =
      redisPing.status === 'ok' && this.queueService?.isInitialized()
        ? 'ok'
        : redisPing.status === 'unconfigured'
          ? 'unconfigured'
          : 'error';

    const ready = databaseOk && (!redisRequired || redisPing.status === 'ok');

    return {
      ready,
      body: {
        status: ready ? 'ok' : 'error',
        service: 'revendo-api',
        version: VERSION,
        timestamp,
        checks: {
          application: 'ok',
          database: databaseOk ? 'ok' : 'error',
          redis: redisPing.status,
          queues: queuesStatus,
        },
      },
    };
  }
}

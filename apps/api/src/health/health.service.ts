import { Injectable, Logger } from '@nestjs/common';
import type { HealthResponse, ReadinessResponse } from '@revendo/contracts';
import { PrismaService, sanitizeDatabaseError } from '../database/prisma.service';

const VERSION = '0.1.0';

export interface ReadinessCheckResult {
  ready: boolean;
  body: ReadinessResponse;
}

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(private readonly prisma: PrismaService) {}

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

    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return {
        ready: true,
        body: {
          status: 'ok',
          service: 'revendo-api',
          version: VERSION,
          timestamp,
          checks: {
            application: 'ok',
            database: 'ok',
          },
        },
      };
    } catch (error) {
      const safeMessage = sanitizeDatabaseError(error);
      this.logger.warn(`Database readiness check failed: ${safeMessage}`);
      return {
        ready: false,
        body: {
          status: 'error',
          service: 'revendo-api',
          version: VERSION,
          timestamp,
          checks: {
            application: 'ok',
            database: 'error',
          },
        },
      };
    }
  }
}

import { HttpStatus, Logger } from '@nestjs/common';
import type { Response } from 'express';
import type { PrismaService } from '../database/prisma.service';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';

function createMockPrisma(queryImpl: () => Promise<unknown>): PrismaService {
  return {
    $queryRaw: jest.fn(queryImpl),
  } as unknown as PrismaService;
}

function createMockResponse(): { status: jest.Mock } & Partial<Response> {
  return {
    status: jest.fn().mockReturnThis(),
  };
}

describe('HealthController + HealthService', () => {
  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('preserves the /health liveness envelope', () => {
    const prisma = createMockPrisma(async () => [{ '?column?': 1 }]);
    const controller = new HealthController(new HealthService(prisma));

    const body = controller.getHealth();
    expect(body.status).toBe('ok');
    expect(body.service).toBe('revendo-api');
    expect(typeof body.version).toBe('string');
    expect(Number.isNaN(Date.parse(body.timestamp))).toBe(false);
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it('keeps /health/live independent of database availability', () => {
    const prisma = createMockPrisma(async () => {
      throw new Error('DB down');
    });
    const controller = new HealthController(new HealthService(prisma));

    const body = controller.getLiveness();
    expect(body.status).toBe('ok');
    expect(body.service).toBe('revendo-api');
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it('reports readiness as healthy (200) when PostgreSQL query succeeds', async () => {
    const prisma = createMockPrisma(async () => [{ '?column?': 1 }]);
    const controller = new HealthController(new HealthService(prisma));
    const res = createMockResponse();

    const body = await controller.getReadiness(res as unknown as Response);

    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    expect(res.status).toHaveBeenCalledWith(HttpStatus.OK);
    expect(body).toEqual({
      status: 'ok',
      service: 'revendo-api',
      version: '0.1.0',
      timestamp: expect.any(String),
      checks: {
        application: 'ok',
        database: 'ok',
      },
    });
  });

  it('reports readiness as unhealthy (503) when PostgreSQL is unavailable without leaking secrets', async () => {
    const prisma = createMockPrisma(async () => {
      throw new Error('Connection failed for postgresql://revendo:secret_pw@db.internal:5432/revendo');
    });
    const controller = new HealthController(new HealthService(prisma));
    const res = createMockResponse();

    const body = await controller.getReadiness(res as unknown as Response);

    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    expect(res.status).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
    expect(body).toEqual({
      status: 'error',
      service: 'revendo-api',
      version: '0.1.0',
      timestamp: expect.any(String),
      checks: {
        application: 'ok',
        database: 'error',
      },
    });

    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain('secret_pw');
    expect(serialized).not.toContain('db.internal');
    expect(serialized).not.toContain('postgresql://');
  });

  it('reports readiness as unhealthy (503) when Redis is required and unavailable without leaking Redis credentials', async () => {
    const prisma = createMockPrisma(async () => [{ '?column?': 1 }]);
    const redisService = {
      ping: jest.fn(async () => ({
        status: 'error' as const,
        error: 'Connection failed to redis://:super_secret@redis.internal:6379',
      })),
    };
    const queueService = { isInitialized: jest.fn(() => false) };
    const env = { NODE_ENV: 'production', REDIS_REQUIRED: true };

    const controller = new HealthController(
      new HealthService(prisma, redisService as never, queueService as never, env as never),
    );
    const res = createMockResponse();

    const body = await controller.getReadiness(res as unknown as Response);

    expect(res.status).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
    expect(body.status).toBe('error');
    expect(body.checks).toEqual({
      application: 'ok',
      database: 'ok',
      redis: 'error',
      queues: 'error',
    });
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain('super_secret');
    expect(serialized).not.toContain('redis.internal');
  });
});

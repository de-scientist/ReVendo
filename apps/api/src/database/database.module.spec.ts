import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { HealthService } from '../health/health.service';
import { DatabaseModule } from './database.module';
import { PrismaService } from './prisma.service';

describe('DatabaseModule', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('provides a single shared PrismaService instance across AppModule and triggers lifecycle hooks', async () => {
    process.env.NODE_ENV = process.env.NODE_ENV ?? 'test';
    process.env.DATABASE_URL =
      process.env.DATABASE_URL ?? 'postgresql://revendo:revendo@localhost:5432/revendo_test';
    process.env.SESSION_SECRET =
      process.env.SESSION_SECRET ?? 'unit-test-session-secret-32-chars!!';

    const connectSpy = jest.spyOn(PrismaService.prototype, '$connect').mockResolvedValue(undefined);
    const disconnectSpy = jest.spyOn(PrismaService.prototype, '$disconnect').mockResolvedValue(undefined);
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);

    const app = await NestFactory.createApplicationContext(AppModule, { logger: false });

    const fromRoot = app.get(PrismaService);
    const fromDatabaseModule = app.select(DatabaseModule).get(PrismaService);
    const healthService = app.get(HealthService);

    expect(fromRoot).toBeDefined();
    expect(typeof fromRoot.$connect).toBe('function');
    expect(fromDatabaseModule).toBe(fromRoot);
    expect((healthService as unknown as { prisma: PrismaService }).prisma).toBe(fromRoot);
    expect(connectSpy).toHaveBeenCalledTimes(1);

    await app.close();

    expect(disconnectSpy).toHaveBeenCalledTimes(1);
  });
});

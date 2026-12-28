import 'reflect-metadata';
import net from 'node:net';
import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/database/prisma.service';

interface TcpProxy {
  port: number;
  start: () => Promise<void>;
  stop: () => Promise<void>;
}

function createTcpProxy(targetHost: string, targetPort: number): TcpProxy {
  const activeSockets = new Set<net.Socket>();
  let boundPort = 0;

  const createServer = () =>
    net.createServer((clientSocket) => {
      const upstreamSocket = net.connect(targetPort, targetHost);
      activeSockets.add(clientSocket);
      activeSockets.add(upstreamSocket);

      clientSocket.pipe(upstreamSocket);
      upstreamSocket.pipe(clientSocket);

      const cleanup = () => {
        activeSockets.delete(clientSocket);
        activeSockets.delete(upstreamSocket);
        clientSocket.destroy();
        upstreamSocket.destroy();
      };

      clientSocket.on('error', cleanup);
      upstreamSocket.on('error', cleanup);
      clientSocket.on('close', cleanup);
      upstreamSocket.on('close', cleanup);
    });

  let server = createServer();

  return {
    get port() {
      return boundPort;
    },
    start: () =>
      new Promise<void>((resolve, reject) => {
        server = createServer();
        server.once('error', reject);
        server.listen(boundPort, '127.0.0.1', () => {
          server.removeListener('error', reject);
          const addr = server.address();
          if (addr && typeof addr === 'object') {
            boundPort = addr.port;
          }
          resolve();
        });
      }),
    stop: () =>
      new Promise<void>((resolve) => {
        for (const socket of activeSockets) {
          socket.destroy();
        }
        activeSockets.clear();
        server.close(() => resolve());
      }),
  };
}

function requireDatabaseUrl(): URL {
  const raw = process.env.DATABASE_URL;
  if (!raw || !/^postgres(ql)?:\/\//i.test(raw)) {
    throw new Error('DATABASE_URL must be set to a valid postgresql:// URL to run PostgreSQL integration tests.');
  }
  return new URL(raw);
}

describe('PostgreSQL runtime integration', () => {
  const originalDatabaseUrl = process.env.DATABASE_URL;

  afterEach(() => {
    if (originalDatabaseUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = originalDatabaseUrl;
    }
  });

  it('connects PrismaService, executes real queries, and verifies applied Phase 1 schema & migrations', async () => {
    requireDatabaseUrl();
    const prisma = new PrismaService();

    await prisma.onModuleInit();
    try {
      const ping = await prisma.$queryRaw<Array<{ ok: number }>>`SELECT 1 AS ok`;
      expect(ping).toEqual([{ ok: 1 }]);

      const tables = await prisma.$queryRaw<Array<{ table_name: string }>>`
        SELECT table_name
        FROM information_schema.tables
        WHERE table_schema = 'public'
        ORDER BY table_name
      `;
      const tableNames = tables.map((t) => t.table_name);
      expect(tableNames).toEqual(
        expect.arrayContaining([
          'User',
          'SellerProfile',
          'Shop',
          'VendorApplication',
          'Category',
          'Brand',
          'CategoryAttributeDefinition',
          'Product',
          'ProductSpecificationValue',
          'Session',
          'AccountToken',
          'AuditLog',
          'IdempotencyKey',
          'SystemSetting',
          '_prisma_migrations',
        ]),
      );

      const migrations = await prisma.$queryRaw<
        Array<{ migration_name: string; finished_at: Date | null; rolled_back_at: Date | null }>
      >`
        SELECT migration_name, finished_at, rolled_back_at
        FROM _prisma_migrations
        ORDER BY started_at ASC
      `;
      expect(migrations.length).toBeGreaterThanOrEqual(2);
      expect(migrations[0]).toMatchObject({
        migration_name: '20251012000000_phase1_foundation',
        rolled_back_at: null,
      });
      expect(migrations[0].finished_at).toBeInstanceOf(Date);
      expect(migrations[1]).toMatchObject({
        migration_name: '20261227062500_phase2_1_identity_foundation',
        rolled_back_at: null,
      });
      expect(migrations[1].finished_at).toBeInstanceOf(Date);
    } finally {
      await prisma.onModuleDestroy();
    }
  });

  it('boots NestJS against PostgreSQL, handles outage & recovery on /health/ready, and shuts down cleanly', async () => {
    const targetUrl = requireDatabaseUrl();
    const proxy = createTcpProxy(targetUrl.hostname, Number(targetUrl.port || 5432));
    await proxy.start();

    const proxiedUrl = new URL(targetUrl.toString());
    proxiedUrl.hostname = '127.0.0.1';
    proxiedUrl.port = String(proxy.port);
    process.env.DATABASE_URL = proxiedUrl.toString();

    let app: INestApplication | undefined;
    try {
      app = await NestFactory.create(AppModule, { logger: false });
      app.setGlobalPrefix('api/v1');
      app.enableShutdownHooks();
      await app.listen(0, '127.0.0.1');

      const baseUrl = await app.getUrl();

      // Scenario A: Healthy database
      const liveHealthy = await fetch(`${baseUrl}/api/v1/health/live`);
      expect(liveHealthy.status).toBe(200);
      expect(await liveHealthy.json()).toMatchObject({ status: 'ok', service: 'revendo-api' });

      const readyHealthy = await fetch(`${baseUrl}/api/v1/health/ready`);
      expect(readyHealthy.status).toBe(200);
      expect(await readyHealthy.json()).toMatchObject({
        status: 'ok',
        service: 'revendo-api',
        checks: { application: 'ok', database: 'ok' },
      });

      // Scenario B: Database unavailable
      await proxy.stop();

      const liveDuringOutage = await fetch(`${baseUrl}/api/v1/health/live`);
      expect(liveDuringOutage.status).toBe(200);
      expect(await liveDuringOutage.json()).toMatchObject({ status: 'ok', service: 'revendo-api' });

      const readyDuringOutage = await fetch(`${baseUrl}/api/v1/health/ready`);
      expect(readyDuringOutage.status).toBe(503);
      const outageBody = await readyDuringOutage.json();
      expect(outageBody).toMatchObject({
        status: 'error',
        service: 'revendo-api',
        checks: { application: 'ok', database: 'error' },
      });
      if (targetUrl.password) {
        expect(JSON.stringify(outageBody)).not.toContain(targetUrl.password);
      }

      // Scenario C: Database restored
      await proxy.start();

      const readyRecovered = await fetch(`${baseUrl}/api/v1/health/ready`);
      expect(readyRecovered.status).toBe(200);
      expect(await readyRecovered.json()).toMatchObject({
        status: 'ok',
        service: 'revendo-api',
        checks: { application: 'ok', database: 'ok' },
      });

      // Graceful shutdown
      await app.close();
      app = undefined;
    } finally {
      if (app) {
        await app.close().catch(() => undefined);
      }
      await proxy.stop().catch(() => undefined);
    }
  });
});

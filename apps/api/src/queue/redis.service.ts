import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import Redis, { type RedisOptions } from 'ioredis';
import { logStructured } from '../common/logging/structured-logger';
import { APP_ENV } from '../config/app-config.module';
import {
  type AppEnv,
  resolveRedisConfig,
  resolveRedisRequired,
  resolveWorkersEnabled,
} from '../config/env';
import { sanitizeRedisError } from './queue.constants';

export interface RedisPingResult {
  status: 'ok' | 'error' | 'unconfigured';
  latencyMs?: number;
  error?: string;
}

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private client: Redis | null = null;
  private lastKnownStatus: 'ok' | 'error' | 'unconfigured' = 'unconfigured';

  constructor(@Inject(APP_ENV) private readonly env: AppEnv) {}

  getConnectionOptions(): RedisOptions | null {
    const cfg = resolveRedisConfig(this.env);
    if (!cfg.configured) {
      return null;
    }

    const base: RedisOptions = {
      lazyConnect: true,
      maxRetriesPerRequest: null, // Required by BullMQ
      enableReadyCheck: true,
      connectTimeout: cfg.connectTimeoutMs,
      retryStrategy: (times) => {
        if (times > cfg.maxRetries) {
          return null;
        }
        return Math.min(times * 250, 2000);
      },
      ...(cfg.tlsEnabled ? { tls: {} } : {}),
      ...(cfg.username ? { username: cfg.username } : {}),
      ...(cfg.password ? { password: cfg.password } : {}),
    };

    if (cfg.url) {
      const parsed = new URL(cfg.url);
      return {
        ...base,
        host: parsed.hostname,
        port: parsed.port ? Number(parsed.port) : cfg.port,
        ...(parsed.username ? { username: decodeURIComponent(parsed.username) } : {}),
        ...(parsed.password ? { password: decodeURIComponent(parsed.password) } : {}),
        ...(parsed.protocol === 'rediss:' ? { tls: {} } : {}),
      };
    }

    return {
      ...base,
      host: cfg.host ?? 'localhost',
      port: cfg.port,
    };
  }

  getClient(): Redis | null {
    return this.client;
  }

  getLastKnownStatus(): 'ok' | 'error' | 'unconfigured' {
    return this.lastKnownStatus;
  }

  async onModuleInit(): Promise<void> {
    const opts = this.getConnectionOptions();
    if (!opts) {
      this.lastKnownStatus = 'unconfigured';
      if (resolveRedisRequired(this.env)) {
        throw new Error('Redis is required but not configured.');
      }
      return;
    }

    // In test mode when neither REDIS_REQUIRED nor WORKERS_ENABLED is set, skip eager connect
    // so unit/HTTP integration tests without a local Redis server do not block startup.
    const shouldConnectEagerly =
      resolveRedisRequired(this.env) ||
      resolveWorkersEnabled(this.env) ||
      this.env.NODE_ENV !== 'test';

    this.client = new Redis(opts);
    this.client.on('error', (err) => {
      this.lastKnownStatus = 'error';
      logStructured(this.logger, 'warn', {
        event: 'redis.connection.error',
        module: 'RedisService',
        errorMessage: sanitizeRedisError(err),
      });
    });
    this.client.on('ready', () => {
      this.lastKnownStatus = 'ok';
    });

    if (!shouldConnectEagerly) {
      return;
    }

    try {
      await this.client.connect();
      await this.client.ping();
      this.lastKnownStatus = 'ok';
      logStructured(this.logger, 'info', {
        event: 'redis.connected',
        module: 'RedisService',
        outcome: 'ok',
      });
    } catch (err) {
      this.lastKnownStatus = 'error';
      const safeError = sanitizeRedisError(err);
      logStructured(this.logger, 'warn', {
        event: 'redis.connect.failed',
        module: 'RedisService',
        outcome: 'error',
        errorMessage: safeError,
      });
      if (resolveRedisRequired(this.env)) {
        throw new Error(`Redis connection failed: ${safeError}`);
      }
    }
  }

  async ping(): Promise<RedisPingResult> {
    const opts = this.getConnectionOptions();
    if (!opts) {
      this.lastKnownStatus = 'unconfigured';
      return { status: 'unconfigured' };
    }

    if (!this.client) {
      this.client = new Redis(opts);
      this.client.on('error', () => {
        this.lastKnownStatus = 'error';
      });
    }

    const start = Date.now();
    try {
      if (this.client.status === 'wait') {
        await this.client.connect();
      }
      await this.client.ping();
      this.lastKnownStatus = 'ok';
      return { status: 'ok', latencyMs: Date.now() - start };
    } catch (err) {
      this.lastKnownStatus = 'error';
      return {
        status: 'error',
        latencyMs: Date.now() - start,
        error: sanitizeRedisError(err),
      };
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (!this.client) return;
    const c = this.client;
    this.client = null;
    try {
      if (c.status === 'ready' || c.status === 'connect') {
        await c.quit();
      } else {
        c.disconnect();
      }
    } catch {
      c.disconnect();
    }
  }
}

import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

const POSTGRES_URL_PATTERN = /postgres(?:ql)?:\/\/[^\s'"]+/gi;
const CREDENTIAL_PARAM_PATTERN = /\b(password|passwd|pwd|secret|token)=([^\s;,'"]+)/gi;

/** Redacts connection strings and credential parameters from database error messages. */
export function sanitizeDatabaseError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return raw
    .replace(POSTGRES_URL_PATTERN, 'postgresql://[redacted]')
    .replace(CREDENTIAL_PARAM_PATTERN, '$1=[redacted]');
}

/**
 * Application-wide Prisma Client wrapper managed by NestJS lifecycle hooks.
 * Connects during module initialization and disconnects cleanly on graceful shutdown.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  async onModuleInit(): Promise<void> {
    try {
      await this.$connect();
      this.logger.log('Connected to PostgreSQL');
    } catch (error) {
      const safeMessage = sanitizeDatabaseError(error);
      this.logger.error(`Failed to connect to PostgreSQL: ${safeMessage}`);
      throw new Error(`Database connection failed: ${safeMessage}`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    try {
      await this.$disconnect();
      this.logger.log('Disconnected from PostgreSQL');
    } catch (error) {
      const safeMessage = sanitizeDatabaseError(error);
      this.logger.error(`Failed to disconnect from PostgreSQL: ${safeMessage}`);
      throw new Error(`Database disconnection failed: ${safeMessage}`);
    }
  }
}

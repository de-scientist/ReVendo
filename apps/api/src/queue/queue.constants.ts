import { QUEUE_NAMES, type QueueName } from '@revendo/contracts';
import type { JobsOptions } from 'bullmq';
import type { AppEnv } from '../config/env';

export { QUEUE_NAMES, type QueueName };

const REDIS_URL_PATTERN = /rediss?:\/\/[^\s'"]+/gi;
const CREDENTIAL_PARAM_PATTERN = /\b(password|passwd|pwd|secret|token|auth)=([^\s;,'"]+)/gi;

/** Redacts Redis connection strings and credential parameters from error messages. */
export function sanitizeRedisError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return raw
    .replace(REDIS_URL_PATTERN, 'redis://[redacted]')
    .replace(CREDENTIAL_PARAM_PATTERN, '$1=[redacted]');
}

/**
 * Bounded retry and retention defaults for BullMQ queues.
 * Never allows unlimited retries or unbounded job retention.
 */
export function buildDefaultJobOptions(env: AppEnv): JobsOptions {
  return {
    attempts: env.QUEUE_JOB_MAX_ATTEMPTS,
    backoff: {
      type: 'exponential',
      delay: env.QUEUE_JOB_BACKOFF_MS,
    },
    removeOnComplete: {
      count: 500,
      age: 86_400, // 24 hours
    },
    removeOnFail: {
      count: 1000,
      age: 7 * 86_400, // 7 days
    },
  };
}

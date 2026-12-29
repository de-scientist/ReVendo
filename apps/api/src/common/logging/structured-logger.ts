import { Logger } from '@nestjs/common';
import { getCorrelationContext } from './correlation.context';
import { redactSensitive } from './redact.util';

export type StructuredLogLevel = 'info' | 'warn' | 'error' | 'debug';

export interface StructuredLogFields {
  event: string;
  module?: string;
  correlationId?: string | null;
  requestId?: string | null;
  jobId?: string | null;
  outboxEventId?: string | null;
  aggregateType?: string | null;
  aggregateId?: string | null;
  eventType?: string | null;
  outcome?: string | null;
  durationMs?: number | null;
  errorClass?: string | null;
  errorMessage?: string | null;
  [key: string]: unknown;
}

export function formatStructuredLog(
  level: StructuredLogLevel,
  fields: StructuredLogFields,
  environment = process.env.NODE_ENV ?? 'development',
): string {
  const ctx = getCorrelationContext();
  const payload = redactSensitive({
    timestamp: new Date().toISOString(),
    level,
    service: 'revendo-api',
    environment,
    correlationId: fields.correlationId ?? ctx?.correlationId ?? null,
    requestId: fields.requestId ?? ctx?.requestId ?? null,
    ...fields,
  });
  return JSON.stringify(payload);
}

export function logStructured(
  logger: Logger,
  level: StructuredLogLevel,
  fields: StructuredLogFields,
): void {
  const line = formatStructuredLog(level, fields);
  if (level === 'error') {
    logger.error(line);
  } else if (level === 'warn') {
    logger.warn(line);
  } else if (level === 'debug') {
    logger.debug(line);
  } else {
    logger.log(line);
  }
}

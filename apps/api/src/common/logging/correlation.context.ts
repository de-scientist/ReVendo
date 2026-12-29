import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export interface CorrelationStore {
  correlationId: string;
  requestId: string;
}

const storage = new AsyncLocalStorage<CorrelationStore>();

export function getCorrelationContext(): CorrelationStore | undefined {
  return storage.getStore();
}

export function getCorrelationId(): string | undefined {
  return storage.getStore()?.correlationId;
}

export function runWithCorrelation<T>(
  store: CorrelationStore,
  fn: () => T,
): T {
  return storage.run(store, fn);
}

function sanitizeHeaderId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 64) return null;
  if (!/^[a-zA-Z0-9._:-]+$/.test(trimmed)) return null;
  return trimmed;
}

/**
 * Express middleware that ensures every HTTP request has a correlationId and requestId,
 * propagates them via AsyncLocalStorage and response headers.
 */
export function correlationMiddleware(req: Request, res: Response, next: NextFunction): void {
  const correlationId =
    sanitizeHeaderId(req.headers['x-correlation-id']) ??
    sanitizeHeaderId(req.headers['x-request-id']) ??
    randomUUID();
  const requestId = sanitizeHeaderId(req.headers['x-request-id']) ?? randomUUID();

  (req as Request & { id?: string; correlationId?: string }).id = correlationId;
  (req as Request & { id?: string; correlationId?: string }).correlationId = correlationId;
  res.setHeader('X-Correlation-Id', correlationId);
  res.setHeader('X-Request-Id', requestId);

  storage.run({ correlationId, requestId }, () => {
    next();
  });
}

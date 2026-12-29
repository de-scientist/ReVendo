'use client';

import type { ApiError } from '@revendo/contracts';

export class BrowserApiError extends Error {
  readonly status: number;
  readonly path: string;
  readonly details?: string[];

  constructor(message: string, status: number, path: string, details?: string[]) {
    super(message);
    this.name = 'BrowserApiError';
    this.status = status;
    this.path = path;
    this.details = details;
  }
}

let cachedCsrfToken: string | null = null;
let csrfInFlight: Promise<string> | null = null;

export function clearCachedCsrfToken(): void {
  cachedCsrfToken = null;
}

async function fetchCsrfToken(): Promise<string> {
  if (cachedCsrfToken) return cachedCsrfToken;
  if (csrfInFlight) return csrfInFlight;

  csrfInFlight = (async () => {
    const res = await fetch('/api/v1/auth/csrf', {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
    });
    if (!res.ok) {
      throw new BrowserApiError('Failed to initialize security token', res.status, '/auth/csrf');
    }
    const data = (await res.json()) as { csrfToken: string };
    cachedCsrfToken = data.csrfToken;
    return data.csrfToken;
  })();

  try {
    return await csrfInFlight;
  } finally {
    csrfInFlight = null;
  }
}

async function parseErrorResponse(res: Response, path: string): Promise<BrowserApiError> {
  let message = `Request failed (${res.status})`;
  let details: string[] | undefined;
  try {
    const body = (await res.json()) as Partial<ApiError>;
    if (Array.isArray(body.message)) {
      details = body.message;
      message = body.message[0] ?? message;
    } else if (typeof body.message === 'string' && body.message.trim()) {
      message = body.message;
    }
  } catch {
    // Non-JSON error body
  }
  return new BrowserApiError(message, res.status, path, details);
}

export interface BrowserRequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  rawBody?: BodyInit;
  contentType?: string;
}

export async function browserApi<T>(
  path: string,
  options: BrowserRequestOptions = {},
): Promise<T> {
  const method = options.method ?? 'GET';
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const url = `/api/v1${normalizedPath}`;
  const isMutation = method !== 'GET';

  const execute = async (retryCsrf: boolean): Promise<Response> => {
    const headers: Record<string, string> = {
      ...(options.headers ?? {}),
    };

    if (isMutation) {
      const csrfToken = await fetchCsrfToken();
      headers['X-CSRF-Token'] = csrfToken;
    }

    let fetchBody: BodyInit | undefined = options.rawBody;
    if (options.rawBody === undefined && options.body !== undefined) {
      headers['Content-Type'] = options.contentType ?? 'application/json';
      fetchBody = JSON.stringify(options.body);
    } else if (options.contentType) {
      headers['Content-Type'] = options.contentType;
    }

    const res = await fetch(url, {
      method,
      credentials: 'include',
      headers,
      body: fetchBody,
      signal: options.signal,
      cache: 'no-store',
    });

    if (res.status === 403 && isMutation && retryCsrf) {
      const cloned = res.clone();
      try {
        const errBody = (await cloned.json()) as { message?: string };
        if (
          typeof errBody.message === 'string' &&
          errBody.message.toLowerCase().includes('csrf')
        ) {
          clearCachedCsrfToken();
          return execute(false);
        }
      } catch {
        // Ignore parse failure
      }
    }

    return res;
  };

  const res = await execute(true);

  if (!res.ok) {
    if (res.status === 401 && typeof window !== 'undefined') {
      const current = `${window.location.pathname}${window.location.search}`;
      if (!current.startsWith('/login')) {
        window.location.assign(`/login?expired=1&next=${encodeURIComponent(current)}`);
      }
    }
    throw await parseErrorResponse(res, normalizedPath);
  }

  if (res.status === 204) {
    return undefined as T;
  }

  const text = await res.text();
  if (!text) {
    return undefined as T;
  }
  return JSON.parse(text) as T;
}

export function buildQs(
  params: Record<string, string | number | boolean | undefined | null>,
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, String(value));
  }
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

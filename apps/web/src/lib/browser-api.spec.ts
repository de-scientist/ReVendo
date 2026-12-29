import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BrowserApiError, browserApi, clearCachedCsrfToken } from './browser-api';

describe('browserApi client', () => {
  beforeEach(() => {
    clearCachedCsrfToken();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('fetches CSRF token and attaches X-CSRF-Token on POST mutations', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ csrfToken: 'csrf_test_123' }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true }), { status: 200 }),
      );
    vi.stubGlobal('fetch', fetchMock);

    const res = await browserApi<{ ok: boolean }>('/vendors/me/application/submit', {
      method: 'POST',
      body: {},
    });

    expect(res).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/auth/csrf');
    expect(fetchMock.mock.calls[1]?.[0]).toBe('/api/v1/vendors/me/application/submit');
    const secondInit = fetchMock.mock.calls[1]?.[1] as RequestInit;
    expect((secondInit.headers as Record<string, string>)['X-CSRF-Token']).toBe('csrf_test_123');
  });

  it('throws BrowserApiError with parsed backend message on 400/403', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ statusCode: 403, message: 'Forbidden resource' }), {
        status: 403,
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(browserApi('/admin/vendors')).rejects.toThrow(BrowserApiError);
  });
});

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { AccountCapability, PublicUser } from '@revendo/contracts';
import { ApiClientError, apiUrl } from './api-client';

/**
 * Server-side session & capability helpers.
 * Reads the incoming request's cookies via Next.js `cookies()` and forwards
 * only the Cookie header to the backend `/auth/me` endpoint.
 */
export async function getServerCookieHeader(): Promise<string> {
  const store = await cookies();
  return store
    .getAll()
    .map((c) => `${c.name}=${encodeURIComponent(c.value)}`)
    .join('; ');
}

export async function serverApiGet<T>(path: string): Promise<T> {
  const cookieHeader = await getServerCookieHeader();
  const res = await fetch(apiUrl(path), {
    method: 'GET',
    headers: cookieHeader ? { Cookie: cookieHeader } : undefined,
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new ApiClientError(`API request failed: ${res.status}`, res.status, path);
  }
  return (await res.json()) as T;
}

export async function getServerSessionUser(): Promise<PublicUser | null> {
  try {
    const cookieHeader = await getServerCookieHeader();
    if (!cookieHeader) return null;
    const res = await fetch(apiUrl('/auth/me'), {
      method: 'GET',
      headers: { Cookie: cookieHeader },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    return (await res.json()) as PublicUser;
  } catch {
    return null;
  }
}

export async function requireAuthenticatedUser(nextPath = '/'): Promise<PublicUser> {
  const user = await getServerSessionUser();
  if (!user) {
    redirect(`/login?next=${encodeURIComponent(nextPath)}`);
  }
  return user;
}

export async function requireCapabilityUser(
  required: AccountCapability,
  nextPath: string,
): Promise<PublicUser> {
  const user = await requireAuthenticatedUser(nextPath);
  if (!user.capabilities.includes(required)) {
    redirect('/forbidden');
  }
  return user;
}

'use client';

import type { AccountSessionsResponse, AuthMessageResponse, PublicUser } from '@revendo/contracts';
import { browserApi } from './browser-api';

export async function fetchAccountProfileClient(): Promise<PublicUser> {
  return browserApi<PublicUser>('/account/profile', { method: 'GET' });
}

export async function updateAccountProfileClient(input: {
  displayName?: string;
  phone?: string | null;
}): Promise<PublicUser> {
  return browserApi<PublicUser>('/account/profile', {
    method: 'PATCH',
    body: input,
  });
}

export async function listAccountSessionsClient(): Promise<AccountSessionsResponse> {
  return browserApi<AccountSessionsResponse>('/account/sessions', { method: 'GET' });
}

export async function revokeAccountSessionClient(
  sessionId: string,
): Promise<AuthMessageResponse> {
  return browserApi<AuthMessageResponse>(
    `/account/sessions/${encodeURIComponent(sessionId)}`,
    { method: 'DELETE' },
  );
}

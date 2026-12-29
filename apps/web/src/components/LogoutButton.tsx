'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { browserApi, clearCachedCsrfToken } from '../lib/browser-api';

export function LogoutButton({ className = 'btn btn-secondary btn-sm' }: { className?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  const handleLogout = async () => {
    setBusy(true);
    try {
      await browserApi('/auth/logout', { method: 'POST', body: {} });
    } catch {
      // Proceed to clear client state and redirect even if session already expired
    } finally {
      clearCachedCsrfToken();
      setBusy(false);
      router.push('/login');
      router.refresh();
    }
  };

  return (
    <button type="button" className={className} onClick={handleLogout} disabled={busy}>
      {busy ? 'Signing out…' : 'Sign out'}
    </button>
  );
}

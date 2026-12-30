import type { Metadata } from 'next';
import type { AccountSessionsResponse, PublicUser } from '@revendo/contracts';
import { AccountView } from '../../src/components/AccountView';
import { Breadcrumbs } from '../../src/components/ui/Breadcrumbs';
import { requireAuthenticatedUser, serverApiGet } from '../../src/lib/server-auth';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'My Account',
  description: 'Manage your ReVendo buyer profile, active sessions, orders, and notifications.',
  robots: { index: false, follow: false },
};

export default async function AccountPage() {
  const user = await requireAuthenticatedUser('/account');

  let profile: PublicUser = user;
  let sessions: AccountSessionsResponse | null = null;

  try {
    const [fetchedProfile, fetchedSessions] = await Promise.all([
      serverApiGet<PublicUser>('/account/profile'),
      serverApiGet<AccountSessionsResponse>('/account/sessions'),
    ]);
    profile = fetchedProfile;
    sessions = fetchedSessions;
  } catch {
    // Fall back to authenticated session user if profile/session refresh fails
  }

  return (
    <main className="container catalogue-page">
      <Breadcrumbs items={[{ label: 'Home', href: '/' }, { label: 'My Account' }]} />
      <div className="page-header" style={{ marginBottom: '20px' }}>
        <h1 style={{ margin: '0 0 6px' }}>My Account</h1>
        <p style={{ margin: 0, color: 'var(--color-text-secondary)' }}>
          Manage your profile details, security sessions, and marketplace activity.
        </p>
      </div>

      <AccountView initialProfile={profile} initialSessions={sessions} />
    </main>
  );
}

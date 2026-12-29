import { NotificationsView } from '../../src/components/NotificationsView';
import { SiteFooter } from '../../src/components/SiteFooter';
import { SiteHeader } from '../../src/components/SiteHeader';
import { requireAuthenticatedUser } from '../../src/lib/server-auth';

export const dynamic = 'force-dynamic';

export default async function NotificationsPage() {
  const user = await requireAuthenticatedUser('/notifications');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh' }}>
      <SiteHeader user={user} />
      <main className="container" style={{ flex: 1, padding: '24px 16px' }}>
        <NotificationsView />
      </main>
      <SiteFooter />
    </div>
  );
}

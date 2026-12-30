import type { Metadata } from 'next';
import { NotificationsView } from '../../src/components/NotificationsView';
import { Breadcrumbs } from '../../src/components/ui/Breadcrumbs';
import { requireAuthenticatedUser } from '../../src/lib/server-auth';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Notifications',
  description: 'View order, payment, fulfillment, and account notifications.',
  robots: { index: false, follow: false },
};

export default async function NotificationsPage() {
  await requireAuthenticatedUser('/notifications');

  return (
    <main className="container catalogue-page">
      <Breadcrumbs
        items={[
          { label: 'Home', href: '/' },
          { label: 'My Account', href: '/account' },
          { label: 'Notifications' },
        ]}
      />
      <NotificationsView />
    </main>
  );
}

import type { Metadata } from 'next';
import type { CheckoutGroupListResponse } from '@revendo/contracts';
import { BuyerOrdersListView } from '../../src/components/BuyerOrdersListView';
import { Breadcrumbs } from '../../src/components/ui/Breadcrumbs';
import { ApiClientError } from '../../src/lib/api-client';
import { requireAuthenticatedUser, serverApiGet } from '../../src/lib/server-auth';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'My Orders',
  description: 'Review your multi-vendor checkout groups, inventory reservations, and order statuses.',
  robots: { index: false, follow: false },
};

export default async function BuyerOrdersPage() {
  await requireAuthenticatedUser('/orders');

  let initialOrders: CheckoutGroupListResponse | null = null;
  let initialError: string | null = null;

  try {
    initialOrders = await serverApiGet<CheckoutGroupListResponse>('/orders?page=1&pageSize=20');
  } catch (err) {
    initialError =
      err instanceof ApiClientError
        ? `Unable to load orders (${err.status}).`
        : 'Unable to load orders right now.';
  }

  return (
    <main className="container catalogue-page">
      <Breadcrumbs
        items={[
          { label: 'Home', href: '/' },
          { label: 'My Account', href: '/account' },
          { label: 'My Orders' },
        ]}
      />
      <div className="page-header" style={{ marginBottom: '20px' }}>
        <h1 style={{ margin: '0 0 6px' }}>My Orders</h1>
        <p style={{ margin: 0, color: 'var(--muted)' }}>
          Track your multi-vendor checkout groups and active inventory reservations.
        </p>
      </div>

      <BuyerOrdersListView initialOrders={initialOrders} initialError={initialError} />
    </main>
  );
}

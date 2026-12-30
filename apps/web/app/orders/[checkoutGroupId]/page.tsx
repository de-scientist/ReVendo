import type { Metadata } from 'next';
import type { CheckoutGroupDetail } from '@revendo/contracts';
import { CheckoutGroupDetailView } from '../../../src/components/CheckoutGroupDetailView';
import { Breadcrumbs } from '../../../src/components/ui/Breadcrumbs';
import { ApiClientError } from '../../../src/lib/api-client';
import { requireAuthenticatedUser, serverApiGet } from '../../../src/lib/server-auth';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Order Details',
  description: 'Review vendor order breakdown, inventory reservation expiry, and unpaid order status.',
  robots: { index: false, follow: false },
};

export default async function CheckoutGroupDetailPage({
  params,
}: {
  params: Promise<{ checkoutGroupId: string }>;
}) {
  const { checkoutGroupId } = await params;
  await requireAuthenticatedUser(`/orders/${encodeURIComponent(checkoutGroupId)}`);

  let initialGroup: CheckoutGroupDetail | null = null;
  let initialError: string | null = null;

  try {
    initialGroup = await serverApiGet<CheckoutGroupDetail>(
      `/orders/groups/${encodeURIComponent(checkoutGroupId)}`,
    );
  } catch (err) {
    initialError =
      err instanceof ApiClientError
        ? `Unable to load order details (${err.status}).`
        : 'Unable to load order details right now.';
  }

  return (
    <main className="container catalogue-page">
      <Breadcrumbs
        items={[
          { label: 'Home', href: '/' },
          { label: 'My Orders', href: '/orders' },
          { label: initialGroup?.orderNumber ?? 'Order Details' },
        ]}
      />
      <div className="page-header" style={{ marginBottom: '20px' }}>
        <h1 style={{ margin: '0 0 6px' }}>Order Details</h1>
        <p style={{ margin: 0, color: 'var(--muted)' }}>
          Multi-vendor order breakdown and inventory reservation status.
        </p>
      </div>

      <CheckoutGroupDetailView initialGroup={initialGroup} initialError={initialError} />
    </main>
  );
}

import type { Metadata } from 'next';
import type { VendorPortalOrderListResponse } from '@revendo/contracts';
import { redirect } from 'next/navigation';
import { VendorOrdersView } from '../../../src/components/VendorOrdersView';
import { ApiClientError } from '../../../src/lib/api-client';
import { requireAuthenticatedUser, serverApiGet } from '../../../src/lib/server-auth';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Vendor Orders',
  description: 'Read-only view of vendor orders scoped to your approved seller profile.',
};

export default async function VendorOrdersPage() {
  const user = await requireAuthenticatedUser('/vendor/orders');
  if (!user.capabilities.includes('VENDOR')) {
    redirect('/vendor');
  }

  let initialOrders: VendorPortalOrderListResponse | null = null;
  let initialError: string | null = null;

  try {
    initialOrders = await serverApiGet<VendorPortalOrderListResponse>(
      '/vendors/me/orders?page=1&pageSize=20',
    );
  } catch (err) {
    initialError =
      err instanceof ApiClientError
        ? `Unable to load vendor orders (${err.status}).`
        : 'Unable to load vendor orders right now.';
  }

  return (
    <div>
      <div className="page-header" style={{ marginBottom: '20px' }}>
        <h1 style={{ margin: '0 0 6px' }}>Vendor Orders (Read-Only)</h1>
        <p style={{ margin: 0, color: 'var(--muted)' }}>
          Orders referencing your shop&apos;s offers. Fulfilment and payout actions are not active
          in this phase.
        </p>
      </div>

      <VendorOrdersView initialOrders={initialOrders} initialError={initialError} />
    </div>
  );
}

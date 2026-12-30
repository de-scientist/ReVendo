import type { Metadata } from 'next';
import {
  VendorOrderStatusSchema,
  type VendorOrderStatus,
  type VendorPortalOrderListResponse,
} from '@revendo/contracts';
import { redirect } from 'next/navigation';
import { VendorOrdersView } from '../../../src/components/VendorOrdersView';
import { ApiClientError } from '../../../src/lib/api-client';
import { requireAuthenticatedUser, serverApiGet } from '../../../src/lib/server-auth';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Vendor Orders & Fulfillment',
  description: 'Manage vendor orders, historical item snapshots, and fulfillment handover.',
};

export default async function VendorOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const user = await requireAuthenticatedUser('/vendor/orders');
  if (!user.capabilities.includes('VENDOR')) {
    redirect('/vendor');
  }

  const sp = await searchParams;
  const parsedStatus = sp.status ? VendorOrderStatusSchema.safeParse(sp.status) : null;
  const initialStatus: VendorOrderStatus | undefined = parsedStatus?.success
    ? parsedStatus.data
    : undefined;

  let initialOrders: VendorPortalOrderListResponse | null = null;
  let initialError: string | null = null;

  try {
    const qs = initialStatus ? `&status=${encodeURIComponent(initialStatus)}` : '';
    initialOrders = await serverApiGet<VendorPortalOrderListResponse>(
      `/vendors/me/orders?page=1&pageSize=20${qs}`,
    );
  } catch (err) {
    initialError =
      err instanceof ApiClientError
        ? `Unable to load vendor orders (${err.status}).`
        : 'Unable to load vendor orders right now.';
  }

  return (
    <div>
      <div className="page-title-row">
        <div>
          <h1>Vendor Orders &amp; Fulfillment</h1>
          <p>
            Review orders referencing your shop&apos;s offers, inspect historical price and
            commission snapshots, and execute authorized delivery or shop collection workflows.
          </p>
        </div>
      </div>

      <VendorOrdersView
        initialOrders={initialOrders}
        initialError={initialError}
        initialStatus={initialStatus}
      />
    </div>
  );
}

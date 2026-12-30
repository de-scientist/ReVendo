import type {
  DisputeListResponse,
  ReturnRequestListResponse,
  VendorApplicationResponse,
  VendorOfferListResponse,
  VendorPortalOrderListResponse,
  VendorShopResponse,
} from '@revendo/contracts';
import {
  VendorDashboardView,
  type VendorDashboardFinanceData,
  type VendorDashboardOfferCounts,
} from '../../src/components/VendorDashboardView';
import { ApiClientError } from '../../src/lib/api-client';
import { requireAuthenticatedUser, serverApiGet } from '../../src/lib/server-auth';

export const dynamic = 'force-dynamic';

async function safeGet<T>(path: string): Promise<T | null> {
  try {
    return await serverApiGet<T>(path);
  } catch (err) {
    if (err instanceof ApiClientError && (err.status === 404 || err.status === 403)) {
      return null;
    }
    throw err;
  }
}

export default async function VendorDashboardPage() {
  const user = await requireAuthenticatedUser('/vendor');
  const isVendor = user.capabilities.includes('VENDOR');

  const application = await safeGet<VendorApplicationResponse>('/vendors/me/application');

  let shop: VendorShopResponse | null = null;
  let offersData: VendorOfferListResponse | null = null;
  let ordersData: VendorPortalOrderListResponse | null = null;
  let returnsData: ReturnRequestListResponse | null = null;
  let disputesData: DisputeListResponse | null = null;
  let financeData: VendorDashboardFinanceData | null = null;
  let unreadNotifications: number | null = null;
  const offerCounts: VendorDashboardOfferCounts = {
    total: 0,
    active: 0,
    pendingReview: 0,
    draft: 0,
    rejected: 0,
    suspended: 0,
    outOfStock: 0,
  };
  let loadError: string | null = null;

  if (isVendor) {
    const results = await Promise.allSettled([
      safeGet<VendorShopResponse>('/vendors/me/shop'),
      serverApiGet<VendorOfferListResponse>('/vendors/me/offers?page=1&pageSize=100'),
      serverApiGet<VendorPortalOrderListResponse>('/vendors/me/orders?page=1&pageSize=50'),
      serverApiGet<ReturnRequestListResponse>('/vendors/me/returns?page=1&pageSize=50'),
      serverApiGet<DisputeListResponse>('/vendors/me/disputes?page=1&pageSize=50'),
      serverApiGet<VendorDashboardFinanceData>('/vendors/me/finance/summary'),
      serverApiGet<{ count?: number; unreadCount?: number }>('/notifications/unread-count'),
    ]);

    const [
      shopRes,
      allOffersRes,
      ordersRes,
      returnsRes,
      disputesRes,
      financeRes,
      notifRes,
    ] = results;

    if (shopRes.status === 'fulfilled') shop = shopRes.value;
    if (allOffersRes.status === 'fulfilled') {
      offersData = allOffersRes.value;
      offerCounts.total = allOffersRes.value.total;
      for (const offer of allOffersRes.value.data) {
        if (offer.status === 'ACTIVE') offerCounts.active += 1;
        else if (offer.status === 'PENDING_REVIEW') offerCounts.pendingReview += 1;
        else if (offer.status === 'DRAFT') offerCounts.draft += 1;
        else if (offer.status === 'REJECTED') offerCounts.rejected += 1;
        else if (offer.status === 'SUSPENDED') offerCounts.suspended += 1;
        const avail =
          offer.availableQuantity ?? Math.max(0, offer.stockQuantity - (offer.reservedQuantity ?? 0));
        if (avail === 0) offerCounts.outOfStock += 1;
      }
    }
    if (ordersRes.status === 'fulfilled') ordersData = ordersRes.value;
    if (returnsRes.status === 'fulfilled') returnsData = returnsRes.value;
    if (disputesRes.status === 'fulfilled') disputesData = disputesRes.value;
    if (financeRes.status === 'fulfilled') financeData = financeRes.value;
    if (notifRes.status === 'fulfilled') {
      unreadNotifications = notifRes.value.unreadCount ?? notifRes.value.count ?? 0;
    }

    if (results.some((r) => r.status === 'rejected')) {
      loadError = 'Some vendor operational metrics could not be loaded right now.';
    }
  }

  return (
    <VendorDashboardView
      isVendor={isVendor}
      application={application}
      shop={shop}
      offersData={offersData}
      offerCounts={offerCounts}
      ordersData={ordersData}
      returnsData={returnsData}
      disputesData={disputesData}
      financeData={financeData}
      unreadNotifications={unreadNotifications}
      loadError={loadError}
    />
  );
}

import Link from 'next/link';
import type {
  VendorApplicationResponse,
  VendorOfferListResponse,
  VendorShopResponse,
} from '@revendo/contracts';
import { StatusBadge } from '../../src/components/ui/StatusBadge';
import { AlertBanner, EmptyState } from '../../src/components/ui/States';
import { ApiClientError } from '../../src/lib/api-client';
import { formatKes } from '../../src/lib/format';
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
  let allOffers: VendorOfferListResponse | null = null;
  let activeCount = 0;
  let pendingCount = 0;
  let draftCount = 0;
  let suspendedCount = 0;
  let outOfStockCount = 0;
  let loadError: string | null = null;

  if (isVendor) {
    try {
      const [shopRes, recentRes, activeRes, pendingRes, draftRes, suspendedRes, oosRes] =
        await Promise.all([
          safeGet<VendorShopResponse>('/vendors/me/shop'),
          serverApiGet<VendorOfferListResponse>('/vendors/me/offers?page=1&pageSize=5'),
          serverApiGet<VendorOfferListResponse>('/vendors/me/offers?page=1&pageSize=1&status=ACTIVE'),
          serverApiGet<VendorOfferListResponse>(
            '/vendors/me/offers?page=1&pageSize=1&status=PENDING_REVIEW',
          ),
          serverApiGet<VendorOfferListResponse>('/vendors/me/offers?page=1&pageSize=1&status=DRAFT'),
          serverApiGet<VendorOfferListResponse>(
            '/vendors/me/offers?page=1&pageSize=1&status=SUSPENDED',
          ),
          serverApiGet<VendorOfferListResponse>(
            '/vendors/me/offers?page=1&pageSize=1&inStock=false',
          ),
        ]);
      shop = shopRes;
      allOffers = recentRes;
      activeCount = activeRes.total;
      pendingCount = pendingRes.total;
      draftCount = draftRes.total;
      suspendedCount = suspendedRes.total;
      outOfStockCount = oosRes.total;
    } catch {
      loadError = 'Some vendor operational metrics could not be loaded right now.';
    }
  }

  return (
    <div>
      <div className="page-title-row">
        <div>
          <h1>Vendor Dashboard</h1>
          <p>Operational overview of your vendor account, shop status, and product offers.</p>
        </div>
        <div className="form-actions">
          {isVendor ? (
            <Link href="/vendor/products/new" className="btn btn-primary">
              + Create Offer
            </Link>
          ) : (
            <Link href="/vendor/onboarding" className="btn btn-primary">
              {application ? 'View Application' : 'Apply to Sell'}
            </Link>
          )}
        </div>
      </div>

      {loadError && <AlertBanner tone="warning" message={loadError} />}

      {!isVendor && (
        <AlertBanner
          tone="info"
          title="Vendor onboarding required"
          message={
            application
              ? `Your vendor application is currently ${application.status.replace(/_/g, ' ')}. Shop and offer tools unlock once an administrator approves your application.`
              : 'Complete and submit a vendor application to unlock shop management and product offers.'
          }
          action={
            <Link href="/vendor/onboarding" className="btn btn-secondary btn-sm">
              Go to Onboarding
            </Link>
          }
        />
      )}

      {isVendor && !shop && (
        <AlertBanner
          tone="info"
          title="Initialize your shop"
          message="Your vendor account is approved, but you have not created your storefront yet."
          action={
            <Link href="/vendor/shop" className="btn btn-secondary btn-sm">
              Set up Shop
            </Link>
          }
        />
      )}

      {isVendor && shop && shop.status === 'DRAFT' && (
        <AlertBanner
          tone="warning"
          title="Shop is in Draft"
          message="Your offers will not appear in the public catalogue until your shop is published."
          action={
            <Link href="/vendor/shop" className="btn btn-secondary btn-sm">
              Manage Shop
            </Link>
          }
        />
      )}

      <div className="stat-grid">
        <div className="stat-card">
          <div className="stat-label">Vendor Approval</div>
          <div className="stat-value" style={{ fontSize: '1.15rem', marginTop: '10px' }}>
            {isVendor ? (
              <StatusBadge status="APPROVED" />
            ) : application ? (
              <StatusBadge status={application.status} />
            ) : (
              <StatusBadge status="DRAFT" />
            )}
          </div>
          <div className="stat-meta">
            {application ? application.businessName : 'No application submitted'}
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-label">Shop Status</div>
          <div className="stat-value" style={{ fontSize: '1.15rem', marginTop: '10px' }}>
            {shop ? <StatusBadge status={shop.status} /> : <span className="badge badge-neutral">Not Created</span>}
          </div>
          <div className="stat-meta">{shop ? shop.name : 'Create your shop profile'}</div>
        </div>

        <div className="stat-card">
          <div className="stat-label">Total Offers</div>
          <div className="stat-value">{allOffers?.total ?? 0}</div>
          <div className="stat-meta">{activeCount} active · {pendingCount} pending review</div>
        </div>

        <div className="stat-card">
          <div className="stat-label">Attention Needed</div>
          <div className="stat-value">{draftCount + suspendedCount + outOfStockCount}</div>
          <div className="stat-meta">
            {draftCount} draft · {suspendedCount} suspended · {outOfStockCount} out of stock
          </div>
        </div>
      </div>

      {isVendor && (
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Recent Listing Activity</h2>
              <p className="panel-subtitle">Your 5 most recently updated product offers.</p>
            </div>
            <Link href="/vendor/products" className="btn btn-secondary btn-sm">
              View All Offers
            </Link>
          </div>

          {!allOffers || allOffers.data.length === 0 ? (
            <EmptyState
              title="No offers yet"
              description="Select a canonical product from the ReVendo catalogue to publish your first offer."
              action={
                <Link href="/vendor/products/new" className="btn btn-primary">
                  Create First Offer
                </Link>
              }
            />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>SKU</th>
                    <th>Price</th>
                    <th>Stock</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {allOffers.data.map((offer) => (
                    <tr key={offer.id}>
                      <td>
                        <strong>{offer.product?.name ?? offer.productId}</strong>
                        <div style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>
                          {offer.condition.replace(/_/g, ' ')}
                        </div>
                      </td>
                      <td>
                        <code>{offer.vendorSku}</code>
                      </td>
                      <td>{formatKes(offer.priceMinor)}</td>
                      <td>{offer.stockQuantity}</td>
                      <td>
                        <StatusBadge status={offer.status} />
                      </td>
                      <td>
                        <Link href={`/vendor/products/${offer.id}`} className="btn btn-secondary btn-sm">
                          Manage
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

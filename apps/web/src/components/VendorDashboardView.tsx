import Link from 'next/link';
import type {
  DisputeListResponse,
  FinancialHoldDto,
  ReturnRequestListResponse,
  VendorApplicationResponse,
  VendorBalanceSummary,
  VendorOfferListResponse,
  VendorPortalOrderListResponse,
  VendorShopResponse,
} from '@revendo/contracts';
import { formatKes } from '../lib/format';
import { AlertBanner, EmptyState } from './ui/States';
import { StatusBadge } from './ui/StatusBadge';

export interface VendorDashboardFinanceData {
  balance: VendorBalanceSummary;
  activeHolds: FinancialHoldDto[];
}

export interface VendorDashboardOfferCounts {
  total: number;
  active: number;
  pendingReview: number;
  draft: number;
  rejected: number;
  suspended: number;
  outOfStock: number;
}

export interface VendorDashboardViewProps {
  isVendor: boolean;
  application: VendorApplicationResponse | null;
  shop: VendorShopResponse | null;
  offersData: VendorOfferListResponse | null;
  offerCounts: VendorDashboardOfferCounts;
  ordersData: VendorPortalOrderListResponse | null;
  returnsData: ReturnRequestListResponse | null;
  disputesData: DisputeListResponse | null;
  financeData: VendorDashboardFinanceData | null;
  unreadNotifications: number | null;
  loadError: string | null;
}

interface ActionItem {
  id: string;
  priority: 'high' | 'medium' | 'normal';
  title: string;
  description: string;
  href: string;
  cta: string;
}

const CLOSED_RETURN_STATUSES = new Set(['COMPLETED', 'CANCELLED', 'REJECTED', 'CLOSED']);
const CLOSED_DISPUTE_STATUSES = new Set(['RESOLVED', 'CLOSED', 'REJECTED', 'CANCELLED']);

export function VendorDashboardView({
  isVendor,
  application,
  shop,
  offersData,
  offerCounts,
  ordersData,
  returnsData,
  disputesData,
  financeData,
  unreadNotifications,
  loadError,
}: VendorDashboardViewProps) {
  const offers = offersData?.data ?? [];
  const totalPhysicalStock = offers.reduce((sum, o) => sum + o.stockQuantity, 0);
  const totalReservedStock = offers.reduce((sum, o) => sum + (o.reservedQuantity ?? 0), 0);
  const totalAvailableStock = offers.reduce(
    (sum, o) => sum + (o.availableQuantity ?? Math.max(0, o.stockQuantity - (o.reservedQuantity ?? 0))),
    0,
  );

  const orders = ordersData?.data ?? [];
  const pendingPaymentOrders = orders.filter(
    (o) => o.status === 'AWAITING_PAYMENT' || o.status === 'PAYMENT_PENDING',
  ).length;
  const paidAwaitingPrep = orders.filter((o) => o.status === 'PAID').length;
  const processingOrders = orders.filter((o) => o.status === 'PROCESSING').length;
  const fulfillmentExceptions = orders.filter(
    (o) => o.fulfillmentSummary?.status === 'EXCEPTION',
  ).length;

  const openReturns = (returnsData?.data ?? []).filter(
    (r) => !CLOSED_RETURN_STATUSES.has(r.status),
  ).length;
  const openDisputes = (disputesData?.data ?? []).filter(
    (d) => !CLOSED_DISPUTE_STATUSES.has(d.status),
  ).length;

  const actions: ActionItem[] = [];
  if (isVendor) {
    if (!shop) {
      actions.push({
        id: 'create-shop',
        priority: 'high',
        title: 'Initialize your storefront',
        description: 'Your vendor profile is approved. Create your shop to begin publishing offers.',
        href: '/vendor/shop',
        cta: 'Set up Shop',
      });
    } else if (shop.status === 'DRAFT') {
      actions.push({
        id: 'publish-shop',
        priority: 'high',
        title: 'Publish your draft shop',
        description: 'Offers remain hidden from buyers until your shop status is ACTIVE.',
        href: '/vendor/shop',
        cta: 'Review & Publish',
      });
    } else if (shop.status === 'SUSPENDED') {
      actions.push({
        id: 'shop-suspended',
        priority: 'high',
        title: 'Shop is suspended',
        description: shop.suspensionReason ?? 'Contact marketplace support regarding your shop suspension.',
        href: '/vendor/shop',
        cta: 'View Shop Status',
      });
    }

    if (fulfillmentExceptions > 0) {
      actions.push({
        id: 'fulfillment-exceptions',
        priority: 'high',
        title: `${fulfillmentExceptions} fulfillment exception${fulfillmentExceptions === 1 ? '' : 's'}`,
        description: 'Review orders with reported delivery or handover exceptions.',
        href: '/vendor/orders',
        cta: 'Inspect Orders',
      });
    }

    if (paidAwaitingPrep > 0) {
      actions.push({
        id: 'paid-orders',
        priority: 'high',
        title: `${paidAwaitingPrep} paid order${paidAwaitingPrep === 1 ? '' : 's'} awaiting preparation`,
        description: 'Start preparation and configure delivery or shop pickup handover.',
        href: '/vendor/orders?status=PAID',
        cta: 'Prepare Orders',
      });
    }

    if (openReturns > 0) {
      actions.push({
        id: 'open-returns',
        priority: 'medium',
        title: `${openReturns} open return request${openReturns === 1 ? '' : 's'}`,
        description: 'Review buyer return requests, record receipt, or submit inspection outcomes.',
        href: '/vendor/returns',
        cta: 'Manage Returns',
      });
    }

    if (openDisputes > 0) {
      actions.push({
        id: 'open-disputes',
        priority: 'medium',
        title: `${openDisputes} active dispute${openDisputes === 1 ? '' : 's'}`,
        description: 'Review dispute details and submit supporting vendor evidence.',
        href: '/vendor/returns',
        cta: 'View Disputes',
      });
    }

    if (offerCounts.draft + offerCounts.rejected > 0) {
      actions.push({
        id: 'draft-offers',
        priority: 'normal',
        title: `${offerCounts.draft + offerCounts.rejected} draft or rejected offer${offerCounts.draft + offerCounts.rejected === 1 ? '' : 's'}`,
        description: 'Complete offer details and submit for marketplace moderation.',
        href: '/vendor/products',
        cta: 'Review Offers',
      });
    }

    if (offerCounts.outOfStock > 0) {
      actions.push({
        id: 'oos-offers',
        priority: 'normal',
        title: `${offerCounts.outOfStock} out-of-stock offer${offerCounts.outOfStock === 1 ? '' : 's'}`,
        description: 'Replenish physical stock in Inventory Control if units are available.',
        href: '/vendor/inventory',
        cta: 'Manage Inventory',
      });
    }

    if (financeData && financeData.balance.activeHoldCount > 0) {
      actions.push({
        id: 'active-holds',
        priority: 'normal',
        title: `${financeData.balance.activeHoldCount} active financial hold${financeData.balance.activeHoldCount === 1 ? '' : 's'}`,
        description: 'Inspect hold reasons and release conditions in Vendor Finance.',
        href: '/vendor/finance',
        cta: 'View Finance',
      });
    }
  }

  return (
    <div>
      <div className="page-title-row">
        <div>
          <h1>Vendor Operations Dashboard</h1>
          <p>
            Live operational overview of your shop, offers, inventory, orders, returns, and ledger
            payables.
          </p>
        </div>
        <div className="form-actions">
          {isVendor ? (
            <>
              <Link href="/vendor/inventory" className="btn btn-secondary">
                Inventory Control
              </Link>
              <Link href="/vendor/products/new" className="btn btn-primary">
                + Create Offer
              </Link>
            </>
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
        <Link href="/vendor/shop" className="stat-card" style={{ textDecoration: 'none' }}>
          <div className="stat-label">Shop Status</div>
          <div className="stat-value" style={{ fontSize: '1.15rem', marginTop: '10px' }}>
            {shop ? (
              <StatusBadge status={shop.status} />
            ) : (
              <span className="badge badge-neutral">Not Created</span>
            )}
          </div>
          <div className="stat-meta">{shop ? shop.name : 'Create your shop profile'}</div>
        </Link>

        <Link href="/vendor/products" className="stat-card" style={{ textDecoration: 'none' }}>
          <div className="stat-label">Product Offers</div>
          <div className="stat-value">{offerCounts.total}</div>
          <div className="stat-meta">
            {offerCounts.active} active · {offerCounts.draft + offerCounts.pendingReview} draft/pending
          </div>
        </Link>

        <Link href="/vendor/inventory" className="stat-card" style={{ textDecoration: 'none' }}>
          <div className="stat-label">Available Inventory</div>
          <div className="stat-value">{isVendor ? totalAvailableStock : 0}</div>
          <div className="stat-meta">
            {totalPhysicalStock} physical · {totalReservedStock} reserved
          </div>
        </Link>

        <Link href="/vendor/orders" className="stat-card" style={{ textDecoration: 'none' }}>
          <div className="stat-label">Orders Actionable</div>
          <div className="stat-value">{paidAwaitingPrep + processingOrders}</div>
          <div className="stat-meta">
            {paidAwaitingPrep} to prepare · {processingOrders} in fulfillment · {pendingPaymentOrders}{' '}
            unpaid
          </div>
        </Link>

        <Link href="/vendor/orders" className="stat-card" style={{ textDecoration: 'none' }}>
          <div className="stat-label">Fulfillment Exceptions</div>
          <div className="stat-value">{fulfillmentExceptions}</div>
          <div className="stat-meta">
            {fulfillmentExceptions > 0 ? 'Requires immediate review' : 'No active exceptions'}
          </div>
        </Link>

        <Link href="/vendor/returns" className="stat-card" style={{ textDecoration: 'none' }}>
          <div className="stat-label">Returns & Disputes</div>
          <div className="stat-value">{openReturns + openDisputes}</div>
          <div className="stat-meta">
            {openReturns} open returns · {openDisputes} open disputes
          </div>
        </Link>

        <Link href="/vendor/finance" className="stat-card" style={{ textDecoration: 'none' }}>
          <div className="stat-label">Eligible Payable</div>
          <div className="stat-value" style={{ fontSize: '1.3rem' }}>
            {financeData ? formatKes(financeData.balance.eligibleForSettlementMinor) : 'Unavailable'}
          </div>
          <div className="stat-meta">
            {financeData
              ? `${formatKes(financeData.balance.heldPayableMinor)} held · ${financeData.balance.activeHoldCount} holds`
              : 'Ledger summary unavailable'}
          </div>
        </Link>

        <Link href="/vendor/notifications" className="stat-card" style={{ textDecoration: 'none' }}>
          <div className="stat-label">Unread Alerts</div>
          <div className="stat-value">{unreadNotifications ?? '—'}</div>
          <div className="stat-meta">Orders, returns, moderation & settlements</div>
        </Link>
      </div>

      {isVendor && (
        <section className="panel" style={{ marginBottom: '20px' }}>
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Operational Action Center</h2>
              <p className="panel-subtitle">
                Prioritized tasks derived from your current shop, order, inventory, and finance state.
              </p>
            </div>
          </div>

          {actions.length === 0 ? (
            <EmptyState
              title="All operational queues are clear"
              description="No pending orders, returns, disputes, or shop setup blockers require attention right now."
            />
          ) : (
            <div style={{ display: 'grid', gap: '10px' }}>
              {actions.map((item) => (
                <div
                  key={item.id}
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '12px',
                    padding: '12px 14px',
                    borderRadius: '10px',
                    border: '1px solid var(--border)',
                    background:
                      item.priority === 'high' ? 'var(--color-warning-bg)' : 'var(--color-surface-subtle)',
                  }}
                >
                  <div>
                    <strong style={{ display: 'block', fontSize: '0.95rem' }}>{item.title}</strong>
                    <span style={{ fontSize: '0.85rem', color: 'var(--muted)' }}>
                      {item.description}
                    </span>
                  </div>
                  <Link href={item.href} className="btn btn-secondary btn-sm">
                    {item.cta}
                  </Link>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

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

          {offers.length === 0 ? (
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
                    <th>Physical / Reserved / Avail</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {offers.slice(0, 5).map((offer) => {
                    const reserved = offer.reservedQuantity ?? 0;
                    const available =
                      offer.availableQuantity ?? Math.max(0, offer.stockQuantity - reserved);
                    return (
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
                        <td>
                          {offer.stockQuantity} / {reserved} / <strong>{available}</strong>
                        </td>
                        <td>
                          <StatusBadge status={offer.status} />
                        </td>
                        <td>
                          <Link
                            href={`/vendor/products/${offer.id}`}
                            className="btn btn-secondary btn-sm"
                          >
                            Manage
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

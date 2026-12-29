import Link from 'next/link';
import type {
  AdminAuditLogListResponse,
  AdminMediaListResponse,
  AdminOfferListResponse,
  AdminShopListResponse,
  AdminVendorApplicationListResponse,
  AdminVendorListResponse,
} from '@revendo/contracts';
import { AlertBanner, EmptyState } from '../../src/components/ui/States';
import { requireCapabilityUser, serverApiGet } from '../../src/lib/server-auth';

export const dynamic = 'force-dynamic';

export default async function AdminDashboardPage() {
  await requireCapabilityUser('ADMIN', '/admin');

  let pendingApps = 0;
  let approvedVendors = 0;
  let suspendedVendors = 0;
  let activeShops = 0;
  let pendingOffers = 0;
  let activeOffers = 0;
  let pendingMedia = 0;
  let recentAudit: AdminAuditLogListResponse['data'] = [];
  let loadError: string | null = null;

  try {
    const [appsRes, appVendorsRes, suspVendorsRes, shopsRes, pendOffersRes, actOffersRes, mediaRes, auditRes] =
      await Promise.all([
        serverApiGet<AdminVendorApplicationListResponse>(
          '/admin/vendors/applications?status=PENDING_REVIEW&page=1&pageSize=1',
        ),
        serverApiGet<AdminVendorListResponse>('/admin/vendors?status=APPROVED&page=1&pageSize=1'),
        serverApiGet<AdminVendorListResponse>('/admin/vendors?status=SUSPENDED&page=1&pageSize=1'),
        serverApiGet<AdminShopListResponse>('/admin/shops?status=ACTIVE&page=1&pageSize=1'),
        serverApiGet<AdminOfferListResponse>('/admin/offers?status=PENDING_REVIEW&page=1&pageSize=1'),
        serverApiGet<AdminOfferListResponse>('/admin/offers?status=ACTIVE&page=1&pageSize=1'),
        serverApiGet<AdminMediaListResponse>(
          '/admin/media?moderationStatus=PENDING_REVIEW&page=1&pageSize=1',
        ),
        serverApiGet<AdminAuditLogListResponse>('/admin/audit?page=1&pageSize=8'),
      ]);

    pendingApps = appsRes.total;
    approvedVendors = appVendorsRes.total;
    suspendedVendors = suspVendorsRes.total;
    activeShops = shopsRes.total;
    pendingOffers = pendOffersRes.total;
    activeOffers = actOffersRes.total;
    pendingMedia = mediaRes.total;
    recentAudit = auditRes.data;
  } catch {
    loadError = 'Unable to load some administrator operational summaries.';
  }

  return (
    <div>
      <div className="page-title-row">
        <div>
          <h1>Administrator Dashboard</h1>
          <p>Live operational queues and marketplace governance metrics.</p>
        </div>
      </div>

      {loadError && <AlertBanner tone="warning" message={loadError} />}

      <div className="stat-grid">
        <div className="stat-card">
          <div className="stat-label">Pending Applications</div>
          <div className="stat-value">{pendingApps}</div>
          <div className="stat-meta">
            <Link href="/admin/vendors/applications?status=PENDING_REVIEW">Review queue</Link>
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-label">Vendors</div>
          <div className="stat-value">{approvedVendors}</div>
          <div className="stat-meta">
            {suspendedVendors} suspended · <Link href="/admin/vendors">Manage</Link>
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-label">Active Shops</div>
          <div className="stat-value">{activeShops}</div>
          <div className="stat-meta">
            <Link href="/admin/shops">View shops</Link>
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-label">Pending Offers</div>
          <div className="stat-value">{pendingOffers}</div>
          <div className="stat-meta">
            {activeOffers} active · <Link href="/admin/offers?status=PENDING_REVIEW">Moderate</Link>
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-label">Pending Media</div>
          <div className="stat-value">{pendingMedia}</div>
          <div className="stat-meta">
            <Link href="/admin/media?moderationStatus=PENDING_REVIEW">Review media</Link>
          </div>
        </div>
      </div>

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Recent Administrative Activity</h2>
            <p className="panel-subtitle">Latest recorded governance and moderation events.</p>
          </div>
          <Link href="/admin/audit" className="btn btn-secondary btn-sm">
            Full Audit Log
          </Link>
        </div>

        {recentAudit.length === 0 ? (
          <EmptyState
            title="No audit events yet"
            description="Administrative actions will appear here as they occur."
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Action</th>
                  <th>Target</th>
                  <th>Actor</th>
                  <th>Timestamp</th>
                </tr>
              </thead>
              <tbody>
                {recentAudit.map((entry) => (
                  <tr key={entry.id}>
                    <td>
                      <code>{entry.action}</code>
                    </td>
                    <td>
                      {entry.entityType} <code>{entry.entityId}</code>
                    </td>
                    <td>{entry.actorEmail ?? entry.actorId ?? 'System'}</td>
                    <td>{new Date(entry.createdAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

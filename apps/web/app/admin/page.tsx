import Link from 'next/link';
import type { AdminAuditLogListResponse, AdminDashboardSummary } from '@revendo/contracts';
import { AlertBanner, EmptyState } from '../../src/components/ui/States';
import { Badge, type BadgeTone } from '../../src/components/ui/StatusBadge';
import { formatKes } from '../../src/lib/format';
import { requireCapabilityUser, serverApiGet } from '../../src/lib/server-auth';

export const dynamic = 'force-dynamic';

const SEVERITY_TONE: Record<'info' | 'warning' | 'danger', BadgeTone> = {
  info: 'info',
  warning: 'warning',
  danger: 'danger',
};

export default async function AdminDashboardPage() {
  await requireCapabilityUser('ADMIN', '/admin');

  let summary: AdminDashboardSummary | null = null;
  let dashboardError: string | null = null;
  let recentAudit: AdminAuditLogListResponse['data'] | null = null;
  let auditError: string | null = null;

  const [dashResult, auditResult] = await Promise.allSettled([
    serverApiGet<AdminDashboardSummary>('/admin/dashboard'),
    serverApiGet<AdminAuditLogListResponse>('/admin/audit?page=1&pageSize=8'),
  ]);

  if (dashResult.status === 'fulfilled') {
    summary = dashResult.value;
  } else {
    dashboardError =
      'Platform overview telemetry is currently unavailable or not permitted for your account.';
  }

  if (auditResult.status === 'fulfilled') {
    recentAudit = auditResult.value.data;
  } else {
    auditError = 'Recent audit activity is unavailable or requires ADMIN_AUDIT_READ permission.';
  }

  return (
    <div style={{ display: 'grid', gap: '24px' }}>
      <div className="page-title-row">
        <div>
          <h1>Administrator Dashboard</h1>
          <p>Platform-wide governance metrics, financial controls, and operational action center.</p>
        </div>
      </div>

      {dashboardError && <AlertBanner tone="warning" message={dashboardError} />}

      {summary ? (
        <>
          <section>
            <h2 style={{ fontSize: '1.05rem', marginBottom: '12px' }}>Platform Overview</h2>
            <div className="stat-grid">
              <div className="stat-card">
                <div className="stat-label">Active Buyers</div>
                <div className="stat-value">{summary.platform.totalBuyers}</div>
                <div className="stat-meta">
                  <Link href="/admin/accounts?role=USER">Manage accounts</Link>
                </div>
              </div>

              <div className="stat-card">
                <div className="stat-label">Approved Vendors</div>
                <div className="stat-value">{summary.platform.approvedVendors}</div>
                <div className="stat-meta">
                  {summary.platform.suspendedVendors} suspended ·{' '}
                  <Link href="/admin/vendors">Vendors</Link>
                </div>
              </div>

              <div className="stat-card">
                <div className="stat-label">Pending Applications</div>
                <div className="stat-value">{summary.platform.pendingVendorApplications}</div>
                <div className="stat-meta">
                  <Link href="/admin/vendors/applications?status=PENDING_REVIEW">Review queue</Link>
                </div>
              </div>

              <div className="stat-card">
                <div className="stat-label">Active Shops</div>
                <div className="stat-value">{summary.platform.activeShops}</div>
                <div className="stat-meta">
                  {summary.platform.suspendedShops} suspended ·{' '}
                  <Link href="/admin/shops">Manage shops</Link>
                </div>
              </div>

              <div className="stat-card">
                <div className="stat-label">Published Offers</div>
                <div className="stat-value">{summary.platform.publishedOffers}</div>
                <div className="stat-meta">
                  {summary.platform.pendingOffers} pending · {summary.platform.draftOffers} draft ·{' '}
                  <Link href="/admin/offers">Moderate</Link>
                </div>
              </div>

              <div className="stat-card">
                <div className="stat-label">Active Orders</div>
                <div className="stat-value">{summary.platform.activeOrders}</div>
                <div className="stat-meta">
                  {summary.platform.ordersAwaitingVendorAction} awaiting vendor ·{' '}
                  <Link href="/admin/orders">Inspect orders</Link>
                </div>
              </div>

              <div className="stat-card">
                <div className="stat-label">Fulfillment Exceptions</div>
                <div className="stat-value">{summary.platform.openFulfillmentExceptions}</div>
                <div className="stat-meta">
                  <Link href="/admin/fulfillments">Investigate</Link>
                </div>
              </div>

              <div className="stat-card">
                <div className="stat-label">Open Returns &amp; Disputes</div>
                <div className="stat-value">
                  {summary.platform.openReturns + summary.platform.openDisputes}
                </div>
                <div className="stat-meta">
                  {summary.platform.openReturns} returns · {summary.platform.openDisputes} disputes ·{' '}
                  <Link href="/admin/returns">Review</Link>
                </div>
              </div>

              <div className="stat-card">
                <div className="stat-label">Operational Alerts</div>
                <div className="stat-value">{summary.platform.unreadOperationalAlerts}</div>
                <div className="stat-meta">
                  {summary.platform.failedJobs} failed jobs ·{' '}
                  {summary.platform.deadLetterOutboxEvents} DLQ ·{' '}
                  <Link href="/admin/operations">Operations</Link>
                </div>
              </div>
            </div>
          </section>

          <section className="panel">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">Financial Governance Overview</h2>
                <p className="panel-subtitle">
                  Distinct ledger, payment, commission, payable, and settlement metrics.
                </p>
              </div>
              <Link href="/admin/finance" className="btn btn-secondary btn-sm">
                Finance Workspace
              </Link>
            </div>

            {summary.finance ? (
              <div style={{ display: 'grid', gap: '16px' }}>
                <AlertBanner
                  tone="info"
                  message={`Live financial execution disabled: PAYMENTS_LIVE_ENABLED=${summary.finance.liveOperationsEnabled.paymentsLive}, REFUNDS_LIVE_ENABLED=${summary.finance.liveOperationsEnabled.refundsLive}, PAYOUTS_LIVE_ENABLED=${summary.finance.liveOperationsEnabled.payoutsLive}.`}
                />
                <div className="stat-grid">
                  <div className="stat-card">
                    <div className="stat-label">Gross Merchandise Value</div>
                    <div className="stat-value">
                      {formatKes(summary.finance.grossMerchandiseValueMinor)}
                    </div>
                    <div className="stat-meta">Paid / processing / completed vendor orders</div>
                  </div>
                  <div className="stat-card">
                    <div className="stat-label">Captured Payments</div>
                    <div className="stat-value">
                      {formatKes(summary.finance.capturedPaymentsMinor)}
                    </div>
                    <div className="stat-meta">
                      {summary.finance.capturedPaymentsCount} succeeded intents
                    </div>
                  </div>
                  <div className="stat-card">
                    <div className="stat-label">Marketplace Commission</div>
                    <div className="stat-value">
                      {formatKes(summary.finance.marketplaceCommissionMinor)}
                    </div>
                    <div className="stat-meta">Snapshot commission total (subject to audit review)</div>
                  </div>
                  <div className="stat-card">
                    <div className="stat-label">Vendor Payable</div>
                    <div className="stat-value">
                      {formatKes(summary.finance.vendorPayableMinor)}
                    </div>
                    <div className="stat-meta">Net vendor proceeds across eligible orders</div>
                  </div>
                  <div className="stat-card">
                    <div className="stat-label">Settled Amounts</div>
                    <div className="stat-value">
                      {formatKes(summary.finance.settledAmountMinor)}
                    </div>
                    <div className="stat-meta">
                      {summary.finance.pendingSettlementBatches} pending settlement batches
                    </div>
                  </div>
                  <div className="stat-card">
                    <div className="stat-label">Outstanding Payout Instructions</div>
                    <div className="stat-value">
                      {formatKes(summary.finance.outstandingPayoutInstructionsMinor)}
                    </div>
                    <div className="stat-meta">
                      {summary.finance.activeFinancialHolds} active financial holds
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <AlertBanner
                tone="info"
                message="Financial overview metrics are hidden because your administrator account does not hold ADMIN_FINANCE_READ."
              />
            )}
          </section>

          <section className="panel">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">Administrative Action Center</h2>
                <p className="panel-subtitle">
                  Prioritized operational queues and discrepancies requiring attention.
                </p>
              </div>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Operational Queue</th>
                    <th>Open Count</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.actionCenter.map((item) => (
                    <tr key={item.key}>
                      <td>{item.label}</td>
                      <td>
                        <strong>{item.count}</strong>
                      </td>
                      <td>
                        <Badge tone={item.count > 0 ? SEVERITY_TONE[item.severity] : 'neutral'}>
                          {item.count > 0 ? item.severity.toUpperCase() : 'CLEAR'}
                        </Badge>
                      </td>
                      <td>
                        <Link href={item.href} className="btn btn-secondary btn-sm">
                          Open Queue
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : null}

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

        {auditError ? (
          <AlertBanner tone="warning" message={auditError} />
        ) : !recentAudit || recentAudit.length === 0 ? (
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

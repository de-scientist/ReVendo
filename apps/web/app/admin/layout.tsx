import type { ReactNode } from 'react';
import { PortalShell, type PortalNavItem } from '../../src/components/ui/PortalShell';
import { requireCapabilityUser } from '../../src/lib/server-auth';

export const dynamic = 'force-dynamic';

const ADMIN_NAV: PortalNavItem[] = [
  { href: '/admin', label: 'Overview', exact: true, section: 'Overview' },
  {
    href: '/admin/vendors/applications',
    label: 'Vendor Applications',
    section: 'Marketplace Governance',
  },
  { href: '/admin/vendors', label: 'Vendors', exact: true, section: 'Marketplace Governance' },
  { href: '/admin/shops', label: 'Shops', section: 'Marketplace Governance' },
  { href: '/admin/products', label: 'Canonical Products', section: 'Marketplace Governance' },
  { href: '/admin/offers', label: 'Offer Moderation', section: 'Marketplace Governance' },
  { href: '/admin/media', label: 'Media Moderation', section: 'Marketplace Governance' },
  { href: '/admin/accounts', label: 'Accounts', section: 'Marketplace Governance' },
  { href: '/admin/orders', label: 'Orders', section: 'Transactions' },
  { href: '/admin/fulfillments', label: 'Fulfillment Oversight', section: 'Transactions' },
  { href: '/admin/returns', label: 'Returns, Refunds & Disputes', section: 'Transactions' },
  { href: '/admin/payments', label: 'Payments & Reconciliation', section: 'Finance' },
  { href: '/admin/finance', label: 'Finance & Settlements', section: 'Finance' },
  { href: '/admin/operations', label: 'Queues & Workers', section: 'Operations' },
  {
    href: '/admin/permissions',
    label: 'Admin Permissions',
    section: 'Security & Governance',
  },
  { href: '/admin/audit', label: 'Audit Log', section: 'Security & Governance' },
];

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const user = await requireCapabilityUser('ADMIN', '/admin');

  return (
    <PortalShell
      eyebrow="Administrator Portal"
      title="Marketplace Governance"
      user={user}
      navItems={ADMIN_NAV}
    >
      {children}
    </PortalShell>
  );
}

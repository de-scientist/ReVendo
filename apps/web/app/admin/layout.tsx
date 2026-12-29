import type { ReactNode } from 'react';
import { PortalShell, type PortalNavItem } from '../../src/components/ui/PortalShell';
import { requireCapabilityUser } from '../../src/lib/server-auth';

export const dynamic = 'force-dynamic';

const ADMIN_NAV: PortalNavItem[] = [
  { href: '/admin', label: 'Overview', exact: true },
  { href: '/admin/vendors/applications', label: 'Vendor Applications' },
  { href: '/admin/vendors', label: 'Vendors', exact: true },
  { href: '/admin/shops', label: 'Shops' },
  { href: '/admin/products', label: 'Canonical Products' },
  { href: '/admin/offers', label: 'Offer Moderation' },
  { href: '/admin/media', label: 'Media Moderation' },
  { href: '/admin/payments', label: 'Payments & Reconciliation' },
  { href: '/admin/finance', label: 'Finance & Settlements' },
  { href: '/admin/fulfillments', label: 'Fulfillment Oversight' },
  { href: '/admin/returns', label: 'Returns, Refunds & Disputes' },
  { href: '/admin/operations', label: 'Operations & Queues' },
  { href: '/admin/audit', label: 'Audit Log' },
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

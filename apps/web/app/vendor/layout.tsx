import type { ReactNode } from 'react';
import { PortalShell, type PortalNavItem } from '../../src/components/ui/PortalShell';
import { requireAuthenticatedUser } from '../../src/lib/server-auth';
import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

export default async function VendorLayout({ children }: { children: ReactNode }) {
  const user = await requireAuthenticatedUser('/vendor');
  const hasBuyerOrVendor =
    user.capabilities.includes('BUYER') || user.capabilities.includes('VENDOR');
  if (!hasBuyerOrVendor) {
    redirect('/forbidden');
  }

  const isApprovedVendor = user.capabilities.includes('VENDOR');
  const navItems: PortalNavItem[] = [
    { href: '/vendor', label: 'Dashboard', exact: true, section: 'Overview' },
    ...(isApprovedVendor
      ? [
          { href: '/vendor/shop', label: 'Shop Profile & Preview', section: 'Shop' },
          { href: '/vendor/onboarding', label: 'Business Profile & Onboarding', section: 'Shop' },
          { href: '/vendor/products', label: 'Products & Offers', section: 'Catalogue' },
          { href: '/vendor/inventory', label: 'Inventory Control', section: 'Catalogue' },
          { href: '/vendor/media', label: 'Media Library', section: 'Catalogue' },
          { href: '/vendor/orders', label: 'Orders & Fulfillment', section: 'Orders' },
          { href: '/vendor/returns', label: 'Returns & Disputes', section: 'Orders' },
          { href: '/vendor/finance', label: 'Finance & Settlements', section: 'Finance' },
          { href: '/vendor/notifications', label: 'Notifications', section: 'Account' },
        ]
      : [{ href: '/vendor/onboarding', label: 'Vendor Onboarding', section: 'Shop' }]),
    { href: '/vendor/settings', label: 'Account & Security', section: 'Account' },
  ];

  return (
    <PortalShell
      eyebrow="Vendor Portal"
      title={isApprovedVendor ? 'Seller Operations' : 'Vendor Onboarding'}
      user={user}
      navItems={navItems}
    >
      {children}
    </PortalShell>
  );
}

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
    { href: '/vendor', label: 'Overview', exact: true },
    { href: '/vendor/onboarding', label: 'Vendor Onboarding' },
    ...(isApprovedVendor
      ? [
          { href: '/vendor/shop', label: 'My Shop' },
          { href: '/vendor/products', label: 'Products & Offers' },
          { href: '/vendor/orders', label: 'Orders' },
          { href: '/vendor/returns', label: 'Returns & Disputes' },
          { href: '/vendor/finance', label: 'Finance & Settlements' },
          { href: '/vendor/media', label: 'Media Library' },
          { href: '/vendor/notifications', label: 'Notifications' },
        ]
      : []),
    { href: '/vendor/settings', label: 'Account Settings' },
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

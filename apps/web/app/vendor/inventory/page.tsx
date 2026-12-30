import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { VendorInventoryView } from '../../../src/components/VendorInventoryView';
import { requireAuthenticatedUser } from '../../../src/lib/server-auth';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Inventory Control',
  description: 'Physical, reserved, and available inventory control for your vendor offers.',
};

export default async function VendorInventoryPage() {
  const user = await requireAuthenticatedUser('/vendor/inventory');
  if (!user.capabilities.includes('VENDOR')) {
    redirect('/vendor');
  }

  return <VendorInventoryView />;
}

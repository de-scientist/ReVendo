import { NotificationsView } from '../../../src/components/NotificationsView';

export const dynamic = 'force-dynamic';

export default function VendorNotificationsPage() {
  return (
    <NotificationsView
      title="Vendor Notifications"
      subtitle="Order updates, payment confirmations, fulfillment exceptions, and settlement alerts."
      roleFilter="VENDOR"
    />
  );
}

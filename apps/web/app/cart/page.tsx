import type { Metadata } from 'next';
import type { CartResponse } from '@revendo/contracts';
import { CartView } from '../../src/components/CartView';
import { Breadcrumbs } from '../../src/components/ui/Breadcrumbs';
import { ApiClientError } from '../../src/lib/api-client';
import { requireAuthenticatedUser, serverApiGet } from '../../src/lib/server-auth';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Shopping Cart',
  description: 'Review your selected vendor offers, quantities, and estimated merchandise subtotal.',
  robots: { index: false, follow: false },
};

export default async function CartPage() {
  await requireAuthenticatedUser('/cart');

  let initialCart: CartResponse | null = null;
  let initialError: string | null = null;

  try {
    initialCart = await serverApiGet<CartResponse>('/cart');
  } catch (err) {
    initialError =
      err instanceof ApiClientError
        ? `Unable to load your cart (${err.status}).`
        : 'Unable to load your cart right now.';
  }

  return (
    <main className="container catalogue-page">
      <Breadcrumbs
        items={[
          { label: 'Home', href: '/' },
          { label: 'Catalogue', href: '/products' },
          { label: 'Shopping Cart' },
        ]}
      />
      <div className="page-header" style={{ marginBottom: '20px' }}>
        <h1 style={{ margin: '0 0 6px' }}>Shopping Cart</h1>
        <p style={{ margin: 0, color: 'var(--muted)' }}>
          Review your selected vendor offers. Each offer is fulfilled by its respective shop.
        </p>
      </div>

      <CartView initialCart={initialCart} initialError={initialError} />
    </main>
  );
}

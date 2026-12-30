import type { Metadata } from 'next';
import type {
  CartResponse,
  CheckoutQuoteListResponse,
  CheckoutQuoteResponse,
} from '@revendo/contracts';
import { CheckoutPreparationView } from '../../src/components/CheckoutPreparationView';
import { Breadcrumbs } from '../../src/components/ui/Breadcrumbs';
import { ApiClientError } from '../../src/lib/api-client';
import { requireAuthenticatedUser, serverApiGet } from '../../src/lib/server-auth';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Checkout Preparation',
  description:
    'Review your authoritative multi-vendor pricing quote, vendor groups, and unresolved commercial policies.',
  robots: { index: false, follow: false },
};

export default async function CheckoutPage({
  searchParams,
}: {
  searchParams: Promise<{ quoteId?: string }>;
}) {
  await requireAuthenticatedUser('/checkout');
  const params = await searchParams;

  let initialCart: CartResponse | null = null;
  let initialQuotes: CheckoutQuoteListResponse | null = null;
  let initialQuote: CheckoutQuoteResponse | null = null;
  let initialError: string | null = null;

  try {
    const [cart, quotes] = await Promise.all([
      serverApiGet<CartResponse>('/cart'),
      serverApiGet<CheckoutQuoteListResponse>('/checkout/quotes?page=1&pageSize=10'),
    ]);
    initialCart = cart;
    initialQuotes = quotes;

    const targetQuoteId = params.quoteId ?? quotes.data[0]?.id;
    if (targetQuoteId) {
      initialQuote = await serverApiGet<CheckoutQuoteResponse>(
        `/checkout/quotes/${encodeURIComponent(targetQuoteId)}`,
      );
    }
  } catch (err) {
    initialError =
      err instanceof ApiClientError
        ? `Unable to load checkout preparation (${err.status}).`
        : 'Unable to load checkout preparation right now.';
  }

  return (
    <main className="container catalogue-page">
      <Breadcrumbs
        items={[
          { label: 'Home', href: '/' },
          { label: 'Shopping Cart', href: '/cart' },
          { label: 'Checkout' },
        ]}
      />
      <ol className="checkout-steps" aria-label="Checkout progress">
        <li className="checkout-step done">1. Review Cart</li>
        <li className="checkout-step active">2. Authoritative Quote &amp; Vendor Grouping</li>
        <li className="checkout-step">3. Order Confirmation, Payment &amp; Fulfillment</li>
      </ol>
      <div className="page-header" style={{ marginBottom: '20px' }}>
        <h1 style={{ margin: '0 0 6px' }}>Checkout Preparation</h1>
        <p style={{ margin: 0, color: 'var(--muted)' }}>
          Server-calculated multi-vendor pricing quotes. Quotes do not reserve stock or create an
          order.
        </p>
      </div>

      <CheckoutPreparationView
        initialCart={initialCart}
        initialQuotes={initialQuotes}
        initialQuote={initialQuote}
        initialError={initialError}
      />
    </main>
  );
}

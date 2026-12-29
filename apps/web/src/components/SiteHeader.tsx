import Link from 'next/link';
import type { PublicUser } from '@revendo/contracts';
import { CartNavLink } from './CartNavLink';
import { LogoutButton } from './LogoutButton';
import { NotificationBellLink } from './NotificationBellLink';

export function SiteHeader({
  initialSearch = '',
  user = null,
}: {
  initialSearch?: string;
  user?: PublicUser | null;
}) {
  const isAdmin = Boolean(user?.capabilities.includes('ADMIN'));
  const isVendorOrBuyer = Boolean(
    user && (user.capabilities.includes('VENDOR') || user.capabilities.includes('BUYER')),
  );

  return (
    <header className="site-header">
      <div className="container header-inner">
        <Link href="/" className="header-brand" aria-label="ReVendo Home">
          <span className="brand-mark-sm" aria-hidden="true">R</span>
          <span className="header-brand-name">ReVendo</span>
        </Link>

        <form action="/products" method="get" className="header-search" role="search">
          <label htmlFor="header-search-input" className="sr-only">
            Search products
          </label>
          <input
            id="header-search-input"
            name="search"
            type="search"
            defaultValue={initialSearch}
            placeholder="Search laptops, monitors, brands, MPN..."
            maxLength={100}
          />
          <button type="submit">Search</button>
        </form>

        <nav className="header-nav" aria-label="Main navigation">
          <Link href="/products">Catalogue</Link>
          <Link href="/shops">Shops</Link>
          <CartNavLink isAuthenticated={Boolean(user)} />
          {user && <Link href="/orders">Orders</Link>}
          {user && <NotificationBellLink isAuthenticated={Boolean(user)} />}
          {isVendorOrBuyer && <Link href="/vendor">Vendor Portal</Link>}
          {isAdmin && <Link href="/admin">Admin Portal</Link>}
          {user ? (
            <LogoutButton />
          ) : (
            <>
              <Link href="/login">Sign in</Link>
              <Link href="/register" className="btn btn-primary btn-sm" style={{ color: '#fff' }}>
                Register
              </Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}

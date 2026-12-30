'use client';

import Link from 'next/link';
import { useState } from 'react';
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
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const isAdmin = Boolean(user?.capabilities.includes('ADMIN'));
  const isVendorOrBuyer = Boolean(
    user && (user.capabilities.includes('VENDOR') || user.capabilities.includes('BUYER')),
  );

  const closeMenu = () => setMobileMenuOpen(false);

  return (
    <header className="site-header">
      <div className="container header-inner">
        <div className="header-top-row">
          <Link href="/" className="header-brand" aria-label="ReVendo Home" onClick={closeMenu}>
            <span className="brand-mark-sm" aria-hidden="true">
              R
            </span>
            <span className="header-brand-text">
              <span className="header-brand-name">ReVendo</span>
              <span className="header-brand-sub">JB Mercantile</span>
            </span>
          </Link>

          <div className="header-mobile-actions">
            <CartNavLink isAuthenticated={Boolean(user)} />
            <button
              type="button"
              className="header-menu-toggle"
              aria-expanded={mobileMenuOpen}
              aria-controls="primary-navigation"
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              onClick={() => setMobileMenuOpen((prev) => !prev)}
            >
              {mobileMenuOpen ? 'Close' : 'Menu'}
            </button>
          </div>
        </div>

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

        <nav
          id="primary-navigation"
          className={`header-nav ${mobileMenuOpen ? 'open' : ''}`}
          aria-label="Main navigation"
        >
          <Link href="/products" onClick={closeMenu}>
            Catalogue
          </Link>
          <Link href="/shops" onClick={closeMenu}>
            Shops
          </Link>
          <span className="header-nav-desktop-cart">
            <CartNavLink isAuthenticated={Boolean(user)} />
          </span>
          {user && (
            <Link href="/orders" onClick={closeMenu}>
              Orders
            </Link>
          )}
          {user && (
            <Link href="/account" onClick={closeMenu}>
              Account
            </Link>
          )}
          {user && <NotificationBellLink isAuthenticated={Boolean(user)} />}
          {isVendorOrBuyer && (
            <Link href="/vendor" onClick={closeMenu}>
              Vendor Portal
            </Link>
          )}
          {isAdmin && (
            <Link href="/admin" onClick={closeMenu}>
              Admin Portal
            </Link>
          )}
          {user ? (
            <LogoutButton />
          ) : (
            <div className="header-auth-links">
              <Link href="/login" onClick={closeMenu}>
                Sign in
              </Link>
              <Link
                href="/register"
                className="btn btn-primary btn-sm"
                style={{ color: '#fff' }}
                onClick={closeMenu}
              >
                Register
              </Link>
            </div>
          )}
        </nav>
      </div>
    </header>
  );
}

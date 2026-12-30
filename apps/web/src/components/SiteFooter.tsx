import Link from 'next/link';

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="container footer-grid">
        <div className="footer-brand-col">
          <div className="footer-brand-row">
            <span className="brand-mark-sm" aria-hidden="true">
              R
            </span>
            <div>
              <strong style={{ color: 'var(--color-text-primary)', fontSize: '1.05rem' }}>
                ReVendo
              </strong>
              <p className="footer-tagline">
                Kenya-first multi-vendor computer &amp; IT equipment marketplace operated by JB
                Mercantile.
              </p>
            </div>
          </div>
          <p className="footer-currency-note">
            All prices displayed in Kenyan Shillings (KES). Product offers, stock, warranties,
            and return terms are set by each independent vendor.
          </p>
        </div>

        <div className="footer-nav-col">
          <h2 className="footer-heading">Marketplace</h2>
          <ul className="footer-link-list">
            <li>
              <Link href="/products">Browse Catalogue</Link>
            </li>
            <li>
              <Link href="/shops">Vendor Shops</Link>
            </li>
            <li>
              <Link href="/cart">Shopping Cart</Link>
            </li>
            <li>
              <Link href="/orders">Order Tracking</Link>
            </li>
          </ul>
        </div>

        <div className="footer-nav-col">
          <h2 className="footer-heading">Buyer Account</h2>
          <ul className="footer-link-list">
            <li>
              <Link href="/account">Account Overview</Link>
            </li>
            <li>
              <Link href="/notifications">Notifications</Link>
            </li>
            <li>
              <Link href="/login">Sign in</Link>
            </li>
            <li>
              <Link href="/register">Create Account</Link>
            </li>
          </ul>
        </div>
      </div>
    </footer>
  );
}

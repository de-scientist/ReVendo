import Link from 'next/link';

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="container footer-inner">
        <div>
          <strong>ReVendo</strong> — A Kenya-first multi-vendor marketplace by JB Mercantile.
        </div>
        <div className="footer-links">
          <Link href="/products">Browse Catalogue</Link>
          <Link href="/shops">Vendor Shops</Link>
        </div>
      </div>
    </footer>
  );
}

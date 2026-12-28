import Link from 'next/link';

export function SiteHeader({ initialSearch = '' }: { initialSearch?: string }) {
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
        </nav>
      </div>
    </header>
  );
}

import Link from 'next/link';
import type { CategoryTreeNode } from '@revendo/contracts';
import { fetchPublicCategories } from '../src/lib/api-client';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  let categories: CategoryTreeNode[] = [];
  try {
    const res = await fetchPublicCategories();
    categories = res.categories;
  } catch {
    categories = [];
  }

  return (
    <main className="page-shell">
      <div className="brand-mark" aria-label="ReVendo">
        R
      </div>
      <p className="eyebrow">Kenya-first multi-vendor marketplace · JB Mercantile</p>
      <h1 className="hero-title">
        Give Things a <span>Second Life.</span>
      </h1>
      <p className="intro">
        Discover verified electronics, computers, networking gear, and accessories from approved
        vendors across Kenya. Compare offers, conditions, warranties, and prices in KES.
      </p>

      <div className="hero-actions">
        <Link href="/products" className="btn-primary">
          Browse Catalogue
        </Link>
        <Link href="/shops" className="btn-secondary">
          Explore Vendor Shops
        </Link>
      </div>

      {categories.length > 0 && (
        <section className="home-section" aria-label="Browse by category">
          <h2 className="section-heading">Browse by Category</h2>
          <div className="category-pills-grid">
            {categories.map((cat) => (
              <Link
                key={cat.id}
                href={`/products?category=${encodeURIComponent(cat.slug)}`}
                className="category-tile"
              >
                <span>{cat.name}</span>
                <span className="cat-count">{cat.productCount ?? 0}</span>
              </Link>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}

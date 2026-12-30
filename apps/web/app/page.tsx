import Image from 'next/image';
import Link from 'next/link';
import type {
  CategoryTreeNode,
  PublicProductListItem,
  PublicShopSummary,
} from '@revendo/contracts';
import { ProductCard } from '../src/components/ProductCard';
import {
  fetchPublicCategories,
  fetchPublicProducts,
  fetchPublicShops,
} from '../src/lib/api-client';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const [catResult, prodResult, shopResult] = await Promise.allSettled([
    fetchPublicCategories(),
    fetchPublicProducts({ page: 1, pageSize: 8, sort: 'newest' }),
    fetchPublicShops({ page: 1, pageSize: 4, sort: 'newest' }),
  ]);

  const categories: CategoryTreeNode[] =
    catResult.status === 'fulfilled' ? catResult.value.categories : [];
  const featuredProducts: PublicProductListItem[] =
    prodResult.status === 'fulfilled' ? prodResult.value.data : [];
  const totalProducts =
    prodResult.status === 'fulfilled' ? prodResult.value.total : 0;
  const featuredShops: PublicShopSummary[] =
    shopResult.status === 'fulfilled' ? shopResult.value.data : [];

  return (
    <main className="container storefront-shell">
      <section className="hero-banner" aria-label="Marketplace overview">
        <div>
          <p className="eyebrow">Kenya-first multi-vendor IT marketplace · JB Mercantile</p>
          <h1 className="hero-title">
            Discover &amp; Compare <span>IT Equipment</span> Across Kenya.
          </h1>
          <p className="intro" style={{ maxWidth: '58ch' }}>
            Find computers, monitors, peripherals, networking hardware, and accessories from approved
            marketplace vendors. Compare real offers, conditions, warranties, and prices in KES.
          </p>

          <div className="hero-actions">
            <Link href="/products" className="btn btn-primary">
              Explore Products{totalProducts > 0 ? ` (${totalProducts})` : ''}
            </Link>
            <Link href="/shops" className="btn btn-secondary">
              Browse Vendor Shops
            </Link>
          </div>
        </div>

        <div className="hero-highlights" aria-label="Marketplace capabilities">
          <div className="hero-highlight-card">
            <strong>Canonical Product Comparison</strong>
            <span>
              Compare multiple independent vendor offers, conditions, and stock on a single product
              page.
            </span>
          </div>
          <div className="hero-highlight-card">
            <strong>Transparent KES Pricing</strong>
            <span>
              Every offer shows its vendor, price in Kenyan Shillings, warranty, and return terms.
            </span>
          </div>
          <div className="hero-highlight-card">
            <strong>Delivery or Shop Collection</strong>
            <span>
              Select delivery or physical shop collection per vendor order where available.
            </span>
          </div>
        </div>
      </section>

      {categories.length > 0 && (
        <section className="home-section" aria-label="Browse by category">
          <div className="section-header-row">
            <h2 className="section-heading" style={{ margin: 0 }}>
              Browse by Category
            </h2>
            <Link href="/products" className="section-link">
              View full catalogue →
            </Link>
          </div>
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

      <section className="home-section" aria-label="Featured marketplace products">
        <div className="section-header-row">
          <h2 className="section-heading" style={{ margin: 0 }}>
            Featured Marketplace Products
          </h2>
          <Link href="/products" className="section-link">
            Explore all products →
          </Link>
        </div>

        {featuredProducts.length > 0 ? (
          <div className="product-grid">
            {featuredProducts.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        ) : (
          <div className="state-card">
            <h3>Catalogue is ready for browsing</h3>
            <p>
              Explore available equipment or search by brand, model, or part number in the
              catalogue.
            </p>
            <Link href="/products" className="btn btn-primary btn-sm">
              Open Catalogue
            </Link>
          </div>
        )}
      </section>

      {featuredShops.length > 0 && (
        <section className="home-section" aria-label="Approved vendor shops">
          <div className="section-header-row">
            <h2 className="section-heading" style={{ margin: 0 }}>
              Approved Vendor Shops
            </h2>
            <Link href="/shops" className="section-link">
              All vendor shops →
            </Link>
          </div>

          <div className="shop-spotlight-grid">
            {featuredShops.map((shop) => (
              <Link key={shop.id} href={`/shops/${shop.slug}`} className="shop-card">
                <div className="offer-shop-header">
                  {shop.logoMedia && (
                    <Image
                      src={shop.logoMedia.url}
                      alt={shop.logoMedia.altText ?? shop.name}
                      width={shop.logoMedia.width ?? 40}
                      height={shop.logoMedia.height ?? 40}
                      className="shop-logo-sm"
                      unoptimized
                    />
                  )}
                  <div>
                    <h3 style={{ margin: 0, fontSize: '1.05rem' }}>{shop.name}</h3>
                    {(shop.town || shop.county) && (
                      <p
                        style={{
                          margin: '2px 0 0',
                          fontSize: '0.82rem',
                          color: 'var(--color-text-secondary)',
                        }}
                      >
                        {[shop.town, shop.county].filter(Boolean).join(', ')}
                      </p>
                    )}
                  </div>
                </div>
                {shop.shortDescription && (
                  <p
                    style={{
                      margin: 0,
                      fontSize: '0.88rem',
                      color: 'var(--color-text-secondary)',
                    }}
                  >
                    {shop.shortDescription}
                  </p>
                )}
              </Link>
            ))}
          </div>
        </section>
      )}

      <section className="home-section" aria-label="How ReVendo works">
        <div className="section-header-row">
          <h2 className="section-heading" style={{ margin: 0 }}>
            Built for Confident IT Purchasing
          </h2>
        </div>
        <div className="trust-grid">
          <article className="trust-card">
            <h3>Multiple Independent Vendors</h3>
            <p>
              Approved computer and IT sellers list real inventory with clear shop identity and
              location details.
            </p>
          </article>
          <article className="trust-card">
            <h3>Side-by-Side Offer Comparison</h3>
            <p>
              Compare prices in KES, product condition (New, Refurbished, Open Box, Used), stock,
              and warranty terms.
            </p>
          </article>
          <article className="trust-card">
            <h3>Multi-Vendor Cart &amp; Checkout</h3>
            <p>
              Server-calculated checkout quotes group items by vendor shop so fulfillment and terms
              stay transparent.
            </p>
          </article>
          <article className="trust-card">
            <h3>Account-Based Order Tracking</h3>
            <p>
              Track payment status, fulfillment milestones, collection codes, and eligible returns
              from your account.
            </p>
          </article>
        </div>
      </section>
    </main>
  );
}

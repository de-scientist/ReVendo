import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import type { PublicShopListResponse } from '@revendo/contracts';
import { Pagination } from '../../src/components/Pagination';
import { Breadcrumbs } from '../../src/components/ui/Breadcrumbs';
import { fetchPublicShops } from '../../src/lib/api-client';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Vendor Shops',
  description: 'Explore approved vendor shops across Kenya on ReVendo.',
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function firstParam(val: string | string[] | undefined): string | undefined {
  if (Array.isArray(val)) return val[0];
  return val;
}

export default async function ShopsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const raw = await searchParams;
  const search = firstParam(raw.search)?.trim() || undefined;
  const county = firstParam(raw.county)?.trim() || undefined;
  const rawSort = firstParam(raw.sort)?.trim();
  const sort =
    rawSort === 'name_asc' || rawSort === 'name_desc' ? rawSort : 'newest';
  const page = Math.max(1, Number.parseInt(firstParam(raw.page) ?? '1', 10) || 1);

  let shopsRes: PublicShopListResponse | null = null;
  let loadError: string | null = null;

  try {
    shopsRes = await fetchPublicShops({
      page,
      pageSize: 20,
      search,
      county,
      sort,
    });
  } catch {
    loadError = 'Unable to load vendor shops right now. Please try again.';
  }

  return (
    <main className="container catalogue-page">
      <Breadcrumbs items={[{ label: 'Home', href: '/' }, { label: 'Vendor Shops' }]} />
      <div className="page-header">
        <h1>Approved Vendor Shops</h1>
        <p className="page-subtitle">
          Browse verified sellers across Kenya and explore their active product offers.
        </p>
      </div>

      <form
        method="get"
        style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginBottom: '24px' }}
      >
        <label htmlFor="shop-search" className="sr-only">
          Search shops
        </label>
        <input
          id="shop-search"
          name="search"
          type="search"
          defaultValue={search ?? ''}
          placeholder="Search shop name..."
          className="filter-input"
          style={{ maxWidth: '280px' }}
        />

        <label htmlFor="shop-county" className="sr-only">
          County
        </label>
        <input
          id="shop-county"
          name="county"
          type="text"
          defaultValue={county ?? ''}
          placeholder="County (e.g. Nairobi)"
          className="filter-input"
          style={{ maxWidth: '200px' }}
        />

        <label htmlFor="shop-sort" className="sr-only">
          Sort shops
        </label>
        <select
          id="shop-sort"
          name="sort"
          defaultValue={sort}
          className="filter-select"
          style={{ width: 'auto' }}
        >
          <option value="newest">Newest</option>
          <option value="name_asc">Name: A–Z</option>
          <option value="name_desc">Name: Z–A</option>
        </select>

        <button type="submit" className="btn-primary">
          Filter
        </button>
        {(search || county) && (
          <Link href="/shops" className="btn-secondary">
            Clear
          </Link>
        )}
      </form>

      {loadError || !shopsRes ? (
        <div className="state-card error" role="alert">
          <h2>Unable to load shops</h2>
          <p>{loadError}</p>
          <Link href="/shops" className="btn-primary">
            Retry
          </Link>
        </div>
      ) : shopsRes.data.length === 0 ? (
        <div className="state-card">
          <h2>No matching shops found</h2>
          <p>Try clearing your search or county filter.</p>
          <Link href="/shops" className="btn-primary">
            View all shops
          </Link>
        </div>
      ) : (
        <>
          <div className="shop-grid">
            {shopsRes.data.map((shop) => (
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
                    <h2 style={{ margin: 0, fontSize: '1.1rem' }}>{shop.name}</h2>
                    {(shop.town || shop.county) && (
                      <p style={{ margin: '2px 0 0', fontSize: '0.82rem', color: 'var(--muted)' }}>
                        {[shop.town, shop.county].filter(Boolean).join(', ')}
                      </p>
                    )}
                  </div>
                </div>
                {shop.shortDescription && (
                  <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--muted)' }}>
                    {shop.shortDescription}
                  </p>
                )}
              </Link>
            ))}
          </div>

          <Pagination
            page={shopsRes.page}
            pageSize={shopsRes.pageSize}
            total={shopsRes.total}
            basePath="/shops"
            searchParams={{ search, county, sort }}
          />
        </>
      )}
    </main>
  );
}

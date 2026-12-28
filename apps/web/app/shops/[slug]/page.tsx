import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  type CategoryTreeNode,
  type ProductOfferCondition,
  type PublicShopDetail,
  type PublicShopProductsResponse,
  type PublicShopProductsSort,
} from '@revendo/contracts';
import { Pagination } from '../../../src/components/Pagination';
import {
  ApiClientError,
  fetchPublicCategories,
  fetchPublicShopBySlug,
  fetchPublicShopProducts,
} from '../../../src/lib/api-client';
import {
  formatConditionLabel,
  formatKes,
  formatWarranty,
  parseKesToMinor,
} from '../../../src/lib/format';

export const dynamic = 'force-dynamic';

type Params = Promise<{ slug: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function firstParam(val: string | string[] | undefined): string | undefined {
  if (Array.isArray(val)) return val[0];
  return val;
}

function flattenCategoryOptions(
  nodes: CategoryTreeNode[],
  depth = 0,
): Array<{ slug: string; name: string; depth: number }> {
  const out: Array<{ slug: string; name: string; depth: number }> = [];
  for (const node of nodes) {
    out.push({ slug: node.slug, name: node.name, depth });
    if (node.children.length > 0) {
      out.push(...flattenCategoryOptions(node.children, depth + 1));
    }
  }
  return out;
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug } = await params;
  try {
    const shop = await fetchPublicShopBySlug(slug);
    return {
      title: shop.name,
      description: shop.shortDescription ?? shop.description?.slice(0, 160) ?? undefined,
    };
  } catch {
    return {
      title: 'Shop Catalogue',
    };
  }
}

const VALID_CONDITIONS = new Set<string>(['NEW', 'USED', 'REFURBISHED', 'OPEN_BOX']);
const VALID_SORTS = new Set<string>(['newest', 'price_asc', 'price_desc', 'name_asc']);

export default async function ShopDetailPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  const { slug } = await params;
  const raw = await searchParams;
  const search = firstParam(raw.search)?.trim() || undefined;
  const category = firstParam(raw.category)?.trim() || undefined;
  const rawCondition = firstParam(raw.condition)?.trim().toUpperCase();
  const condition =
    rawCondition && VALID_CONDITIONS.has(rawCondition)
      ? (rawCondition as ProductOfferCondition)
      : undefined;
  const minKes = firstParam(raw.minKes)?.trim() || undefined;
  const maxKes = firstParam(raw.maxKes)?.trim() || undefined;
  const minPriceMinor = parseKesToMinor(minKes);
  const maxPriceMinor = parseKesToMinor(maxKes);
  const rawSort = firstParam(raw.sort)?.trim();
  const sort =
    rawSort && VALID_SORTS.has(rawSort)
      ? (rawSort as PublicShopProductsSort)
      : 'newest';
  const page = Math.max(1, Number.parseInt(firstParam(raw.page) ?? '1', 10) || 1);

  let shop: PublicShopDetail;
  try {
    shop = await fetchPublicShopBySlug(slug);
  } catch (err) {
    if (err instanceof ApiClientError && err.status === 404) {
      notFound();
    }
    throw err;
  }

  let productsRes: PublicShopProductsResponse | null = null;
  let categories: CategoryTreeNode[] = [];
  let loadError: string | null = null;

  try {
    const [pRes, cRes] = await Promise.all([
      fetchPublicShopProducts(slug, {
        page,
        pageSize: 20,
        search,
        categorySlug: category,
        minPriceMinor,
        maxPriceMinor,
        condition,
        sort,
      }),
      fetchPublicCategories(),
    ]);
    productsRes = pRes;
    categories = cRes.categories;
  } catch {
    loadError = 'Unable to load products for this shop right now.';
  }

  const categoryOptions = flattenCategoryOptions(categories);

  return (
    <main className="container catalogue-page">
      <nav className="breadcrumbs" aria-label="Breadcrumb">
        <Link href="/shops">Shops</Link>
        <span>
          {' / '}
          <strong aria-current="page">{shop.name}</strong>
        </span>
      </nav>

      <section className="shop-banner-shell" aria-label="Shop details">
        {shop.bannerMedia && (
          <Image
            src={shop.bannerMedia.url}
            alt={shop.bannerMedia.altText ?? `${shop.name} banner`}
            width={shop.bannerMedia.width ?? 1200}
            height={shop.bannerMedia.height ?? 320}
            className="shop-banner-img"
            unoptimized
          />
        )}

        <div className="shop-header-body">
          {shop.logoMedia && (
            <Image
              src={shop.logoMedia.url}
              alt={shop.logoMedia.altText ?? `${shop.name} logo`}
              width={shop.logoMedia.width ?? 72}
              height={shop.logoMedia.height ?? 72}
              className="shop-logo-lg"
              unoptimized
            />
          )}
          <div style={{ flex: '1 1 300px' }}>
            <h1 style={{ margin: 0 }}>{shop.name}</h1>
            <p style={{ margin: '4px 0', color: 'var(--muted)', fontSize: '0.92rem' }}>
              Vendor: <strong>{shop.vendor.displayName}</strong>
              {(shop.town || shop.county) && (
                <> · {[shop.town, shop.county].filter(Boolean).join(', ')}</>
              )}
            </p>
            {shop.description && (
              <p style={{ margin: '10px 0 0', whiteSpace: 'pre-line' }}>{shop.description}</p>
            )}
            {(shop.publicEmail || shop.publicPhone) && (
              <div className="identifiers-list" style={{ marginTop: '10px' }}>
                {shop.publicEmail && <span>Email: {shop.publicEmail}</span>}
                {shop.publicPhone && <span>Phone: {shop.publicPhone}</span>}
              </div>
            )}
          </div>
        </div>
      </section>

      <section aria-label="Shop product offers">
        <form
          method="get"
          style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginBottom: '20px' }}
        >
          <label htmlFor="shop-prod-search" className="sr-only">
            Search in shop
          </label>
          <input
            id="shop-prod-search"
            name="search"
            type="search"
            defaultValue={search ?? ''}
            placeholder="Search in this shop..."
            className="filter-input"
            style={{ maxWidth: '240px' }}
          />

          <label htmlFor="shop-prod-cat" className="sr-only">
            Category
          </label>
          <select
            id="shop-prod-cat"
            name="category"
            defaultValue={category ?? ''}
            className="filter-select"
            style={{ width: 'auto' }}
          >
            <option value="">All categories</option>
            {categoryOptions.map((c) => (
              <option key={c.slug} value={c.slug}>
                {'— '.repeat(c.depth)}
                {c.name}
              </option>
            ))}
          </select>

          <label htmlFor="shop-prod-cond" className="sr-only">
            Condition
          </label>
          <select
            id="shop-prod-cond"
            name="condition"
            defaultValue={condition ?? ''}
            className="filter-select"
            style={{ width: 'auto' }}
          >
            <option value="">All conditions</option>
            <option value="NEW">New</option>
            <option value="REFURBISHED">Refurbished</option>
            <option value="OPEN_BOX">Open Box</option>
            <option value="USED">Used</option>
          </select>

          <label htmlFor="shop-prod-min" className="sr-only">
            Min KES
          </label>
          <input
            id="shop-prod-min"
            name="minKes"
            type="number"
            min="0"
            defaultValue={minKes ?? ''}
            placeholder="Min KES"
            className="filter-input"
            style={{ maxWidth: '120px' }}
          />

          <label htmlFor="shop-prod-max" className="sr-only">
            Max KES
          </label>
          <input
            id="shop-prod-max"
            name="maxKes"
            type="number"
            min="0"
            defaultValue={maxKes ?? ''}
            placeholder="Max KES"
            className="filter-input"
            style={{ maxWidth: '120px' }}
          />

          <label htmlFor="shop-prod-sort" className="sr-only">
            Sort
          </label>
          <select
            id="shop-prod-sort"
            name="sort"
            defaultValue={sort}
            className="filter-select"
            style={{ width: 'auto' }}
          >
            <option value="newest">Newest</option>
            <option value="price_asc">Price: Low to High</option>
            <option value="price_desc">Price: High to Low</option>
            <option value="name_asc">Name: A–Z</option>
          </select>

          <button type="submit" className="btn-primary">
            Apply
          </button>

          {(search || category || condition || minKes || maxKes) && (
            <Link href={`/shops/${shop.slug}`} className="btn-secondary">
              Reset
            </Link>
          )}
        </form>

        {loadError || !productsRes ? (
          <div className="state-card error" role="alert">
            <h2>Unable to load shop offers</h2>
            <p>{loadError}</p>
          </div>
        ) : productsRes.data.length === 0 ? (
          <div className="state-card">
            <h2>No offers found in this shop</h2>
            <p>This shop has no active offers matching your current filters.</p>
            <Link href={`/shops/${shop.slug}`} className="btn-secondary">
              View all shop offers
            </Link>
          </div>
        ) : (
          <>
            <div className="results-toolbar">
              <p className="results-count">
                <strong>{productsRes.total}</strong>{' '}
                {productsRes.total === 1 ? 'offer' : 'offers'} available
              </p>
            </div>

            <div className="product-grid">
              {productsRes.data.map((offer) => {
                const img = offer.media?.[0];
                return (
                  <article key={offer.id} className="product-card">
                    <Link
                      href={`/products/${offer.product.slug}`}
                      className="product-card-media"
                    >
                      {img ? (
                        <Image
                          src={img.url}
                          alt={img.altText ?? offer.product.name}
                          width={img.width ?? 600}
                          height={img.height ?? 450}
                          unoptimized
                        />
                      ) : (
                        <div className="media-placeholder" aria-hidden="true">
                          <span>No offer image</span>
                        </div>
                      )}
                    </Link>

                    <div className="product-card-body">
                      <div className="product-card-meta">
                        <span className="brand-label">{offer.product.brand.name}</span>
                        <span className="condition-badge">
                          {formatConditionLabel(offer.condition)}
                        </span>
                      </div>

                      <h3 className="product-card-title">
                        <Link href={`/products/${offer.product.slug}`}>
                          {offer.offerTitle ?? offer.product.name}
                        </Link>
                      </h3>

                      <p className="product-card-model">
                        {offer.product.model} ·{' '}
                        {formatWarranty(
                          offer.warrantyType,
                          offer.warrantyDurationMonths,
                          offer.warrantyDescription,
                        )}
                      </p>

                      <div className="product-card-footer">
                        <div>
                          <p className="product-card-price">{formatKes(offer.priceMinor)}</p>
                          <p className="product-card-offers">
                            {offer.stockQuantity} in stock
                          </p>
                        </div>
                        <Link
                          href={`/products/${offer.product.slug}`}
                          className="btn-secondary btn-sm"
                        >
                          View
                        </Link>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

            <Pagination
              page={productsRes.page}
              pageSize={productsRes.pageSize}
              total={productsRes.total}
              basePath={`/shops/${shop.slug}`}
              searchParams={{
                search,
                category,
                condition,
                minKes,
                maxKes,
                sort,
              }}
            />
          </>
        )}
      </section>
    </main>
  );
}

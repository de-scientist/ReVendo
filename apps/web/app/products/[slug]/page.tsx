import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  type ProductOfferCondition,
  type PublicProductDetail,
  type PublicProductListItem,
  type PublicProductOffersResponse,
} from '@revendo/contracts';
import { OfferComparisonSection } from '../../../src/components/OfferComparisonSection';
import { Pagination } from '../../../src/components/Pagination';
import { ProductCard } from '../../../src/components/ProductCard';
import { ProductGallery } from '../../../src/components/ProductGallery';
import { Breadcrumbs } from '../../../src/components/ui/Breadcrumbs';
import {
  ApiClientError,
  fetchPublicProductBySlug,
  fetchPublicProductOffers,
  fetchPublicProducts,
} from '../../../src/lib/api-client';
import { getServerSessionUser } from '../../../src/lib/server-auth';
import { formatPriceRangeKes } from '../../../src/lib/format';

export const dynamic = 'force-dynamic';

type Params = Promise<{ slug: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function firstParam(val: string | string[] | undefined): string | undefined {
  if (Array.isArray(val)) return val[0];
  return val;
}

function minorToDecimalKes(minor: string): string {
  const value = BigInt(minor);
  const whole = value / 100n;
  const frac = (value % 100n).toString().padStart(2, '0');
  return `${whole}.${frac}`;
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug } = await params;
  try {
    const product = await fetchPublicProductBySlug(slug);
    const description = product.description.slice(0, 160);
    const primaryImage = product.media[0]?.url;

    return {
      title: `${product.name} (${product.brand.name} ${product.model})`,
      description,
      alternates: {
        canonical: `/products/${product.slug}`,
      },
      openGraph: {
        title: `${product.name} — ${product.brand.name}`,
        description,
        type: 'website',
        ...(primaryImage ? { images: [{ url: primaryImage, alt: product.name }] } : {}),
      },
    };
  } catch {
    return {
      title: 'Product Details',
    };
  }
}

const VALID_CONDITIONS = new Set<string>(['NEW', 'USED', 'REFURBISHED', 'OPEN_BOX']);
const VALID_OFFER_SORTS = new Set<string>(['price_asc', 'price_desc', 'newest']);

export default async function ProductDetailPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  const { slug } = await params;
  const rawQuery = await searchParams;
  const rawCondition = firstParam(rawQuery.offerCondition)?.trim().toUpperCase();
  const offerCondition =
    rawCondition && VALID_CONDITIONS.has(rawCondition)
      ? (rawCondition as ProductOfferCondition)
      : undefined;
  const rawSort = firstParam(rawQuery.offerSort)?.trim();
  const offerSort =
    rawSort && VALID_OFFER_SORTS.has(rawSort)
      ? (rawSort as 'price_asc' | 'price_desc' | 'newest')
      : 'price_asc';
  const offerPage = Math.max(
    1,
    Number.parseInt(firstParam(rawQuery.page) ?? '1', 10) || 1,
  );

  let product: PublicProductDetail;
  try {
    product = await fetchPublicProductBySlug(slug);
  } catch (err) {
    if (err instanceof ApiClientError && err.status === 404) {
      notFound();
    }
    throw err;
  }

  const [offersResult, relatedResult, sessionUser] = await Promise.all([
    fetchPublicProductOffers(slug, {
      page: offerPage,
      pageSize: 20,
      condition: offerCondition,
      sort: offerSort,
    }).catch(() => null as PublicProductOffersResponse | null),
    fetchPublicProducts({
      categorySlug: product.category.slug,
      page: 1,
      pageSize: 5,
      sort: 'newest',
    }).catch(() => null),
    getServerSessionUser(),
  ]);

  const offersRes = offersResult;
  const relatedProducts: PublicProductListItem[] = relatedResult
    ? relatedResult.data.filter((item) => item.id !== product.id).slice(0, 4)
    : [];

  const structuredData: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    description: product.description,
    brand: {
      '@type': 'Brand',
      name: product.brand.name,
    },
    model: product.model,
    ...(product.manufacturerPartNumber ? { mpn: product.manufacturerPartNumber } : {}),
    ...(product.gtin ? { gtin: product.gtin } : {}),
    ...(product.media.length > 0 ? { image: product.media.map((m) => m.url) } : {}),
    ...(product.offerSummary.offerCount > 0
      ? {
          offers: {
            '@type': 'AggregateOffer',
            priceCurrency: 'KES',
            lowPrice: minorToDecimalKes(product.offerSummary.lowestPriceMinor),
            highPrice: minorToDecimalKes(product.offerSummary.highestPriceMinor),
            offerCount: product.offerSummary.offerCount,
            availability: 'https://schema.org/InStock',
          },
        }
      : {}),
  };

  return (
    <main className="container catalogue-page">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />

      <Breadcrumbs
        items={[
          { label: 'Home', href: '/' },
          { label: 'Catalogue', href: '/products' },
          ...product.categoryPath.map((cat) => ({
            label: cat.name,
            href: `/products?category=${encodeURIComponent(cat.slug)}`,
          })),
          { label: product.name },
        ]}
      />

      <div className="product-detail-grid">
        <ProductGallery media={product.media} productName={product.name} />

        <div className="product-info-card">
          <p className="brand-label">
            <Link href={`/products?brand=${encodeURIComponent(product.brand.slug)}`}>
              {product.brand.name}
            </Link>
          </p>
          <h1 style={{ margin: '6px 0 8px' }}>{product.name}</h1>
          <div className="identifiers-list">
            <span>
              <strong>Model:</strong> {product.model}
            </span>
            {product.manufacturerPartNumber && (
              <span>
                <strong>MPN:</strong> {product.manufacturerPartNumber}
              </span>
            )}
            {product.gtin && (
              <span>
                <strong>GTIN:</strong> {product.gtin}
              </span>
            )}
          </div>

          <p className="product-card-price" style={{ fontSize: '1.35rem', marginTop: '12px' }}>
            {formatPriceRangeKes(
              product.offerSummary.lowestPriceMinor,
              product.offerSummary.highestPriceMinor,
            )}
          </p>
          <p className="product-card-offers">
            {product.offerSummary.offerCount}{' '}
            {product.offerSummary.offerCount === 1
              ? 'eligible vendor offer'
              : 'eligible vendor offers'}{' '}
            in stock
          </p>

          <div style={{ marginTop: '12px' }}>
            <a href="#vendor-offers" className="btn btn-primary btn-sm">
              Compare Vendor Offers ({product.offerSummary.offerCount})
            </a>
          </div>

          <div className="canonical-callout">
            <strong>Canonical Product Model:</strong> Specifications describe the shared model.
            Individual prices, conditions, stock, warranties, and return policies are set by each
            vendor offer below.
          </div>

          <p style={{ marginTop: '18px', whiteSpace: 'pre-line' }}>{product.description}</p>
        </div>
      </div>

      {product.specifications.length > 0 && (
        <section className="specs-section" aria-label="Technical specifications">
          <h2 className="section-heading">Specifications</h2>
          <table className="specs-table">
            <tbody>
              {product.specifications.map((spec) => (
                <tr key={spec.key}>
                  <th scope="row">{spec.label}</th>
                  <td>
                    {typeof spec.value === 'boolean'
                      ? spec.value
                        ? 'Yes'
                        : 'No'
                      : String(spec.value)}
                    {spec.unit ? ` ${spec.unit}` : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section id="vendor-offers" className="offers-section" aria-label="Vendor offers comparison">
        <div className="results-toolbar">
          <h2 className="section-heading" style={{ margin: 0 }}>
            Compare Vendor Offers ({offersRes?.total ?? product.offerSummary.offerCount})
          </h2>

          <form method="get" style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <label htmlFor="offer-condition" className="sr-only">
              Filter offers by condition
            </label>
            <select
              id="offer-condition"
              name="offerCondition"
              defaultValue={offerCondition ?? ''}
              className="filter-select"
              style={{ width: 'auto' }}
            >
              <option value="">All conditions</option>
              <option value="NEW">New</option>
              <option value="REFURBISHED">Refurbished</option>
              <option value="OPEN_BOX">Open Box</option>
              <option value="USED">Used</option>
            </select>

            <label htmlFor="offer-sort" className="sr-only">
              Sort offers
            </label>
            <select
              id="offer-sort"
              name="offerSort"
              defaultValue={offerSort}
              className="filter-select"
              style={{ width: 'auto' }}
            >
              <option value="price_asc">Price: Low to High</option>
              <option value="price_desc">Price: High to Low</option>
              <option value="newest">Newest Offers</option>
            </select>

            <button type="submit" className="btn-secondary btn-sm">
              Apply
            </button>
          </form>
        </div>

        {!offersRes ? (
          <div className="state-card error" role="alert">
            <p>Unable to load vendor offers right now.</p>
          </div>
        ) : offersRes.data.length === 0 ? (
          <div className="state-card">
            <p>No active offers match the selected condition filter.</p>
            <Link href={`/products/${product.slug}`} className="btn-secondary">
              Show all offers
            </Link>
          </div>
        ) : (
          <>
            <OfferComparisonSection
              offers={offersRes.data}
              productSlug={product.slug}
              isAuthenticated={Boolean(sessionUser)}
            />

            <Pagination
              page={offersRes.page}
              pageSize={offersRes.pageSize}
              total={offersRes.total}
              basePath={`/products/${product.slug}`}
              searchParams={{
                offerCondition,
                offerSort,
              }}
            />
          </>
        )}
      </section>

      {relatedProducts.length > 0 && (
        <section className="home-section" aria-label="Related products">
          <div className="section-header-row">
            <h2 className="section-heading" style={{ margin: 0 }}>
              More in {product.category.name}
            </h2>
            <Link
              href={`/products?category=${encodeURIComponent(product.category.slug)}`}
              className="section-link"
            >
              View category →
            </Link>
          </div>
          <div className="product-grid">
            {relatedProducts.map((item) => (
              <ProductCard key={item.id} product={item} />
            ))}
          </div>
        </section>
      )}
    </main>
  );
}

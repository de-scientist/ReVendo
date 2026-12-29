import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  type ProductOfferCondition,
  type PublicProductDetail,
  type PublicProductOffersResponse,
} from '@revendo/contracts';
import { AddToCartButton } from '../../../src/components/AddToCartButton';
import { Pagination } from '../../../src/components/Pagination';
import { ProductGallery } from '../../../src/components/ProductGallery';
import {
  ApiClientError,
  fetchPublicProductBySlug,
  fetchPublicProductOffers,
} from '../../../src/lib/api-client';
import { getServerSessionUser } from '../../../src/lib/server-auth';
import {
  formatConditionLabel,
  formatKes,
  formatPriceRangeKes,
  formatReturnPolicy,
  formatWarranty,
} from '../../../src/lib/format';

export const dynamic = 'force-dynamic';

type Params = Promise<{ slug: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function firstParam(val: string | string[] | undefined): string | undefined {
  if (Array.isArray(val)) return val[0];
  return val;
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug } = await params;
  try {
    const product = await fetchPublicProductBySlug(slug);
    return {
      title: `${product.name} (${product.brand.name} ${product.model})`,
      description: product.description.slice(0, 160),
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

  let offersRes: PublicProductOffersResponse | null = null;
  try {
    offersRes = await fetchPublicProductOffers(slug, {
      page: offerPage,
      pageSize: 20,
      condition: offerCondition,
      sort: offerSort,
    });
  } catch {
    offersRes = null;
  }

  const sessionUser = await getServerSessionUser();

  return (
    <main className="container catalogue-page">
      <nav className="breadcrumbs" aria-label="Breadcrumb">
        <Link href="/products">Catalogue</Link>
        {product.categoryPath.map((cat) => (
          <span key={cat.id}>
            {' / '}
            <Link href={`/products?category=${encodeURIComponent(cat.slug)}`}>
              {cat.name}
            </Link>
          </span>
        ))}
        <span>
          {' / '}
          <strong aria-current="page">{product.name}</strong>
        </span>
      </nav>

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
            {product.offerSummary.offerCount === 1 ? 'eligible vendor offer' : 'eligible vendor offers'}{' '}
            in stock
          </p>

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

      <section className="offers-section" aria-label="Vendor offers comparison">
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
            <div className="offers-list">
              {offersRes.data.map((offer) => (
                <article key={offer.id} className="offer-row">
                  <div>
                    <div className="offer-shop-header">
                      {offer.shop.logoMedia && (
                        <Image
                          src={offer.shop.logoMedia.url}
                          alt={offer.shop.logoMedia.altText ?? offer.shop.name}
                          width={offer.shop.logoMedia.width ?? 40}
                          height={offer.shop.logoMedia.height ?? 40}
                          className="shop-logo-sm"
                          unoptimized
                        />
                      )}
                      <div>
                        <Link
                          href={`/shops/${offer.shop.slug}`}
                          className="offer-shop-link"
                        >
                          {offer.shop.name}
                        </Link>
                        {(offer.shop.town || offer.shop.county) && (
                          <div style={{ fontSize: '0.82rem', color: 'var(--muted)' }}>
                            {[offer.shop.town, offer.shop.county].filter(Boolean).join(', ')}
                          </div>
                        )}
                      </div>
                    </div>

                    {offer.offerTitle && (
                      <p style={{ margin: '6px 0 4px', fontWeight: 700 }}>{offer.offerTitle}</p>
                    )}
                    {offer.offerDescription && (
                      <p style={{ margin: '4px 0', fontSize: '0.9rem', color: 'var(--muted)' }}>
                        {offer.offerDescription}
                      </p>
                    )}

                    {offer.media && offer.media.length > 0 && (
                      <div className="offer-media-strip">
                        {offer.media.map((img) => (
                          <Image
                            key={img.id}
                            src={img.url}
                            alt={img.altText ?? `${offer.shop.name} offer image`}
                            width={img.width ?? 120}
                            height={img.height ?? 90}
                            unoptimized
                          />
                        ))}
                      </div>
                    )}
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.88rem' }}>
                    <div>
                      <span className="condition-badge">
                        {formatConditionLabel(offer.condition)}
                      </span>
                    </div>
                    <div>
                      <strong>Availability:</strong> In stock ({offer.stockQuantity} available)
                    </div>
                    <div>
                      <strong>Warranty:</strong>{' '}
                      {formatWarranty(
                        offer.warrantyType,
                        offer.warrantyDurationMonths,
                        offer.warrantyDescription,
                      )}
                    </div>
                    <div>
                      <strong>Returns:</strong>{' '}
                      {formatReturnPolicy(
                        offer.returnPolicyType,
                        offer.returnWindowDays,
                        offer.returnPolicyDescription,
                      )}
                    </div>
                  </div>

                  <div className="offer-price-col">
                    <p className="offer-price">{formatKes(offer.priceMinor)}</p>
                    <p style={{ margin: '4px 0 10px', fontSize: '0.8rem', color: 'var(--muted)' }}>
                      SKU: {offer.vendorSku}
                    </p>
                    <AddToCartButton
                      productOfferId={offer.id}
                      maxStock={offer.stockQuantity}
                      isAuthenticated={Boolean(sessionUser)}
                      returnToPath={`/products/${product.slug}`}
                    />
                    <Link
                      href={`/shops/${offer.shop.slug}`}
                      className="btn-secondary btn-sm"
                      style={{ marginTop: '10px', display: 'inline-block' }}
                    >
                      Visit Shop
                    </Link>
                  </div>
                </article>
              ))}
            </div>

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
    </main>
  );
}

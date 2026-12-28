import type { Metadata } from 'next';
import Link from 'next/link';
import {
  type CategoryTreeNode,
  type ProductOfferCondition,
  type PublicBrandItem,
  type PublicProductListResponse,
  type PublicProductSort,
} from '@revendo/contracts';
import { CatalogueFilters } from '../../src/components/CatalogueFilters';
import { Pagination } from '../../src/components/Pagination';
import { ProductCard } from '../../src/components/ProductCard';
import {
  fetchPublicBrands,
  fetchPublicCategories,
  fetchPublicProducts,
} from '../../src/lib/api-client';
import { parseKesToMinor } from '../../src/lib/format';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Browse Catalogue',
  description:
    'Search and filter verified canonical products and compare vendor offers across Kenya on ReVendo.',
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function firstParam(val: string | string[] | undefined): string | undefined {
  if (Array.isArray(val)) return val[0];
  return val;
}

const VALID_CONDITIONS = new Set<string>(['NEW', 'USED', 'REFURBISHED', 'OPEN_BOX']);
const VALID_SORTS = new Set<string>(['relevance', 'newest', 'price_asc', 'price_desc', 'name_asc']);

export default async function ProductsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const raw = await searchParams;
  const search = firstParam(raw.search)?.trim().slice(0, 100) || undefined;
  const category = firstParam(raw.category)?.trim() || undefined;
  const brand = firstParam(raw.brand)?.trim() || undefined;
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
    rawSort && VALID_SORTS.has(rawSort) ? (rawSort as PublicProductSort) : undefined;

  const pageNum = Math.max(1, Number.parseInt(firstParam(raw.page) ?? '1', 10) || 1);

  let productsRes: PublicProductListResponse | null = null;
  let categories: CategoryTreeNode[] = [];
  let brands: PublicBrandItem[] = [];
  let loadError: string | null = null;

  if (
    minPriceMinor !== undefined &&
    maxPriceMinor !== undefined &&
    BigInt(minPriceMinor) > BigInt(maxPriceMinor)
  ) {
    loadError = 'Minimum price cannot exceed maximum price. Please adjust or clear your filters.';
  } else {
    try {
      const [pRes, cRes, bRes] = await Promise.all([
        fetchPublicProducts({
          page: pageNum,
          pageSize: 20,
          search,
          categorySlug: category,
          brandSlug: brand,
          minPriceMinor,
          maxPriceMinor,
          condition,
          sort,
        }),
        fetchPublicCategories(),
        fetchPublicBrands({ pageSize: 100, categorySlug: category }),
      ]);
      productsRes = pRes;
      categories = cRes.categories;
      brands = bRes.data;
    } catch (err) {
      loadError =
        err instanceof Error
          ? 'We could not load the product catalogue right now. Please try again.'
          : 'Unexpected error loading catalogue.';
    }
  }

  return (
    <main className="container catalogue-page">
      <div className="page-header">
        <h1>Public Catalogue</h1>
        <p className="page-subtitle">
          Browse canonical products and compare real offers from approved vendors in Kenya.
        </p>
      </div>

      <div className="catalogue-layout">
        <CatalogueFilters
          categories={categories}
          brands={brands}
          current={{
            search,
            category,
            brand,
            condition,
            minKes,
            maxKes,
            sort,
          }}
        />

        <section aria-label="Product results">
          {loadError || !productsRes ? (
            <div className="state-card error" role="alert">
              <h2>Unable to load catalogue</h2>
              <p>{loadError}</p>
              <Link href="/products" className="btn-primary">
                Retry
              </Link>
            </div>
          ) : productsRes.data.length === 0 ? (
            <div className="state-card">
              <h2>No matching products found</h2>
              <p>
                Try adjusting your search terms, category, brand, condition, or KES price range.
              </p>
              <Link href="/products" className="btn-primary">
                Clear all filters
              </Link>
            </div>
          ) : (
            <>
              <div className="results-toolbar">
                <p className="results-count">
                  <strong>{productsRes.total}</strong>{' '}
                  {productsRes.total === 1 ? 'product' : 'products'} available
                  {search ? ` for "${search}"` : ''}
                </p>
              </div>

              <div className="product-grid">
                {productsRes.data.map((product) => (
                  <ProductCard key={product.id} product={product} />
                ))}
              </div>

              <Pagination
                page={productsRes.page}
                pageSize={productsRes.pageSize}
                total={productsRes.total}
                basePath="/products"
                searchParams={{
                  search,
                  category,
                  brand,
                  condition,
                  minKes,
                  maxKes,
                  sort,
                }}
              />
            </>
          )}
        </section>
      </div>
    </main>
  );
}

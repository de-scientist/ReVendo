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
import { Breadcrumbs } from '../../src/components/ui/Breadcrumbs';
import {
  fetchPublicBrands,
  fetchPublicCategories,
  fetchPublicProducts,
} from '../../src/lib/api-client';
import { formatConditionLabel, parseKesToMinor } from '../../src/lib/format';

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

function buildFilterHref(
  base: Record<string, string | undefined>,
  omitKey: string,
): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(base)) {
    if (k === omitKey || !v) continue;
    params.set(k, v);
  }
  const qs = params.toString();
  return qs ? `/products?${qs}` : '/products';
}

function findCategoryName(nodes: CategoryTreeNode[], slug?: string): string | undefined {
  if (!slug) return undefined;
  for (const node of nodes) {
    if (node.slug === slug) return node.name;
    const child = findCategoryName(node.children, slug);
    if (child) return child;
  }
  return undefined;
}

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

  const activeCategoryName = findCategoryName(categories, category);
  const currentParams: Record<string, string | undefined> = {
    search,
    category,
    brand,
    condition,
    minKes,
    maxKes,
    sort,
  };
  const activeChips: Array<{ key: string; label: string }> = [];
  if (search) activeChips.push({ key: 'search', label: `Search: "${search}"` });
  if (category) activeChips.push({ key: 'category', label: `Category: ${activeCategoryName ?? category}` });
  if (brand) {
    const brandName = brands.find((b) => b.slug === brand)?.name ?? brand;
    activeChips.push({ key: 'brand', label: `Brand: ${brandName}` });
  }
  if (condition) activeChips.push({ key: 'condition', label: `Condition: ${formatConditionLabel(condition)}` });
  if (minKes) activeChips.push({ key: 'minKes', label: `Min: KSh ${minKes}` });
  if (maxKes) activeChips.push({ key: 'maxKes', label: `Max: KSh ${maxKes}` });

  return (
    <main className="container catalogue-page">
      <Breadcrumbs
        items={[
          { label: 'Home', href: '/' },
          activeCategoryName
            ? { label: 'Catalogue', href: '/products' }
            : { label: 'Catalogue' },
          ...(activeCategoryName ? [{ label: activeCategoryName }] : []),
        ]}
      />
      <div className="page-header">
        <h1>{activeCategoryName ?? 'Public Catalogue'}</h1>
        <p className="page-subtitle">
          Browse canonical products and compare real offers from approved vendors in Kenya.
        </p>
      </div>

      {activeChips.length > 0 && (
        <div className="active-filters-bar" aria-label="Active filters">
          {activeChips.map((chip) => (
            <Link
              key={chip.key}
              href={buildFilterHref(currentParams, chip.key)}
              className="filter-chip"
              aria-label={`Remove ${chip.label} filter`}
            >
              <span>{chip.label}</span>
              <span aria-hidden="true">×</span>
            </Link>
          ))}
          <Link href="/products" className="section-link" style={{ fontSize: '0.85rem' }}>
            Clear all
          </Link>
        </div>
      )}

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

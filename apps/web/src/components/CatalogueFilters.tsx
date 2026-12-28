'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import type { CategoryTreeNode, PublicBrandItem } from '@revendo/contracts';

interface CatalogueFiltersProps {
  categories: CategoryTreeNode[];
  brands: PublicBrandItem[];
  current: {
    search?: string;
    category?: string;
    brand?: string;
    condition?: string;
    minKes?: string;
    maxKes?: string;
    sort?: string;
  };
}

function flattenCategories(
  nodes: CategoryTreeNode[],
  depth = 0,
): Array<{ id: string; name: string; slug: string; depth: number; productCount: number }> {
  const out: Array<{ id: string; name: string; slug: string; depth: number; productCount: number }> = [];
  for (const node of nodes) {
    out.push({
      id: node.id,
      name: node.name,
      slug: node.slug,
      depth,
      productCount: node.productCount ?? 0,
    });
    if (node.children.length > 0) {
      out.push(...flattenCategories(node.children, depth + 1));
    }
  }
  return out;
}

export function CatalogueFilters({
  categories,
  brands,
  current,
}: CatalogueFiltersProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [searchValue, setSearchValue] = useState(current.search ?? '');
  const [minKes, setMinKes] = useState(current.minKes ?? '');
  const [maxKes, setMaxKes] = useState(current.maxKes ?? '');
  const [priceError, setPriceError] = useState<string | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const isFirstRender = useRef(true);

  useEffect(() => {
    setSearchValue(current.search ?? '');
  }, [current.search]);

  useEffect(() => {
    setMinKes(current.minKes ?? '');
    setMaxKes(current.maxKes ?? '');
  }, [current.minKes, current.maxKes]);

  const navigateWith = (updates: Record<string, string | undefined>) => {
    const params = new URLSearchParams();
    const merged: Record<string, string | undefined> = {
      search: current.search,
      category: current.category,
      brand: current.brand,
      condition: current.condition,
      minKes: current.minKes,
      maxKes: current.maxKes,
      sort: current.sort,
      ...updates,
    };
    for (const [k, v] of Object.entries(merged)) {
      if (v !== undefined && v.trim() !== '') {
        params.set(k, v.trim());
      }
    }
    const qs = params.toString();
    startTransition(() => {
      router.push(qs ? `/products?${qs}` : '/products');
    });
  };

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    const trimmed = searchValue.trim();
    if (trimmed === (current.search ?? '')) return;

    const timer = setTimeout(() => {
      navigateWith({ search: trimmed || undefined });
    }, 350);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchValue]);

  const applyPriceFilter = (e: React.FormEvent) => {
    e.preventDefault();
    setPriceError(null);
    const minNum = minKes.trim() ? Number(minKes.trim()) : undefined;
    const maxNum = maxKes.trim() ? Number(maxKes.trim()) : undefined;
    if (minNum !== undefined && (Number.isNaN(minNum) || minNum < 0)) {
      setPriceError('Minimum price must be a non-negative number.');
      return;
    }
    if (maxNum !== undefined && (Number.isNaN(maxNum) || maxNum < 0)) {
      setPriceError('Maximum price must be a non-negative number.');
      return;
    }
    if (minNum !== undefined && maxNum !== undefined && minNum > maxNum) {
      setPriceError('Minimum price cannot exceed maximum price.');
      return;
    }
    navigateWith({
      minKes: minKes.trim() || undefined,
      maxKes: maxKes.trim() || undefined,
    });
  };

  const flatCategories = flattenCategories(categories);
  const hasActiveFilters = Boolean(
    current.search ||
      current.category ||
      current.brand ||
      current.condition ||
      current.minKes ||
      current.maxKes,
  );

  return (
    <aside className="filters-sidebar" aria-label="Catalogue filters">
      <div className="filters-mobile-bar">
        <button
          type="button"
          className="btn-secondary"
          onClick={() => setMobileOpen((prev) => !prev)}
          aria-expanded={mobileOpen}
        >
          {mobileOpen ? 'Hide Filters' : 'Show Filters'}
        </button>
        {isPending && <span className="updating-pill">Updating…</span>}
      </div>

      <div className={`filters-panel ${mobileOpen ? 'open' : ''}`}>
        <div className="filter-group">
          <label htmlFor="catalogue-search" className="filter-label">
            Search
          </label>
          <input
            id="catalogue-search"
            type="search"
            className="filter-input"
            value={searchValue}
            onChange={(e) => setSearchValue(e.target.value)}
            placeholder="Name, brand, model, MPN..."
            maxLength={100}
          />
        </div>

        <div className="filter-group">
          <label htmlFor="catalogue-sort" className="filter-label">
            Sort by
          </label>
          <select
            id="catalogue-sort"
            className="filter-select"
            value={current.sort ?? (current.search ? 'relevance' : 'newest')}
            onChange={(e) => navigateWith({ sort: e.target.value })}
          >
            {current.search && <option value="relevance">Relevance</option>}
            <option value="newest">Newest</option>
            <option value="price_asc">Price: Low to High</option>
            <option value="price_desc">Price: High to Low</option>
            <option value="name_asc">Name: A–Z</option>
          </select>
        </div>

        <div className="filter-group">
          <label htmlFor="catalogue-condition" className="filter-label">
            Condition
          </label>
          <select
            id="catalogue-condition"
            className="filter-select"
            value={current.condition ?? ''}
            onChange={(e) => navigateWith({ condition: e.target.value || undefined })}
          >
            <option value="">All conditions</option>
            <option value="NEW">New</option>
            <option value="REFURBISHED">Refurbished</option>
            <option value="OPEN_BOX">Open Box</option>
            <option value="USED">Used</option>
          </select>
        </div>

        <div className="filter-group">
          <label htmlFor="catalogue-brand" className="filter-label">
            Brand
          </label>
          <select
            id="catalogue-brand"
            className="filter-select"
            value={current.brand ?? ''}
            onChange={(e) => navigateWith({ brand: e.target.value || undefined })}
          >
            <option value="">All brands</option>
            {brands.map((b) => (
              <option key={b.id} value={b.slug}>
                {b.name} ({b.productCount})
              </option>
            ))}
          </select>
        </div>

        <form className="filter-group" onSubmit={applyPriceFilter}>
          <span className="filter-label">Price range (KES)</span>
          <div className="price-inputs">
            <label htmlFor="min-kes" className="sr-only">
              Minimum price in KES
            </label>
            <input
              id="min-kes"
              type="number"
              min="0"
              step="1"
              placeholder="Min"
              className="filter-input"
              value={minKes}
              onChange={(e) => setMinKes(e.target.value)}
            />
            <span aria-hidden="true">–</span>
            <label htmlFor="max-kes" className="sr-only">
              Maximum price in KES
            </label>
            <input
              id="max-kes"
              type="number"
              min="0"
              step="1"
              placeholder="Max"
              className="filter-input"
              value={maxKes}
              onChange={(e) => setMaxKes(e.target.value)}
            />
          </div>
          {priceError && (
            <p className="filter-error" role="alert">
              {priceError}
            </p>
          )}
          <button type="submit" className="btn-secondary btn-sm">
            Apply price
          </button>
        </form>

        <div className="filter-group">
          <span className="filter-label">Categories</span>
          <ul className="category-filter-list">
            <li>
              <button
                type="button"
                className={`cat-link ${!current.category ? 'active' : ''}`}
                onClick={() => navigateWith({ category: undefined })}
              >
                All Categories
              </button>
            </li>
            {flatCategories.map((cat) => (
              <li key={cat.id} style={{ paddingLeft: `${cat.depth * 14}px` }}>
                <button
                  type="button"
                  className={`cat-link ${current.category === cat.slug ? 'active' : ''}`}
                  onClick={() => navigateWith({ category: cat.slug })}
                >
                  <span>{cat.name}</span>
                  <span className="cat-count">{cat.productCount}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>

        {hasActiveFilters && (
          <button
            type="button"
            className="btn-link-reset"
            onClick={() => {
              setSearchValue('');
              setMinKes('');
              setMaxKes('');
              setPriceError(null);
              startTransition(() => {
                router.push('/products');
              });
            }}
          >
            Clear all filters
          </button>
        )}
      </div>
    </aside>
  );
}

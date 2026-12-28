/**
 * Server-side API client foundation.
 *
 * Boundary rules (binding):
 * - Only import this module from Server Components, Server Actions, or Route Handlers.
 * - Never import it from Client Components — it carries no secrets itself, but
 *   keeps the base-URL + cookie-forwarding discipline in one audited place.
 * - Browser code must never call Prisma/PostgreSQL directly or read session cookies
 *   beyond what the server explicitly exposes.
 */

import type {
  CategoryTreeResponse,
  ProductOfferCondition,
  PublicBrandListResponse,
  PublicListBrandsQuery,
  PublicListProductsQuery,
  PublicProductDetail,
  PublicProductListResponse,
  PublicProductOffersResponse,
  PublicShopDetail,
  PublicShopListResponse,
  PublicShopProductsQuery,
  PublicShopProductsResponse,
} from '@revendo/contracts';

const API_BASE = (process.env.API_BASE_URL ?? 'http://localhost:3001/api/v1').replace(/\/$/, '');

export function apiUrl(path: string): string {
  const suffix = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE}${suffix}`;
}

export function buildQueryString(
  params: Record<string, string | number | boolean | undefined | null>,
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, String(value));
  }
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

export type ApiFetchOptions = RequestInit & { revalidateSeconds?: number };

export async function apiGet<T>(path: string, init?: ApiFetchOptions): Promise<T> {
  const { revalidateSeconds, ...rest } = init ?? {};
  const res = await fetch(apiUrl(path), {
    ...rest,
    method: 'GET',
    next: revalidateSeconds !== undefined ? { revalidate: revalidateSeconds } : undefined,
  });
  if (!res.ok) {
    throw new ApiClientError(`API request failed: ${res.status}`, res.status, path);
  }
  return (await res.json()) as T;
}

export class ApiClientError extends Error {
  readonly status: number;
  readonly path: string;
  constructor(message: string, status: number, path: string) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.path = path;
  }
}

export type HealthResponse = {
  status: 'ok';
  service: 'revendo-api';
  version: string;
  timestamp: string;
};

export function isApiOnline(err: unknown): boolean {
  return err instanceof ApiClientError && err.status < 500;
}

// ---------------------------------------------------------------- Public Catalogue API (Phase 3.6)

export async function fetchPublicProducts(
  query: Partial<PublicListProductsQuery> = {},
): Promise<PublicProductListResponse> {
  const qs = buildQueryString(query);
  return apiGet<PublicProductListResponse>(`/products${qs}`, { cache: 'no-store' });
}

export async function fetchPublicProductBySlug(
  slug: string,
): Promise<PublicProductDetail> {
  return apiGet<PublicProductDetail>(`/products/${encodeURIComponent(slug)}`, {
    cache: 'no-store',
  });
}

export async function fetchPublicProductOffers(
  slug: string,
  query: {
    page?: number;
    pageSize?: number;
    condition?: ProductOfferCondition;
    sort?: 'price_asc' | 'price_desc' | 'newest';
  } = {},
): Promise<PublicProductOffersResponse> {
  const qs = buildQueryString(query);
  return apiGet<PublicProductOffersResponse>(
    `/products/${encodeURIComponent(slug)}/offers${qs}`,
    { cache: 'no-store' },
  );
}

export async function fetchPublicCategories(): Promise<CategoryTreeResponse> {
  return apiGet<CategoryTreeResponse>('/categories', { cache: 'no-store' });
}

export async function fetchPublicBrands(
  query: Partial<PublicListBrandsQuery> = {},
): Promise<PublicBrandListResponse> {
  const qs = buildQueryString(query);
  return apiGet<PublicBrandListResponse>(`/brands${qs}`, { cache: 'no-store' });
}

export async function fetchPublicShops(
  query: {
    page?: number;
    pageSize?: number;
    county?: string;
    town?: string;
    search?: string;
    sort?: 'newest' | 'name_asc' | 'name_desc';
  } = {},
): Promise<PublicShopListResponse> {
  const qs = buildQueryString(query);
  return apiGet<PublicShopListResponse>(`/shops${qs}`, { cache: 'no-store' });
}

export async function fetchPublicShopBySlug(slug: string): Promise<PublicShopDetail> {
  return apiGet<PublicShopDetail>(`/shops/${encodeURIComponent(slug)}`, {
    cache: 'no-store',
  });
}

export async function fetchPublicShopProducts(
  slug: string,
  query: Partial<PublicShopProductsQuery> = {},
): Promise<PublicShopProductsResponse> {
  const qs = buildQueryString(query);
  return apiGet<PublicShopProductsResponse>(
    `/shops/${encodeURIComponent(slug)}/products${qs}`,
    { cache: 'no-store' },
  );
}

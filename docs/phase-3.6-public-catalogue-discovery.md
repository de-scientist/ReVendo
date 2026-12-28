# Phase 3.6 — Public Catalogue Discovery, Search, Filtering, Sorting & Product Details

## Overview

Phase 3.6 implements the read-only public catalogue discovery experience for **ReVendo** (Kenya-first multi-vendor marketplace operated by JB Mercantile), built on top of the accepted Phase 3.1–3.5 foundations.

A **canonical `Product`** represents a shared model (name, brand, model, MPN, GTIN, category hierarchy, specifications, and canonical media), while **individual `ProductOffer` records** represent vendor-specific listings (price in KES minor units, condition, stock quantity, warranty, return policy, offer media, and shop identity).

---

## Public Visibility Conditions

All public catalogue endpoints enforce defense-in-depth visibility:

- **Canonical Product**: `Product.status = ACTIVE`, `Brand.status = ACTIVE`, `Category.status = ACTIVE`, and **at least one eligible public offer** (`ACTIVE_PUBLIC_OFFER_WHERE`).
- **Product Offer (`ACTIVE_PUBLIC_OFFER_WHERE`)**:
  - `ProductOffer.status = ACTIVE`
  - `ProductOffer.stockQuantity > 0`
  - `Product.status = ACTIVE`
  - `Shop.status = ACTIVE`
  - `SellerProfile.status = APPROVED`
  - `User.status = ACTIVE`
- **Shop**: `Shop.status = ACTIVE`, `SellerProfile.status = APPROVED`, `User.status = ACTIVE`.
- **Media**: `MediaAsset.lifecycleStatus = READY` and `MediaAsset.moderationStatus = APPROVED`. Pending, rejected, failed, or deleted assets are never exposed.

---

## Public API Endpoints

### 1. `GET /api/v1/products`
Lists discoverable canonical products with derived multi-offer summaries.

**Query Parameters** (validated via `PublicListProductsQueryDto` & `PublicListProductsQuerySchema`):
- `search` (optional, max 100 chars, whitespace normalized)
- `categoryId` / `categorySlug` (resolves active category + active descendant categories)
- `brandId` / `brandSlug`
- `minPriceMinor` / `maxPriceMinor` (non-negative integer strings in KES minor units; validated `minPriceMinor <= maxPriceMinor`)
- `condition` (`NEW` | `USED` | `REFURBISHED` | `OPEN_BOX`)
- `inStock` (`true` | `false`)
- `shopId` / `shopSlug`
- `sort` (`relevance` | `newest` | `price_asc` | `price_desc` | `name_asc`)
- `page` (int >= 1, default 1) & `pageSize` (int 1..50, default 20)

**Example Request:**
```http
GET /api/v1/products?search=ThinkPad&condition=REFURBISHED&sort=price_asc&page=1&pageSize=20
```

**Sanitized Response Shape:**
```json
{
  "data": [
    {
      "id": "cm...",
      "name": "ThinkPad T14 Gen 5",
      "slug": "lenovo-thinkpad-t14-gen-5",
      "model": "ThinkPad T14 Gen 5",
      "manufacturerPartNumber": "21ML0012US",
      "brand": { "id": "cm...", "name": "Lenovo", "slug": "lenovo" },
      "category": { "id": "cm...", "name": "Laptops", "slug": "laptops" },
      "primaryMedia": {
        "id": "cm...",
        "url": "http://localhost:3001/api/v1/media/public/cm...",
        "altText": "ThinkPad T14 front view",
        "width": 1200,
        "height": 900,
        "mimeType": "image/png",
        "sortOrder": 0,
        "isPrimary": true
      },
      "offerSummary": {
        "offerCount": 2,
        "lowestPriceMinor": "12000000",
        "highestPriceMinor": "15000000",
        "currency": "KES",
        "inStock": true
      },
      "publishedAt": "2026-12-28T10:00:00.000Z"
    }
  ],
  "page": 1,
  "pageSize": 20,
  "total": 1,
  "totalPages": 1,
  "hasNextPage": false,
  "hasPreviousPage": false
}
```

### 2. `GET /api/v1/products/:productSlug`
Returns canonical product details, root-to-leaf active `categoryPath`, public `specifications` (matching the product's `CategoryAttributeDefinition` records), approved canonical `media[]`, and `offerSummary`. Returns `404` if the product is inactive, its brand/category is inactive, or it has zero eligible public offers.

### 3. `GET /api/v1/products/:productSlug/offers`
Returns paginated eligible `ProductOffer` records for the product, preserving each vendor's distinct price, condition, stock, warranty, return policy, offer-specific approved `media[]`, and shop summary (including approved `shop.logoMedia`).

### 4. `GET /api/v1/categories`
Returns the active category hierarchy with `productCount` per node (rolled up across active child categories), counting only discoverable public products that have at least one eligible public offer.

### 5. `GET /api/v1/brands`
Returns paginated `ACTIVE` brands with eligible public `productCount` (optionally filtered by `search`, `categoryId`, or `categorySlug`).

### 6. `GET /api/v1/shops/:slug/products`
Extended to support `search`, `categoryId`/`categorySlug`, `minPriceMinor`/`maxPriceMinor`, `condition`, `sort` (`newest`, `price_asc`, `price_desc`, `name_asc`), and pagination while preserving `ACTIVE_PUBLIC_SHOP_WHERE` and `ACTIVE_PUBLIC_OFFER_WHERE`.

---

## Search, Price Aggregation, Sorting & Pagination

- **Search**: Parameterized PostgreSQL `to_tsvector('english', ...)` + `websearch_to_tsquery('english', ...)` combined with escaped `ILIKE` matching across `Product.name`, `Product.model`, `Product.manufacturerPartNumber`, `Product.gtin`, `Product.description`, `Brand.name`, and `Category.name`.
- **Price Aggregation**: Canonical products do not store prices. `MIN(o."priceMinor")`, `MAX(o."priceMinor")`, and `COUNT(o."id")` are computed in PostgreSQL over eligible `ProductOffer` rows and serialized as decimal strings (`MinorUnitsSchema`, currency `KES`).
- **Sorting**:
  - `relevance`: `ts_rank_cd` + name/model/brand match boost (default when `search` is provided)
  - `newest`: `publishedAt DESC NULLS LAST, createdAt DESC` (default when `search` is omitted)
  - `price_asc` / `price_desc`: `lowestPriceMinor ASC` / `DESC`
  - `name_asc`: `Product.name ASC`
  - All sorts include deterministic secondary ordering (`Product.id ASC`) to prevent duplicate or skipped records across pages.
- **Pagination**: Bounded offset pagination (`page >= 1`, `pageSize` 1..50 for products/shop-products, 1..100 for brands) with `total`, `totalPages`, `hasNextPage`, and `hasPreviousPage`.

---

## Database Indexes (`20261228190000_phase3_6_public_catalogue_indexes`)

1. `Product_public_search_fts_idx`: Partial GIN `to_tsvector('english', ...)` index on `Product` where `status = 'ACTIVE'`.
2. `ProductOffer_public_active_instock_idx`: Partial composite index on `ProductOffer ("productId", "priceMinor", "condition", "shopId")` where `status = 'ACTIVE' AND "stockQuantity" > 0`.
3. `Product_public_active_published_idx`: Partial index on `Product ("publishedAt" DESC, "createdAt" DESC, "id" ASC)` where `status = 'ACTIVE'`.

---

## Frontend Routes & Components (`apps/web`)

- `/` (`app/page.tsx`): Marketplace landing page with category quick-links.
- `/products` (`app/products/page.tsx`): Catalogue discovery page with `CatalogueFilters` (debounced search, category tree, brand filter, condition filter, KES price range, sort), `ProductCard` grid, and `Pagination`.
- `/products/[slug]` (`app/products/[slug]/page.tsx`): Canonical product detail page with `ProductGallery`, specifications table, and filterable/sortable vendor offer comparison.
- `/shops` (`app/shops/page.tsx`): Approved vendor shops directory.
- `/shops/[slug]` (`app/shops/[slug]/page.tsx`): Individual shop storefront with banner, logo, location, and shop-scoped offer filtering/sorting/pagination.

## Known Limitations & Out-of-Scope Items

- Shopping cart, checkout, orders, payments (M-Pesa/Paybill/bank), commissions, and fulfilment are intentionally out of scope (Phase 3.7+).
- Full-text search uses PostgreSQL built-in `english` text search configuration rather than an external search engine.

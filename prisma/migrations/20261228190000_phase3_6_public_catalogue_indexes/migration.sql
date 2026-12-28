-- Phase 3.6: Public Catalogue Discovery, Search, Filtering & Sorting Indexes
-- Forward-only, non-destructive index additions for PostgreSQL.

-- 1. Partial GIN full-text search index on ACTIVE canonical products.
-- Matches to_tsvector('english', ...) queries in PublicProductsService.
CREATE INDEX "Product_public_search_fts_idx"
ON "Product"
USING GIN (
  to_tsvector(
    'english',
    coalesce("name", '') || ' ' ||
    coalesce("model", '') || ' ' ||
    coalesce("manufacturerPartNumber", '') || ' ' ||
    coalesce("gtin", '') || ' ' ||
    coalesce("description", '')
  )
)
WHERE "status" = 'ACTIVE';

-- 2. Partial composite index on ACTIVE, in-stock ProductOffer rows.
-- Accelerates offer-summary aggregation (MIN/MAX priceMinor, COUNT) and
-- condition/price/shop filtering without scanning draft/archived/zero-stock rows.
CREATE INDEX "ProductOffer_public_active_instock_idx"
ON "ProductOffer" ("productId", "priceMinor", "condition", "shopId")
WHERE "status" = 'ACTIVE' AND "stockQuantity" > 0;

-- 3. Partial index on ACTIVE products for newest-first deterministic pagination.
CREATE INDEX "Product_public_active_published_idx"
ON "Product" ("publishedAt" DESC, "createdAt" DESC, "id" ASC)
WHERE "status" = 'ACTIVE';

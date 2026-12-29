-- Phase 6.2: Cart Validation & Price Observation (forward-only, strictly additive)

ALTER TABLE "CartItem"
ADD COLUMN "observedUnitPriceMinor" BIGINT,
ADD COLUMN "priceObservedAt" TIMESTAMP(3),
ADD COLUMN "priceAcknowledgedAt" TIMESTAMP(3);

-- Backfill existing cart items with their current offer price
UPDATE "CartItem" ci
SET
  "observedUnitPriceMinor" = po."priceMinor",
  "priceObservedAt" = ci."createdAt"
FROM "ProductOffer" po
WHERE ci."productOfferId" = po."id"
  AND ci."observedUnitPriceMinor" IS NULL;

-- Ensure non-negative observed price when present
ALTER TABLE "CartItem"
ADD CONSTRAINT "CartItem_observedUnitPriceMinor_check"
CHECK ("observedUnitPriceMinor" IS NULL OR "observedUnitPriceMinor" >= 0);

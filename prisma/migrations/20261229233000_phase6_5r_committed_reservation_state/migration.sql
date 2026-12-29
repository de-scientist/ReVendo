-- Phase 6.5-R: Payment and Inventory Lifecycle Integrity
-- Add COMMITTED state to InventoryReservationStatus and committedAt timestamp
-- to distinguish payment-confirmed stock commitments from physical fulfillment consumption.

ALTER TYPE "InventoryReservationStatus" ADD VALUE IF NOT EXISTS 'COMMITTED';

ALTER TABLE "InventoryReservation"
  ADD COLUMN IF NOT EXISTS "committedAt" TIMESTAMP(3);

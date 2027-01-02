# ReVendo Marketplace Operations Runbook

**Phase:** 7.4 — Production Readiness & Operational Hardening

## 1. Operational Workflows & Controls

| Workflow | Operational Control | Required Admin Permission | Policy / Owner Dependency |
| --- | --- | --- | --- |
| **Vendor Onboarding & Approval** | Review KYC/business docs, approve or reject application | `ADMIN_VENDOR_REVIEW`, `ADMIN_VENDOR_APPROVE` | Verification criteria & SLA (Owner) |
| **Shop Suspension** | Suspend shop (`POST /admin/shops/:id/suspend`) with audit reason | `ADMIN_VENDOR_SUSPEND` | Suspension/appeal policy (Owner) |
| **Catalogue & Media Moderation** | Moderate canonical products, offers, and `MediaAsset` items | `ADMIN_CATALOGUE_MODERATE` | Prohibited items policy (Owner/Legal) |
| **Inventory Discrepancies** | Inspect `ProductOffer` `stockQuantity` vs `reservedQuantity` and `InventoryReservation` | `ADMIN_ORDER_READ`, `ADMIN_OPERATIONS_READ` | Oversell/discrepancy resolution SOP |
| **Order Cancellations & Fulfillment** | Intervene on stuck orders, fulfillment failures, pickup exceptions | `ADMIN_ORDER_INTERVENE`, `ADMIN_FULFILLMENT_MANAGE` | Delivery & pickup SLA (`SLA_*_HOURS`) |
| **Returns & Customer Disputes** | Review return evidence, resolve disputes; restocking remains manual | `ADMIN_RETURN_REVIEW`, `ADMIN_DISPUTE_RESOLVE` | Return window (`RETURN_DEFAULT_WINDOW_DAYS` provisional) |
| **Vendor Settlement Queries** | Inspect ledger, holds, and settlement batches; maker/checker approval | `ADMIN_FINANCE_READ`, `ADMIN_FINANCE_PREPARE`, `ADMIN_FINANCE_APPROVE` | Settlement hold hours (`SETTLEMENT_DEFAULT_HOLD_HOURS` provisional) |

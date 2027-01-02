# ReVendo Owner, Legal, Accounting & Provider Decisions Register

**Phase:** 7.4 — Production Readiness & Operational Hardening  
**Purpose:** Explicit record of all unresolved business, legal, accounting, and external provider dependencies blocking production launch.

| ID | Category | Decision / Dependency | Current Provisional / Safe State | Required Owner / External Action |
| --- | --- | --- | --- | --- |
| **OD-01** | Business | Delivery pricing model & fee calculation | `deliveryTotalMinor = null` | Approve delivery fee rules |
| **OD-02** | Business | Payment processing fee absorption (buyer vs vendor vs marketplace) | `paymentFeeMinor = null` | Approve fee allocation policy |
| **OD-03** | Business | Commission rate schedule per category/vendor | Configured via `CommissionRule` defaults | Confirm commercial commission rates |
| **OD-04** | Business | Backup RPO / RTO and retention targets | Unapproved (proposed options in `DATABASE_BACKUP_AND_RECOVERY.md`) | Approve RPO, RTO, and backup budget |
| **OD-05** | Business | Inventory reservation TTL (`INVENTORY_RESERVATION_TTL_SECONDS`) | Provisional `900s` (15 min) | Approve reservation expiry window |
| **OD-06** | Business | Delivery fee commission treatment | Unresolved | Approve delivery commission rules |
| **OD-07** | Business | Return window (`RETURN_DEFAULT_WINDOW_DAYS`) & settlement hold (`SETTLEMENT_DEFAULT_HOLD_HOURS`) | Provisional `7` days / `0` hours | Approve return & settlement hold policies |
| **OD-08** | Operations | SLA thresholds (`SLA_FULFILLMENT_*`, `SLA_RETURN_*`, `SLA_DISPUTE_*`) | Unset (`undefined`) | Approve operational SLA hours |
| **ACC-01** | Accounting | Phase 6.8 payment-capture journal classification & full Chart of Accounts mapping | Unapproved (`PAYOUTS_LIVE_ENABLED=false`) | Independent accounting sign-off |
| **LEG-01** | Legal | Kenya Data Protection Act (2019) privacy policy, breach notification timelines, and retention | Marked for Kenyan legal review | Kenyan legal counsel review |
| **LEG-02** | Legal/Tax | VAT / KRA eTIMS invoicing obligations | `taxTotalMinor = null` | Tax/legal counsel sign-off |
| **LEG-03** | Legal/Tax | Withholding tax on vendor settlements/commissions | Unresolved | Tax/legal counsel sign-off |
| **PRV-01** | Provider | Safaricom Daraja Production Paybill/Till, Consumer Key/Secret, Passkey, B2C approval, IP allow-list | `PAYMENTS_LIVE_ENABLED=false` | Complete Safaricom Go-Live & KYC |
| **PRV-02** | Provider | Production Hosting, Managed PostgreSQL, Managed Redis, Cloudinary, SMTP & Domain/TLS | Local/CI only | Provision & fund production accounts |

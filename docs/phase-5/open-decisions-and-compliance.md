# Phase 5 — Open Decisions, Legal & Provider Dependencies

Phase 5 deliberately separates technical architecture from unresolved commercial, legal, tax, and payment-provider policies. **None of the items below may be guessed or silently hardcoded in Phase 6+.**

---

## 1. Decisions Requiring JB Mercantile Owner Approval

| ID | Topic | Options / Default Proposed | Impacted Domain |
|---|---|---|---|
| **OD-01** | **Delivery Fee Commission** | Proposed: `0%` (non-commissionable). Alternative: configurable % on platform-arranged delivery. | Commission Engine, Ledger |
| **OD-02** | **Payment Processing Fee Absorption** | Confirmed initial intention: `PLATFORM_ABSORBED`. Needs budget review once Daraja & Bank tariffs are finalized. | Ledger, Settlements |
| **OD-03** | **Minimum Settlement Hold** | Confirmed target: `3 days` (72h) after buyer confirmation. Confirm exact hours and whether business days or calendar days apply. | Settlements |
| **OD-04** | **Buyer Auto-Confirmation Window** | Proposed: `7 days` after vendor marks `DELIVERED` with proof, if buyer takes no action. Needs owner sign-off. | Fulfilment, Settlements |
| **OD-05** | **Reservation Expiry Windows** | Proposed: `15 min` for M-Pesa STK Push; `24 hours` for M-Pesa Paybill / Bank Transfer. | Inventory, Checkout |
| **OD-06** | **Vendor-Specific Delivery Fee Model** | Proposed: Vendor-configured flat/county-tier delivery fee per `Shop` in MVP, before third-party courier APIs. | Checkout, Fulfilment |
| **OD-07** | **Minimum Payout Threshold** | Proposed: `KSh 1,000.00` (`100,000` minor units) minimum settlement payout to avoid micro-disbursement fees. | Settlements |

---

## 2. Kenyan Legal, Regulatory & Tax Validations Required

| ID | Area | Question / Risk | Required Action |
|---|---|---|---|
| **LEG-01** | **CBK / National Payment System Act** | Holding buyer funds in JB Mercantile accounts for 3+ days before paying vendors may require PSP licensing, trust/escrow account structuring, or licensed aggregator partnership. | Obtain Kenyan fintech/regulatory legal opinion before enabling live payments (`PAYMENTS_LIVE_ENABLED`). |
| **LEG-02** | **KRA VAT & Digital Marketplace Supply (DMS)** | Clarify VAT treatment (16%) on: (a) platform commission invoices to vendors, (b) gross merchandise value, and (c) eTIMS integration requirements. | Tax advisor review; add `taxMinor` / `vatSnapshot` fields if required before Phase 6 go-live. |
| **LEG-03** | **Withholding Tax / Digital Service Tax** | Confirm whether JB Mercantile must withhold tax on vendor payouts or commission settlements. | Tax advisor sign-off; ledger supports `ADJUSTMENT` / `TAX_WITHHELD` account types. |
| **LEG-04** | **Kenya Consumer Protection Act (CPA)** | Mandatory statutory rights for defective/counterfeit/DOA electronics regardless of vendor `ReturnPolicyType = NOT_ACCEPTED`. | Legal review of return & dispute override rules (`ADMIN_OVERRIDE`). |
| **LEG-05** | **Data Protection Act (Kenya, 2019)** | Retention periods for financial/order records (typically 7 years for KRA) vs. buyer PII minimization and deletion/anonymization requests. | Define PII anonymization policy that preserves immutable `OrderItem` / `LedgerEntry` IDs. |

---

## 3. Payment Provider Validations Required

| ID | Provider / Rail | Validation Required |
|---|---|---|
| **PROV-01** | **Safaricom Daraja (STK Push)** | Confirm shortcode type (Paybill vs. Buy Goods/Till), callback IP allowlisting/signature verification, timeout behavior, and `ResultCode` mapping. |
| **PROV-02** | **Safaricom Daraja (Paybill / C2B)** | Confirm account reference (`BillRefNumber`) format (e.g., `RV-<CheckoutGroupCode>`), validation/confirmation URL SLAs, and unmatched payment handling. |
| **PROV-03** | **Safaricom Daraja (B2C Payouts)** | Confirm B2C initiator credentials, security credential encryption, daily limits, and B2C fee schedule. |
| **PROV-04** | **Bank Transfer** | Confirm JB Mercantile bank account(s), reference format, and whether MVP uses manual finance verification or bank statement webhook/API integration. |

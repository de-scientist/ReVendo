# Phase 5 — Commission Engine & Double-Entry Financial Ledger (Domains F & G1)

---

## PART 1 — DOMAIN F: CONFIGURABLE COMMISSION ENGINE

### 1. Rule Model (`CommissionRule`)
Commission is never hardcoded. `CommissionRule` rows are **versioned** and **effective-dated**:
- `scope`: `GLOBAL_DEFAULT` | `CATEGORY` | `VENDOR` | `VENDOR_CATEGORY`
- `sellerProfileId` (nullable), `categoryId` (nullable)
- `rateBps`: `Int` (basis points; `1000` = `10.00%`, `0` = `0%`, max `10000`)
- `fixedFeeMinor`: `BigInt` (default `0n`; supports future fixed per-item/per-order fees)
- `applyToDelivery`: `Boolean` (default `false` — delivery is non-commissionable by default)
- `currency`: `CHAR(3)` (default `'KES'`)
- `version`: `Int` (monotonically incremented per scope)
- `priority`: `Int` (explicit tie-breaker)
- `effectiveFrom`: `DateTime` (UTC), `effectiveTo`: `DateTime?` (UTC, null = open-ended)
- `isActive`: `Boolean`

### 2. Deterministic Rule Precedence (Conflict Resolution)
At checkout time (`T = now()`), for each `OrderItem` (given `sellerProfileId`, `categoryId`, `currency`):
Filter active rules where `effectiveFrom <= T AND (effectiveTo IS NULL OR effectiveTo > T) AND currency = item.currency`.
Select the highest-precedence match in strict order:
1. **`VENDOR_CATEGORY`** (specific vendor + specific category or ancestor category, nearest category depth wins)
2. **`VENDOR`** (vendor-specific override)
3. **`CATEGORY`** (category-specific rule; nearest category ancestor in `Category.parentId` tree wins)
4. **`GLOBAL_DEFAULT`** (initial baseline: **10%** = `1000 bps`, `fixedFeeMinor = 0`)

If multiple active rules exist at the same specificity tier, the rule with highest `priority` (then latest `effectiveFrom`, then highest `version`) wins.

### 3. Deterministic Calculation & Rounding
- **Formula (in `BigInt`, `HALF_UP` rounding):**
  $$\text{lineSubtotalMinor} = \text{unitPriceMinor} \times \text{BigInt}(\text{quantity})$$
  $$\text{percentageCommissionMinor} = \frac{(\text{lineSubtotalMinor} \times \text{BigInt}(\text{rateBps})) + 5000n}{10000n}$$
  $$\text{commissionMinor} = \min(\text{lineSubtotalMinor}, \text{percentageCommissionMinor} + \text{fixedFeeMinor})$$
  $$\text{vendorProceedsMinor} = \text{lineSubtotalMinor} - \text{commissionMinor}$$

- **Worked Example (Confirmed 10% Baseline):**
  - `unitPriceMinor = 10_000_000n` (KSh 100,000.00), `quantity = 1`, `rateBps = 1000`, `fixedFeeMinor = 0n`
  - `percentageCommissionMinor = (10_000_000n * 1000n + 5000n) / 10000n = 1_000_000n` (**KSh 10,000.00**)
  - `vendorProceedsMinor = 10_000_000n - 1_000_000n = 9_000_000n` (**KSh 90,000.00**)
  - Delivery fee (e.g., `KSh 500.00 = 50_000n`): `deliveryCommissionMinor = 0n` (excluded unless explicitly configured).

- **Immutability:** The selected rule and computed amounts are persisted in `CommissionSnapshot` linked 1:1 to `OrderItem`. Subsequent edits to `CommissionRule` create a new version and never touch existing `CommissionSnapshot`s.

---

## PART 2 — DOMAIN G1: DOUBLE-ENTRY FINANCIAL LEDGER

### 1. Why Double-Entry Accounting?
A mutable `vendor.balanceMinor` column is **forbidden** as the financial source of truth because single-column updates hide *why* money changed, cannot detect drift, and fail auditability.

ReVendo uses an **immutable, balanced double-entry ledger**:
- Every financial event creates one `LedgerTransaction` containing `>= 2` `LedgerEntry` rows (`DEBIT` and `CREDIT`).
- **Fundamental Invariant (enforced in application service + DB trigger/check on transaction close):**
  $$\sum \text{DEBIT}_{\text{minor}} = \sum \text{CREDIT}_{\text{minor}} \quad \text{per } (\text{ledgerTransactionId}, \text{currency})$$
- **Idempotency:** `LedgerTransaction.sourceKey` has a `UNIQUE` constraint (e.g., `PAYMENT_CONFIRM:pi_123`, `REFUND_COMPLETE:ref_456`, `PAYOUT_COMPLETE:pay_789`) so duplicate event processing can never double-post.
- **No Edits / No Deletes:** `LedgerTransaction` and `LedgerEntry` are append-only. Mistakes are corrected exclusively via a compensating `REVERSAL` `LedgerTransaction` referencing `reversesTransactionId`.

### 2. Chart of Accounts (`FinancialAccount`)

| Account Code / Type | Normal Balance | Owner | Purpose |
|---|---|---|---|
| `PLATFORM_CLEARING_RECEIVABLE` | Debit (Asset) | Platform | Funds confirmed by payment provider awaiting/in bank/M-Pesa |
| `PLATFORM_COMMISSION_REVENUE` | Credit (Revenue) | Platform | Commission earned by JB Mercantile |
| `PLATFORM_PROCESSING_FEE_EXPENSE` | Debit (Expense) | Platform | M-Pesa / Bank processing fees absorbed by JB Mercantile |
| `PLATFORM_DELIVERY_CLEARING` | Credit (Liability/Rev) | Platform | Delivery fees collected (if platform-collected; passed to vendor or courier) |
| `VENDOR_PENDING_PROCEEDS` | Credit (Liability) | Vendor (`sellerProfileId`) | Earned proceeds held during fulfilment + 3-day hold |
| `VENDOR_AVAILABLE_PAYABLE` | Credit (Liability) | Vendor (`sellerProfileId`) | Cleared proceeds eligible for `VendorSettlement` |
| `VENDOR_ADJUSTMENTS` | Credit/Debit | Vendor (`sellerProfileId`) | Admin adjustments, penalties, or fee recoveries |
| `REFUND_LIABILITY` | Credit (Liability) | Platform / Vendor | Approved refunds pending/in-flight to buyer |

### 3. Example Balanced Ledger Postings (KSh 100,000 Order + KSh 500 Delivery, 10% Commission)

**Event A: Buyer Payment Confirmed (`KSh 100,500.00 = 10,050,000` minor units)**
1. `DEBIT` `PLATFORM_CLEARING_RECEIVABLE` — `10,050,000`
2. `CREDIT` `PLATFORM_COMMISSION_REVENUE` — `1,000,000` (10% of KSh 100,000)
3. `CREDIT` `VENDOR_PENDING_PROCEEDS (Vendor A)` — `9,050,000` (KSh 90,000 merchandise + KSh 500 vendor-fulfilled delivery)
*(Sum Debits `10,050,000` === Sum Credits `10,050,000`)*

**Event B: Payment Processing Fee Recorded (e.g., KSh 150 M-Pesa fee, `PLATFORM_ABSORBED`)**
1. `DEBIT` `PLATFORM_PROCESSING_FEE_EXPENSE` — `15,000`
2. `CREDIT` `PLATFORM_CLEARING_RECEIVABLE` (or `PROVIDER_FEE_PAYABLE`) — `15,000`
*(Vendor proceeds remain untouched at `9,050,000`!)*

**Event C: Settlement Hold Clears (3+ days after buyer confirmation)**
1. `DEBIT` `VENDOR_PENDING_PROCEEDS (Vendor A)` — `9,050,000`
2. `CREDIT` `VENDOR_AVAILABLE_PAYABLE (Vendor A)` — `9,050,000`

**Event D: Payout Completed to Vendor A**
1. `DEBIT` `VENDOR_AVAILABLE_PAYABLE (Vendor A)` — `9,050,000`
2. `CREDIT` `PLATFORM_CLEARING_RECEIVABLE` (Cash/M-Pesa B2C Out) — `9,050,000`

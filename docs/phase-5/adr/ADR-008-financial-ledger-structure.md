# ADR-008: Financial Ledger Structure

**Status:** Accepted (Phase 5)  
**Domain:** Financial Ledger (Domain G1)

## Context
ReVendo handles buyer payments, platform commission, absorbed payment processing fees, delivery amounts, vendor pending/available proceeds, refunds, and payouts.

## Problem
How should financial state and vendor balances be stored to guarantee auditability and prevent silent drift?

## Options Considered
1. **Mutable Vendor Balance Column (`SellerProfile.balanceMinor`):** Increment/decrement a single column on events.
   - *Pros:* Simple `SELECT balanceMinor`.
   - *Cons:* Unauditable, prone to race conditions/drift, cannot explain discrepancies or track pending vs. available vs. absorbed fees.
2. **Single-Entry Transaction Log:** Append-only list of signed `+`/`-` amounts per vendor.
   - *Pros:* Better history than mutable column.
   - *Cons:* Does not enforce zero-sum conservation across platform clearing, commission revenue, fee expense, and vendor liability.
3. **Immutable Double-Entry Financial Ledger (`FinancialAccount` + `LedgerTransaction` + `LedgerEntry`):** Every transaction has balanced `DEBIT` and `CREDIT` entries (`SUM(DEBIT) == SUM(CREDIT)`) with unique `sourceKey`.
   - *Pros:* Accounting-grade integrity, zero-sum verification, clean separation of `VENDOR_PENDING_PROCEEDS` vs. `VENDOR_AVAILABLE_PAYABLE` vs. `PLATFORM_PROCESSING_FEE_EXPENSE`, reversal-only corrections.
   - *Cons:* Higher implementation discipline; requires periodic balance-cache or indexed aggregation for fast dashboard reads.

## Recommended Decision
Adopt **Option 3: Immutable Double-Entry Financial Ledger**.

## Consequences & Risks
- Vendor balances are computed from `LedgerEntry` sums (optionally cached in a read-model materialized view, never as source of truth).
- `LedgerTransaction.sourceKey` prevents duplicate postings.

## Future Migration Considerations
Exports cleanly to external accounting/ERP systems (e.g., QuickBooks, Xero, or KRA eTIMS reconciliation) via `LedgerTransaction` journal feeds.

# ReVendo Financial Operational Readiness

**Phase:** 7.4 — Production Readiness & Operational Hardening  
**Live Financial Flags:** `PAYMENTS_LIVE_ENABLED=false`, `REFUNDS_LIVE_ENABLED=false`, `PAYOUTS_LIVE_ENABLED=false`, `PAYMENT_PRODUCTION_AUTHORIZED=false`

## 1. Financial Architecture Safeguards

- **Minor-Unit Money:** All monetary amounts use integer minor units (`BigInt`, KES).
- **Immutable Double-Entry Ledger:** `JournalEntry` and `JournalLine` enforce balanced debits and credits and database-level immutability once `POSTED`.
- **Evidence-First Payments:** Browser redirects never mark an order paid. Webhooks (`/api/v1/payments/webhooks/mpesa`) persist `PaymentEvent` first, enforce idempotency, and corroborate with provider status queries.
- **Refunds & Returns Separation:** Refund authorization (`Refund`) is distinct from refund execution (`RefundExecutionAdapter`), and return receipt/inspection is distinct from restocking (`no automatic restocking`).
- **Settlements & Payouts Separation:** Settlement eligibility/hold enforcement, maker/checker approval (`ADMIN_FINANCE_PREPARE` vs `ADMIN_FINANCE_APPROVE`), `PayoutInstruction` creation, and payout execution (`PAYOUTS_LIVE_ENABLED=false`) are strictly separated.

## 2. Unresolved Phase 6.8 Accounting Dependency

**CRITICAL BLOCKER FOR LIVE FINANCIAL ACTIVATION:**  
The Phase 6.8 payment-capture journal classification (whether gross customer payment capture is classified as marketplace revenue vs. pass-through/clearing liability) remains **unresolved** and subject to independent accounting review. Before enabling `PAYMENTS_LIVE_ENABLED=true`, qualified accounting counsel must formally approve the ledger mapping for:
1. Vendor liabilities
2. Marketplace commission revenue
3. Customer payments & clearing accounts
4. Payment-provider fees (M-Pesa / bank)
5. Delivery charges
6. Refunds
7. Chargebacks and reversals
8. Settlement obligations

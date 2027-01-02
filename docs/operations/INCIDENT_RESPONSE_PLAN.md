# ReVendo Incident Response Plan

**Phase:** 7.4 — Production Readiness & Operational Hardening

## 1. Severity Classification

- **SEV-1 (Critical):** Total API/Web outage, PostgreSQL unavailability, active data breach, confirmed financial ledger/payment/payout integrity violation, or admin privilege compromise.
- **SEV-2 (High):** Redis/worker outage, outbox/dead-letter backlog, reconciliation discrepancy, or partial marketplace degradation.
- **SEV-3 (Medium):** Non-critical feature defect or isolated vendor/buyer workflow error with workaround.

## 2. Standard Incident Lifecycle

Every incident follows: **Detection -> Initial Severity Assessment -> Immediate Containment -> Evidence Preservation -> Investigation -> Recovery -> Verification -> Escalation & Communication -> Post-Incident Closure.**

## 3. Evidence Preservation & Legal Notice

- Preserve `AuditLog`, `OutboxEvent`, `JobExecution`, `PaymentEvent`, `JournalEntry`, and redacted application logs before mutating state.
- **Legal Notification:** Data breach or personal data incident notification obligations (e.g., under the Kenya Data Protection Act, 2019) are **marked for Kenyan legal counsel review**—do not invent statutory notification deadlines operationally.

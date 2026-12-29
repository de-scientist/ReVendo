# ADR-006: Payment Event Processing

**Status:** Accepted (Phase 5)  
**Domain:** Payment Architecture (Domain E)

## Context
Payment providers send asynchronous webhooks (Daraja callbacks) that can arrive duplicated, out of order, delayed, or under transient DB load.

## Problem
How should inbound payment callbacks and status polls be persisted and processed safely?

## Options Considered
1. **Synchronous Inline Processing in Webhook Controller:** Parse webhook, update order, post ledger, send emails, then return `200 OK`.
   - *Pros:* Simple control flow.
   - *Cons:* Slow response risks provider webhook timeouts/retries; transient errors lose events; hard to replay.
2. **Persist-First `PaymentEvent` + Asynchronous Idempotent Worker (BullMQ):** Validate authenticity, insert `PaymentEvent` (`UNIQUE(provider, providerEventId)`), return `200 OK`, enqueue `payment-event.process` job.
   - *Pros:* Fast webhook ACK, full audit log of raw payloads, safe retries, dead-letter queue visibility, immune to duplicate callbacks.
   - *Cons:* Requires BullMQ worker and `queryTransaction` fallback for delayed callbacks.

## Recommended Decision
Adopt **Option 2: Persist-First `PaymentEvent` + Idempotent BullMQ Processing**.

## Consequences & Risks
- Duplicate webhooks are absorbed at the DB unique constraint (`IGNORED_DUPLICATE`) with zero side effects.
- Frontend polls `GET /payments/intents/:id` (or SSE later) rather than trusting browser redirects.

## Future Migration Considerations
If BullMQ is momentarily unavailable during webhook receipt, a fallback sweeper cron picks up `PaymentEvent`s stuck in `RECEIVED` > 30s.

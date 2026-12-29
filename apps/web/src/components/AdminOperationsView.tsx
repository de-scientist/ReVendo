'use client';

import type {
  AdminJobExecutionItem,
  AdminOperationalAlertItem,
  AdminOutboxEventItem,
  OperationalHealthResponse,
} from '@revendo/contracts';
import { useCallback, useEffect, useState } from 'react';
import {
  acknowledgeAdminOperationalAlert,
  fetchAdminJobExecutions,
  fetchAdminOperationalAlerts,
  fetchAdminOperationalHealth,
  fetchAdminOutboxEvents,
  requeueAdminOutboxEvent,
  retryAdminJobExecution,
  triggerAdminReconciliation,
} from '../lib/operations-api';
import { EmptyState, ErrorState, LoadingState } from './ui/States';

const TRIGGER_TYPES = [
  { id: 'PAYMENT', label: 'Run Payment Reconciliation' },
  { id: 'REFUND', label: 'Run Refund Reconciliation' },
  { id: 'SETTLEMENT', label: 'Run Settlement Reconciliation' },
  { id: 'FULFILLMENT_SLA', label: 'Run Fulfillment SLA Monitor' },
  { id: 'RETURN_SLA', label: 'Run Return SLA Monitor' },
  { id: 'DISPUTE_SLA', label: 'Run Dispute SLA Monitor' },
];

export function AdminOperationsView() {
  const [health, setHealth] = useState<OperationalHealthResponse | null>(null);
  const [outbox, setOutbox] = useState<AdminOutboxEventItem[]>([]);
  const [jobs, setJobs] = useState<AdminJobExecutionItem[]>([]);
  const [alerts, setAlerts] = useState<AdminOperationalAlertItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [h, ob, jb, al] = await Promise.all([
        fetchAdminOperationalHealth(),
        fetchAdminOutboxEvents({ page: 1, pageSize: 20 }),
        fetchAdminJobExecutions({ page: 1, pageSize: 20 }),
        fetchAdminOperationalAlerts({ page: 1, pageSize: 20 }),
      ]);
      setHealth(h);
      setOutbox(ob.data);
      setJobs(jb.data);
      setAlerts(al.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load operational health');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleAction = async (key: string, label: string, fn: () => Promise<unknown>) => {
    setBusyKey(key);
    setActionMessage(null);
    try {
      await fn();
      setActionMessage(`${label} succeeded.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : `${label} failed`);
    } finally {
      setBusyKey(null);
    }
  };

  if (loading) {
    return <LoadingState label="Loading operational telemetry..." />;
  }

  if (error && !health) {
    return <ErrorState message={error} onRetry={() => void loadAll()} />;
  }

  return (
    <div style={{ display: 'grid', gap: '24px' }}>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '12px',
        }}
      >
        <div>
          <h1 style={{ margin: 0 }}>Operations, Queues & Outbox Reliability</h1>
          <p style={{ margin: '4px 0 0', color: 'var(--muted)' }}>
            Live dependency readiness, transactional outbox, BullMQ queues, SLA policies, and alerts.
          </p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void loadAll()}>
          Refresh Telemetry
        </button>
      </div>

      {error && <ErrorState message={error} onRetry={() => void loadAll()} />}
      {actionMessage && (
        <div role="status" className="card" style={{ padding: '12px', borderLeft: '4px solid #0f766e' }}>
          {actionMessage}
        </div>
      )}

      {health && (
        <>
          <section aria-labelledby="deps-heading" className="card" style={{ padding: '16px' }}>
            <h2 id="deps-heading" style={{ marginTop: 0 }}>
              System Dependencies & Outbox Summary
            </h2>
            <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', marginBottom: '16px' }}>
              <div>
                <strong>PostgreSQL:</strong> <span>{health.dependencies.postgres}</span>
              </div>
              <div>
                <strong>Redis:</strong> <span>{health.dependencies.redis}</span>
              </div>
              <div>
                <strong>Workers:</strong> <span>{health.dependencies.workers}</span>
              </div>
              <div>
                <strong>Open Alerts:</strong> <span>{health.openAlertsCount}</span>
              </div>
            </div>
            <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', fontSize: '0.9rem' }}>
              <span>Pending: {health.outbox.pendingCount}</span>
              <span>Processing: {health.outbox.processingCount}</span>
              <span>Published: {health.outbox.publishedCount}</span>
              <span>Failed: {health.outbox.failedCount}</span>
              <span>Dead-Letter: {health.outbox.deadLetterCount}</span>
              <span>Expired Leases: {health.outbox.expiredLeaseCount}</span>
              <span>
                Oldest Pending Age:{' '}
                {health.outbox.oldestPendingAgeSeconds !== null
                  ? `${health.outbox.oldestPendingAgeSeconds}s`
                  : 'None'}
              </span>
            </div>
          </section>

          <section aria-labelledby="queues-heading" className="card" style={{ padding: '16px', overflowX: 'auto' }}>
            <h2 id="queues-heading" style={{ marginTop: 0 }}>
              BullMQ Queue Health
            </h2>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem' }}>
              <thead>
                <tr>
                  <th align="left">Queue</th>
                  <th align="left">Status</th>
                  <th align="right">Waiting</th>
                  <th align="right">Active</th>
                  <th align="right">Completed</th>
                  <th align="right">Failed</th>
                  <th align="left">Worker</th>
                </tr>
              </thead>
              <tbody>
                {health.queues.map((q) => (
                  <tr key={q.queueName}>
                    <td>{q.queueName}</td>
                    <td>{q.status}</td>
                    <td align="right">{q.waiting}</td>
                    <td align="right">{q.active}</td>
                    <td align="right">{q.completed}</td>
                    <td align="right">{q.failed}</td>
                    <td>{q.workerActive ? 'Active' : 'Inactive'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section aria-labelledby="sla-heading" className="card" style={{ padding: '16px', overflowX: 'auto' }}>
            <h2 id="sla-heading" style={{ marginTop: 0 }}>
              SLA Monitoring Policies
            </h2>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem' }}>
              <thead>
                <tr>
                  <th align="left">Policy Key</th>
                  <th align="left">Domain</th>
                  <th align="left">State</th>
                  <th align="left">Threshold</th>
                  <th align="left">Owner</th>
                </tr>
              </thead>
              <tbody>
                {health.slaPolicies.map((p) => (
                  <tr key={p.key}>
                    <td>{p.key}</td>
                    <td>{p.domain}</td>
                    <td>{p.state}</td>
                    <td>{p.thresholdHours ? `${p.thresholdHours}h` : 'UNCONFIGURED'}</td>
                    <td>{p.owner}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section aria-labelledby="recon-heading" className="card" style={{ padding: '16px' }}>
            <h2 id="recon-heading" style={{ marginTop: 0 }}>
              Reconciliation & SLA Triggers
            </h2>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '16px' }}>
              {TRIGGER_TYPES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={busyKey === `trigger-${t.id}`}
                  onClick={() =>
                    void handleAction(`trigger-${t.id}`, t.label, () =>
                      triggerAdminReconciliation(t.id),
                    )
                  }
                >
                  {busyKey === `trigger-${t.id}` ? 'Running...' : t.label}
                </button>
              ))}
            </div>
            {health.recentReconciliations.length === 0 ? (
              <EmptyState
                title="No reconciliation runs recorded"
                description="Trigger a reconciliation or SLA scan above to record an operational run."
              />
            ) : (
              <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '0.9rem' }}>
                {health.recentReconciliations.map((r) => (
                  <li key={r.id}>
                    <strong>{r.runType}</strong> — {r.status} ({r.triggeredBy}) · processed{' '}
                    {r.processedCount}, discrepancies {r.discrepancyCount}, alerts {r.alertCount} ·{' '}
                    {new Date(r.startedAt).toLocaleString()}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      <section aria-labelledby="alerts-heading" className="card" style={{ padding: '16px' }}>
        <h2 id="alerts-heading" style={{ marginTop: 0 }}>
          Operational Alerts
        </h2>
        {alerts.length === 0 ? (
          <EmptyState
            title="No operational alerts"
            description="No open or historical operational alerts recorded."
          />
        ) : (
          <div style={{ display: 'grid', gap: '10px' }}>
            {alerts.map((a) => (
              <div
                key={a.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '12px',
                  flexWrap: 'wrap',
                  paddingBottom: '8px',
                  borderBottom: '1px solid var(--border, #e5e7eb)',
                }}
              >
                <div>
                  <strong>
                    [{a.severity}] {a.title}
                  </strong>{' '}
                  <span className="badge">{a.status}</span>
                  <div style={{ fontSize: '0.88rem', color: 'var(--muted)' }}>{a.summary}</div>
                </div>
                {a.status === 'OPEN' && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={busyKey === `ack-${a.id}`}
                    onClick={() =>
                      void handleAction(`ack-${a.id}`, 'Acknowledge alert', () =>
                        acknowledgeAdminOperationalAlert(a.id),
                      )
                    }
                  >
                    Acknowledge
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section aria-labelledby="outbox-heading" className="card" style={{ padding: '16px' }}>
        <h2 id="outbox-heading" style={{ marginTop: 0 }}>
          Transactional Outbox Events
        </h2>
        {outbox.length === 0 ? (
          <EmptyState
            title="No outbox events"
            description="Domain events will appear here when orders, payments, or notifications are emitted."
          />
        ) : (
          <div style={{ display: 'grid', gap: '10px' }}>
            {outbox.map((ev) => (
              <div
                key={ev.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '12px',
                  flexWrap: 'wrap',
                  paddingBottom: '8px',
                  borderBottom: '1px solid var(--border, #e5e7eb)',
                }}
              >
                <div>
                  <strong>{ev.eventType}</strong> <span className="badge">{ev.status}</span>
                  <div style={{ fontSize: '0.85rem', color: 'var(--muted)' }}>
                    {ev.aggregateType}:{ev.aggregateId} · queue: {ev.queueName} · attempts:{' '}
                    {ev.attemptCount}/{ev.maxAttempts}
                  </div>
                  {ev.lastError && (
                    <div style={{ fontSize: '0.82rem', color: '#b91c1c' }}>{ev.lastError}</div>
                  )}
                </div>
                {(ev.status === 'FAILED' || ev.status === 'DEAD_LETTER') && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={busyKey === `requeue-${ev.id}`}
                    onClick={() =>
                      void handleAction(`requeue-${ev.id}`, 'Requeue outbox event', () =>
                        requeueAdminOutboxEvent(ev.id),
                      )
                    }
                  >
                    Requeue
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section aria-labelledby="jobs-heading" className="card" style={{ padding: '16px' }}>
        <h2 id="jobs-heading" style={{ marginTop: 0 }}>
          Background Job Executions
        </h2>
        {jobs.length === 0 ? (
          <EmptyState
            title="No job executions"
            description="Background worker executions will appear here once jobs are processed."
          />
        ) : (
          <div style={{ display: 'grid', gap: '10px' }}>
            {jobs.map((job) => (
              <div
                key={job.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '12px',
                  flexWrap: 'wrap',
                  paddingBottom: '8px',
                  borderBottom: '1px solid var(--border, #e5e7eb)',
                }}
              >
                <div>
                  <strong>{job.jobName}</strong> <span className="badge">{job.status}</span>
                  <div style={{ fontSize: '0.85rem', color: 'var(--muted)' }}>
                    key: {job.jobKey} · queue: {job.queueName} · attempts: {job.attemptCount}
                  </div>
                  {job.lastError && (
                    <div style={{ fontSize: '0.82rem', color: '#b91c1c' }}>{job.lastError}</div>
                  )}
                </div>
                {(job.status === 'FAILED' || job.status === 'DEAD_LETTER') && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={busyKey === `retry-${job.id}`}
                    onClick={() =>
                      void handleAction(`retry-${job.id}`, 'Retry job execution', () =>
                        retryAdminJobExecution(job.id),
                      )
                    }
                  >
                    Retry Job
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

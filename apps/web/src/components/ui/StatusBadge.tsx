import React from 'react';

export type BadgeTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

export function Badge({
  tone = 'neutral',
  children,
}: {
  tone?: BadgeTone;
  children: React.ReactNode;
}) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

const STATUS_MAP: Record<string, { label: string; tone: BadgeTone }> = {
  // Generic / Lifecycle
  ACTIVE: { label: 'Active', tone: 'success' },
  APPROVED: { label: 'Approved', tone: 'success' },
  READY: { label: 'Ready', tone: 'success' },
  DRAFT: { label: 'Draft', tone: 'neutral' },
  PENDING_REVIEW: { label: 'Pending Review', tone: 'warning' },
  SUBMITTED: { label: 'Submitted', tone: 'info' },
  UNDER_REVIEW: { label: 'Under Review', tone: 'warning' },
  PENDING_UPLOAD: { label: 'Pending Upload', tone: 'neutral' },
  UPLOADED: { label: 'Uploaded', tone: 'info' },
  PROCESSING: { label: 'Processing', tone: 'info' },
  REJECTED: { label: 'Rejected', tone: 'danger' },
  SUSPENDED: { label: 'Suspended', tone: 'danger' },
  REMOVED: { label: 'Removed', tone: 'danger' },
  FAILED: { label: 'Failed', tone: 'danger' },
  CLOSED: { label: 'Closed', tone: 'neutral' },
  ARCHIVED: { label: 'Archived', tone: 'neutral' },
  WITHDRAWN: { label: 'Withdrawn', tone: 'neutral' },
  DELETED: { label: 'Deleted', tone: 'neutral' },
  DELETE_PENDING: { label: 'Deleting', tone: 'warning' },
  PENDING_VERIFICATION: { label: 'Pending Verification', tone: 'warning' },
  REVOKED: { label: 'Revoked', tone: 'danger' },
};

export function StatusBadge({ status }: { status: string }) {
  const mapped = STATUS_MAP[status] ?? {
    label: status.replace(/_/g, ' '),
    tone: 'neutral' as BadgeTone,
  };
  return <Badge tone={mapped.tone}>{mapped.label}</Badge>;
}

'use client';

import React, { useEffect, useId, useState } from 'react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'primary' | 'danger';
  requireReason?: boolean;
  optionalReason?: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  minReasonLength?: number;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: (reason?: string) => void | Promise<void>;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'primary',
  requireReason = false,
  optionalReason = false,
  reasonLabel = 'Reason',
  reasonPlaceholder = 'Enter reason...',
  minReasonLength = 5,
  busy = false,
  onCancel,
  onConfirm,
}: ConfirmDialogProps) {
  const titleId = useId();
  const descId = useId();
  const reasonId = useId();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setReason('');
      setError(null);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onCancel]);

  if (!open) return null;

  const showReasonInput = requireReason || optionalReason;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = reason.trim();
    if (requireReason && trimmed.length < minReasonLength) {
      setError(`Please enter at least ${minReasonLength} characters.`);
      return;
    }
    if (optionalReason && trimmed.length > 0 && trimmed.length < 3) {
      setError('If provided, reason must be at least 3 characters.');
      return;
    }
    setError(null);
    void onConfirm(trimmed || undefined);
  };

  return (
    <div
      className="dialog-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div
        className="dialog-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
      >
        <h2 id={titleId} className="dialog-title">
          {title}
        </h2>
        <p id={descId} className="dialog-body">
          {description}
        </p>

        <form onSubmit={handleSubmit} className="form-stack">
          {showReasonInput && (
            <div className="form-field">
              <label htmlFor={reasonId} className="form-label">
                {reasonLabel}
                {requireReason && <span className="required-mark">*</span>}
              </label>
              <textarea
                id={reasonId}
                className="form-textarea"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={reasonPlaceholder}
                maxLength={500}
                disabled={busy}
                autoFocus
              />
              {error && (
                <span className="form-error" role="alert">
                  {error}
                </span>
              )}
            </div>
          )}

          <div className="dialog-footer">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onCancel}
              disabled={busy}
            >
              {cancelLabel}
            </button>
            <button
              type="submit"
              className={`btn ${tone === 'danger' ? 'btn-danger' : 'btn-primary'}`}
              disabled={busy}
            >
              {busy ? 'Processing…' : confirmLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

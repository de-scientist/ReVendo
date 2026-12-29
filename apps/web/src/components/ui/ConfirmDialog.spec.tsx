import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmDialog } from './ConfirmDialog';

describe('ConfirmDialog', () => {
  it('enforces required reason minimum length before invoking onConfirm', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();

    render(
      <ConfirmDialog
        open
        title="Reject Offer"
        description="Provide a rejection reason."
        requireReason
        minReasonLength={5}
        onCancel={onCancel}
        onConfirm={onConfirm}
      />,
    );

    const textarea = screen.getByRole('textbox');
    fireEvent.change(textarea, { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(screen.getByRole('alert')).toHaveTextContent('at least 5 characters');
    expect(onConfirm).not.toHaveBeenCalled();

    fireEvent.change(textarea, { target: { value: 'Invalid pricing format' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(onConfirm).toHaveBeenCalledWith('Invalid pricing format');
  });
});

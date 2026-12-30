import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { AccountSessionsResponse, PublicUser } from '@revendo/contracts';
import { AccountView } from './AccountView';

const profile: PublicUser = {
  id: 'usr_1',
  email: 'buyer@revendo.ke',
  phone: '+254712345678',
  displayName: 'Grace Buyer',
  role: 'USER',
  status: 'ACTIVE',
  capabilities: ['BUYER'],
  emailVerifiedAt: '2026-12-29T00:00:00.000Z',
  phoneVerifiedAt: null,
  createdAt: '2026-12-29T00:00:00.000Z',
  updatedAt: '2026-12-29T00:00:00.000Z',
};

const sessions: AccountSessionsResponse = {
  sessions: [
    {
      id: 'sess_1',
      ip: '127.0.0.1',
      userAgent: 'Chrome',
      createdAt: '2026-12-29T00:00:00.000Z',
      lastUsedAt: '2026-12-29T01:00:00.000Z',
      expiresAt: '2027-01-05T00:00:00.000Z',
      isCurrent: true,
    },
    {
      id: 'sess_2',
      ip: '10.0.0.2',
      userAgent: 'Firefox',
      createdAt: '2026-12-28T00:00:00.000Z',
      lastUsedAt: '2026-12-28T01:00:00.000Z',
      expiresAt: '2027-01-04T00:00:00.000Z',
      isCurrent: false,
    },
  ],
};

vi.mock('../lib/account-api', () => ({
  updateAccountProfileClient: vi.fn().mockResolvedValue({
    id: 'usr_1',
    email: 'buyer@revendo.ke',
    phone: '+254712345678',
    displayName: 'Grace Updated',
    role: 'USER',
    status: 'ACTIVE',
    capabilities: ['BUYER'],
    emailVerifiedAt: '2026-12-29T00:00:00.000Z',
    phoneVerifiedAt: null,
    createdAt: '2026-12-29T00:00:00.000Z',
    updatedAt: '2026-12-29T00:00:00.000Z',
  }),
  revokeAccountSessionClient: vi.fn().mockResolvedValue({
    message: 'Revoked',
  }),
}));

describe('AccountView', () => {
  it('renders buyer profile, navigation links, and active sessions', async () => {
    render(<AccountView initialProfile={profile} initialSessions={sessions} />);

    expect(screen.getByText('Grace Buyer')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Orders & Fulfillment' })).toHaveAttribute('href', '/orders');
    expect(screen.getByText('Current Session')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Revoke' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Display Name'), {
      target: { value: 'Grace Updated' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Profile' }));

    await waitFor(() => {
      expect(screen.getByText('Profile updated successfully.')).toBeInTheDocument();
    });
  });
});

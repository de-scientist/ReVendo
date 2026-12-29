import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { PublicUser } from '@revendo/contracts';
import { SiteHeader } from './SiteHeader';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

const baseUser: PublicUser = {
  id: 'usr_1',
  email: 'user@revendo.ke',
  phone: '+254712345678',
  displayName: 'Test User',
  role: 'USER',
  status: 'ACTIVE',
  capabilities: ['BUYER'],
  emailVerifiedAt: '2026-12-29T00:00:00.000Z',
  phoneVerifiedAt: null,
  createdAt: '2026-12-29T00:00:00.000Z',
  updatedAt: '2026-12-29T00:00:00.000Z',
};

describe('SiteHeader capability-aware navigation', () => {
  it('shows Sign in and Register for unauthenticated guests', () => {
    render(<SiteHeader user={null} />);
    expect(screen.getByRole('link', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Register' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Vendor Portal' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Admin Portal' })).not.toBeInTheDocument();
  });

  it('shows Vendor Portal for buyers/vendors without Admin Portal', () => {
    render(<SiteHeader user={baseUser} />);
    expect(screen.getByRole('link', { name: 'Vendor Portal' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Admin Portal' })).not.toBeInTheDocument();
  });

  it('shows Admin Portal for administrators', () => {
    render(<SiteHeader user={{ ...baseUser, role: 'ADMIN', capabilities: ['BUYER', 'ADMIN'] }} />);
    expect(screen.getByRole('link', { name: 'Admin Portal' })).toBeInTheDocument();
  });
});

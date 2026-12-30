'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import React, { useState } from 'react';
import type { PublicUser } from '@revendo/contracts';

export interface PortalNavItem {
  href: string;
  label: string;
  exact?: boolean;
  section?: string;
}

interface PortalShellProps {
  eyebrow: string;
  title: string;
  user: PublicUser;
  navItems: PortalNavItem[];
  children: React.ReactNode;
}

export function PortalShell({
  eyebrow,
  title,
  user,
  navItems,
  children,
}: PortalShellProps) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  const isActive = (item: PortalNavItem) => {
    if (item.exact) return pathname === item.href;
    return pathname === item.href || pathname.startsWith(`${item.href}/`);
  };

  return (
    <div className="portal-layout">
      <div className="portal-mobile-bar">
        <div>
          <span className="portal-sidebar-eyebrow">{eyebrow}</span>
          <strong style={{ display: 'block', fontSize: '0.98rem' }}>{title}</strong>
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          aria-expanded={mobileOpen}
          aria-controls="portal-sidebar-nav"
          onClick={() => setMobileOpen((prev) => !prev)}
        >
          {mobileOpen ? 'Close Menu' : 'Portal Menu'}
        </button>
      </div>

      <aside
        id="portal-sidebar-nav"
        className={`portal-sidebar${mobileOpen ? ' open' : ''}`}
        aria-label={`${title} navigation`}
      >
        <div className="portal-sidebar-header">
          <div className="portal-sidebar-eyebrow">{eyebrow}</div>
          <h2 className="portal-sidebar-title">{title}</h2>
          <p style={{ margin: '6px 0 0', fontSize: '0.82rem', color: 'var(--muted)' }}>
            Signed in as <strong>{user.displayName}</strong>
          </p>
        </div>

        <nav className="portal-nav">
          {navItems.map((item, idx) => {
            const active = isActive(item);
            const showSection =
              item.section && (idx === 0 || navItems[idx - 1]?.section !== item.section);
            return (
              <React.Fragment key={item.href}>
                {showSection && (
                  <div
                    style={{
                      fontSize: '0.7rem',
                      fontWeight: 700,
                      textTransform: 'uppercase',
                      letterSpacing: '0.06em',
                      color: 'var(--muted)',
                      padding: idx === 0 ? '4px 12px 2px' : '12px 12px 2px',
                    }}
                  >
                    {item.section}
                  </div>
                )}
                <Link
                  href={item.href}
                  className={`portal-nav-link${active ? ' active' : ''}`}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setMobileOpen(false)}
                >
                  {item.label}
                </Link>
              </React.Fragment>
            );
          })}
        </nav>
      </aside>

      <main className="portal-main">{children}</main>
    </div>
  );
}

import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { SiteFooter } from '../src/components/SiteFooter';
import { SiteHeader } from '../src/components/SiteHeader';
import { getServerSessionUser } from '../src/lib/server-auth';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'ReVendo — Kenya-First Multi-Vendor IT Marketplace',
    template: '%s | ReVendo',
  },
  description:
    'Discover computer and IT equipment from approved vendors across Kenya. Compare offers, conditions, warranties, and prices in KES.',
};

export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  const user = await getServerSessionUser();

  return (
    <html lang="en">
      <body>
        <a href="#main-content" className="skip-link">
          Skip to main content
        </a>
        <div className="app-frame">
          <SiteHeader user={user} />
          <div id="main-content" className="app-main" tabIndex={-1}>
            {children}
          </div>
          <SiteFooter />
        </div>
      </body>
    </html>
  );
}

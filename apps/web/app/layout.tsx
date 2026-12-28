import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { SiteFooter } from '../src/components/SiteFooter';
import { SiteHeader } from '../src/components/SiteHeader';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'ReVendo — Kenya-First Multi-Vendor Marketplace',
    template: '%s | ReVendo',
  },
  description:
    'Discover verified electronics, computers, and accessories from trusted vendors across Kenya. Compare offers, conditions, warranties, and prices in KES.',
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <div className="app-frame">
          <SiteHeader />
          <div className="app-main">{children}</div>
          <SiteFooter />
        </div>
      </body>
    </html>
  );
}

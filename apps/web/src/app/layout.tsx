import { GeistMono } from 'geist/font/mono';
import { GeistSans } from 'geist/font/sans';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { ThemeProvider } from '@/components/theme/theme-provider';
import { cn } from '@/lib/utils';

import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Loopsnap', template: '%s · Loopsnap' },
  description: 'Share photos and stories, and turn a photo into a short animated loop.',
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    // The theme script sets `class` and `style` on <html> before React hydrates, so the server's
    // attributes cannot match. suppressHydrationWarning covers this element's attributes only.
    <html lang="en" className={cn(GeistSans.variable, GeistMono.variable)} suppressHydrationWarning>
      <body className="antialiased">
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}

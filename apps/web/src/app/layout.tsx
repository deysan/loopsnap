import { GeistMono } from 'geist/font/mono';
import { GeistSans } from 'geist/font/sans';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';

import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Loopsnap', template: '%s · Loopsnap' },
  description: 'Share photos and stories, and turn a photo into a short animated loop.',
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en" className={cn(GeistSans.variable, GeistMono.variable)}>
      <body className="antialiased">{children}</body>
    </html>
  );
}

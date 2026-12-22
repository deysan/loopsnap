import type { ReactNode } from 'react';

import { SessionKeepAlive } from '@/components/auth/session-keep-alive';
import { TrpcProvider } from '@/components/trpc/trpc-provider';

/**
 * Shared by the pages for signed-in users. It does not check the session: layouts do not render
 * again on every navigation, so each page checks it itself (`getSessionUser`).
 */
export default function AppLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <TrpcProvider>
      <SessionKeepAlive />
      {children}
    </TrpcProvider>
  );
}

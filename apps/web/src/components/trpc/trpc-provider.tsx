'use client';

import { QueryClientProvider } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';

import { LOGIN_PATH } from '@/lib/auth/routes';
import { makeTRPCClient, TRPCProvider } from '@/lib/trpc/client';
import { createQueryClient } from '@/lib/trpc/query-client';

/**
 * Gives the signed-in pages the tRPC client and its cache. Both live as long as this component:
 * leaving for the sign-in page drops the cache, so the next user of the tab never sees the last
 * user's data, and on the server every request gets its own.
 *
 * A call that answers 401 sends the user to the sign-in page. The proxy lets any session-shaped
 * cookie through, and a session can end while the page is open.
 */
export function TrpcProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [queryClient] = useState(() =>
    createQueryClient(() => {
      router.replace(LOGIN_PATH);
      // Also drops the pages the client router cached while the user was signed in.
      router.refresh();
    }),
  );
  const [trpcClient] = useState(makeTRPCClient);

  return (
    <QueryClientProvider client={queryClient}>
      <TRPCProvider trpcClient={trpcClient} queryClient={queryClient}>
        {children}
      </TRPCProvider>
    </QueryClientProvider>
  );
}

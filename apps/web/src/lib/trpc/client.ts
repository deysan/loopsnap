import type { AppRouter } from '@repo/trpc';
import { createTRPCClient, httpBatchLink, routerType } from '@trpc/client';
import { createTRPCContext } from '@trpc/tanstack-react-query';

/** Same origin: Next.js forwards `/api/*` to the backend, and the session cookie goes along. */
const TRPC_URL = '/api/trpc';

/** Calls made in the same tick travel as one HTTP request (`httpBatchLink`). */
export function makeTRPCClient() {
  return createTRPCClient({
    router: routerType<AppRouter>(),
    links: [httpBatchLink({ url: TRPC_URL })],
  });
}

/**
 * `useTRPC()` gives typed React Query options for every procedure, for example
 * `useQuery(trpc.posts.findAll.queryOptions())`. `useTRPCClient()` calls a procedure directly, for a
 * mutation made of several requests.
 */
export const { TRPCProvider, useTRPC, useTRPCClient } = createTRPCContext({
  client: makeTRPCClient,
});

import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';

import { isClientError, isUnauthorized } from '@/lib/api-errors';

const MAX_RETRIES = 2;

/**
 * The cache of everything the tRPC client has loaded, with the app's rules for failures.
 *
 * @param onUnauthorized called when any query or mutation answers 401, so no component has to
 *   handle an ended session itself.
 */
export function createQueryClient(onUnauthorized: () => void): QueryClient {
  const onError = (error: unknown) => {
    if (isUnauthorized(error)) onUnauthorized();
  };

  return new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: {
      queries: {
        // Components that mount together share one request instead of refetching each other's data.
        staleTime: 30_000,
        retry: (failures, error) => !isClientError(error) && failures < MAX_RETRIES,
      },
      mutations: {
        // By default a mutation started offline waits for the network, and its form with it.
        // Failing at once lets the user see why and decide.
        networkMode: 'always',
      },
    },
  });
}

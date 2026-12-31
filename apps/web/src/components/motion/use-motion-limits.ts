'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';

import { useTRPC } from '@/lib/trpc/client';

function useLimitsOptions() {
  return useTRPC().animations.limits.queryOptions(undefined, {
    // Read whenever the Motion step opens: the day, the budget and the switch change by themselves.
    staleTime: 0,
    // By default a request made offline waits without a word. Failing lets the step say so.
    networkMode: 'always',
    // That mode would switch this off.
    refetchOnReconnect: true,
  });
}

/** What the user can do in Motion now. */
export function useMotionLimits() {
  return useQuery(useLimitsOptions());
}

/** For whatever changes the limits: a loop that starts, ends or is refused. */
export function useLimitsCache() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const options = useLimitsOptions();

  /**
   * Forgets the limits, also an answer that is on its way, and reads them again if they are on screen.
   * An old number is never shown. Always the same function, so that an effect can use it.
   */
  const reset = useCallback((): void => {
    void queryClient.resetQueries({ queryKey: trpc.animations.limits.queryKey() });
  }, [queryClient, trpc]);

  return {
    reset,
    /** Reads the limits now, or returns undefined when that fails. */
    read: async () => {
      await queryClient.cancelQueries({ queryKey: options.queryKey });
      return queryClient.fetchQuery({ ...options, retry: false }).catch(() => undefined);
    },
  };
}

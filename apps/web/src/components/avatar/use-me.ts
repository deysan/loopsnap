'use client';

import type { Me } from '@repo/trpc/schemas';
import { queryOptions, useQuery } from '@tanstack/react-query';

import { fetchMe } from '@/lib/auth/me';

export const meQuery = queryOptions({ queryKey: ['me'], queryFn: fetchMe });

/**
 * The signed-in user from the browser's cache, so a new picture shows in every place at once.
 * `initial` is the user the server rendered the page with: the first render needs no request.
 */
export function useMe(initial: Me): Me {
  return useQuery({ ...meQuery, initialData: initial }).data;
}

import { meSchema, type Me } from '@repo/trpc/schemas';

import { AuthRequestError } from './submit';

/** The signed-in user, asked from the browser (`GET /api/me` on this app's origin). */
export async function fetchMe(): Promise<Me> {
  const response = await fetch('/api/me', { headers: { accept: 'application/json' } });
  if (!response.ok) throw new AuthRequestError({ status: response.status });
  return meSchema.parse(await response.json());
}

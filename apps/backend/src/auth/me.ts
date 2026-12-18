import type { UserSession } from '@thallesp/nestjs-better-auth';

/** What `GET /api/me` returns: only public profile fields, never tokens or hashes. */
export interface Me {
  id: string;
  name: string;
  email: string;
}

export function toMe(user: UserSession['user']): Me {
  return { id: user.id, name: user.name, email: user.email };
}

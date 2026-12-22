import type { Me } from '@repo/trpc/schemas';
import type { UserSession } from '@thallesp/nestjs-better-auth';

import type { StorageProvider } from '../storage/storage.provider.js';
import { avatarUrl } from './avatar.js';

/** What `GET /api/me` returns: only the user's own profile fields, never tokens or hashes. */
export function toMe(user: UserSession['user'], storage: Pick<StorageProvider, 'publicUrl'>): Me {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    image: avatarUrl(user.image, storage),
  };
}

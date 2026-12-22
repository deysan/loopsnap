import type { Post } from '@repo/trpc/schemas';

import { avatarUrl } from '../auth/avatar.js';
import type { StorageProvider } from '../storage/storage.provider.js';
import type { TrpcUser } from '../trpc/app-context.js';
import type { Post as PostRow } from './posts.schema.js';

/**
 * A stored post as the API returns it (`postSchema`). The only place that shapes a post, so the
 * feed, a new post and later the profile grid cannot drift apart. The database keeps the storage
 * keys of the photo and of the author's picture; `storage` turns them into addresses.
 */
export function toPost(
  row: PostRow,
  author: TrpcUser,
  storage: Pick<StorageProvider, 'publicUrl'>,
): Post {
  return {
    id: row.id,
    user: { id: author.id, name: author.name, image: avatarUrl(author.image, storage) },
    image: storage.publicUrl(row.image),
    caption: row.caption,
    // Likes and comments get their own tables in Epics 8 and 9, counted in SQL from then on.
    likes: 0,
    comments: 0,
    createdAt: row.createdAt.toISOString(),
  };
}

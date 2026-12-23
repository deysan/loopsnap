import type { Post } from '@repo/trpc/schemas';

import { avatarUrl } from '../auth/avatar.js';
import type { StorageProvider } from '../storage/storage.provider.js';
import type { TrpcUser } from '../trpc/app-context.js';
import type { Post as PostRow } from './posts.schema.js';

/** A post's likes as one reader sees them. */
export type PostLikes = Pick<Post, 'likes' | 'isLiked'>;

/**
 * A stored post as the API returns it (`postSchema`). The only place that shapes a post, so the
 * feed, a new post and later the profile grid cannot drift apart. The database keeps the storage
 * keys of the photo and of the author's picture; `storage` turns them into addresses.
 */
export function toPost(
  row: PostRow,
  author: TrpcUser,
  { likes, isLiked }: PostLikes,
  storage: Pick<StorageProvider, 'publicUrl'>,
): Post {
  return {
    id: row.id,
    user: { id: author.id, name: author.name, image: avatarUrl(author.image, storage) },
    image: storage.publicUrl(row.image),
    caption: row.caption,
    likes,
    isLiked,
    // Comments get their own table in Epic 9, counted in SQL from then on.
    comments: 0,
    createdAt: row.createdAt.toISOString(),
  };
}

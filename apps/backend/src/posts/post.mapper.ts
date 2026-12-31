import type { Post } from '@repo/trpc/schemas';

import { type LoopKeys, toFiles } from '../animations/animation.mapper.js';
import { avatarUrl } from '../auth/avatar.js';
import type { StorageProvider } from '../storage/storage.provider.js';
import type { TrpcUser } from '../trpc/app-context.js';
import type { Post as PostRow } from './posts.schema.js';

/** What users did with a post, as one reader sees it. */
export type PostActivity = Pick<Post, 'likes' | 'isLiked' | 'isSaved' | 'comments'>;

/**
 * A stored post as the API returns it (`postSchema`). The only place that shapes a post, so the
 * feed, a new post and later the profile grid cannot drift apart. The database keeps the storage
 * keys of the photo, the loop and the author's picture; `storage` turns them into addresses.
 *
 * @param loop the files of the loop that the post shows, or null for a photo.
 */
export function toPost(
  row: PostRow,
  author: TrpcUser,
  { likes, isLiked, isSaved, comments }: PostActivity,
  loop: LoopKeys | null,
  storage: Pick<StorageProvider, 'publicUrl'>,
): Post {
  return {
    id: row.id,
    user: { id: author.id, name: author.name, image: avatarUrl(author.image, storage) },
    image: storage.publicUrl(row.image),
    animation: loop && toFiles(loop, storage),
    caption: row.caption,
    likes,
    isLiked,
    isSaved,
    comments,
    createdAt: row.createdAt.toISOString(),
  };
}

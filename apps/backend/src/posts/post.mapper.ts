import type { Post, PostAuthor } from '@repo/trpc/schemas';

import type { Post as PostRow } from './posts.schema.js';

/**
 * A stored post as the API returns it (`postSchema`). The only place that shapes a post, so the
 * feed, a new post and later the profile grid cannot drift apart.
 *
 * @param imageUrl where the browser loads the photo, from the storage provider (`row.image` is
 *   only the key).
 */
export function toPost(
  row: PostRow,
  author: Pick<PostAuthor, 'id' | 'name'>,
  imageUrl: string,
): Post {
  return {
    id: row.id,
    // No profile picture until T-7.1 checks what goes into `user.image`: Better Auth stores any
    // text there, and one address on another website would break the feed for everybody (A7.16).
    user: { id: author.id, name: author.name, image: null },
    image: imageUrl,
    caption: row.caption,
    // Likes and comments get their own tables in Epics 8 and 9, counted in SQL from then on.
    likes: 0,
    comments: 0,
    createdAt: row.createdAt.toISOString(),
  };
}

import type { Post, PostAuthor } from '@repo/trpc/schemas';

import type { Post as PostRow } from './posts.schema.js';

/**
 * A stored post as the API returns it (`postSchema`). The only place that shapes a post, so the
 * feed, a new post and later the profile grid cannot drift apart.
 *
 * @param imageUrl where the browser loads the photo, from the storage provider (`row.image` is
 *   only the key).
 */
export function toPost(row: PostRow, author: PostAuthor, imageUrl: string): Post {
  return {
    id: row.id,
    user: { id: author.id, name: author.name, image: author.image },
    image: imageUrl,
    caption: row.caption,
    // Likes and comments get their own tables in Epics 8 and 9, counted in SQL from then on.
    likes: 0,
    comments: 0,
    createdAt: row.createdAt.toISOString(),
  };
}

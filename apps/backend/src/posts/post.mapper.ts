import type { Post, PostAuthor } from '@repo/trpc/schemas';

import { publicUrl } from '../storage/public-url.js';
import type { Post as PostRow } from './posts.schema.js';

/**
 * A stored post as the API returns it (`postSchema`). The only place that shapes a post, so the
 * feed, a new post and later the profile grid cannot drift apart.
 */
export function toPost(row: PostRow, author: PostAuthor): Post {
  return {
    id: row.id,
    user: { id: author.id, name: author.name, image: author.image },
    image: publicUrl(row.image),
    caption: row.caption,
    // Likes and comments get their own tables in Epics 8 and 9, counted in SQL from then on.
    likes: 0,
    comments: 0,
    createdAt: row.createdAt.toISOString(),
  };
}

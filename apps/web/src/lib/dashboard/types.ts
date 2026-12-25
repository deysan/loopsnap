import type { Post, PostAuthor } from '@repo/trpc/schemas';

/** Dashboard data as the web app gets it from the API (`@repo/trpc/schemas`). */

/** A post as `posts.findAll` returns it: UUID id, author, photo URL, ISO `createdAt`. */
export type { Post };

/** The public part of a user shown next to their posts and stories. */
export type UserSummary = PostAuthor;

import type { Post, PostAuthor } from '@repo/trpc/schemas';

/**
 * Dashboard data as the web app gets it from the API. Posts come from the shared tRPC contract
 * (`@repo/trpc/schemas`, T-6.3). The stories and follows APIs do not exist yet (Epic 10, Epic 11),
 * so their types are written to match what they will return.
 */

/** A post as `posts.findAll` returns it: UUID id, author, photo URL, ISO `createdAt`. */
export type { Post };

/** The public part of a user shown next to their posts and stories. */
export type UserSummary = PostAuthor;

export type Story = {
  id: number;
  user: UserSummary;
};

/** A user the side column suggests following (the follows API arrives in Epic 11). */
export type SuggestedUser = UserSummary & {
  /** Name of someone the viewer follows who follows this user; null when there is no one. */
  followedBy: string | null;
};

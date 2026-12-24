import { z } from 'zod';

import { isStorable } from './text.js';

/** The signed-in user, as `GET /api/me` answers. */
export const meSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  email: z.email(),
  /** Address of the profile picture (same origin, under `/api`); null when the user has none. */
  image: z.string().min(1).nullable(),
});

/**
 * Better Auth makes these ids, so their format is not ours to check; only what no id can be is
 * refused.
 */
export const userIdSchema = z.string().min(1).max(255).refine(isStorable, 'Invalid user id');

/** Whom a `users.*` procedure is about. */
export const userIdInput = z.object({ userId: userIdSchema });

/** What `users.follow` and `users.unfollow` left behind. */
export const followOutput = z.object({ isFollowing: z.boolean() });

/** One user in a list of followers or of followed users: public fields only, never the email. */
export const listedUserSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  /** Address of the profile picture; null when the user has none. */
  image: z.string().min(1).nullable(),
  bio: z.string().nullable(),
  /** Whether the user who asks follows this user. */
  isFollowing: z.boolean(),
});

export const userListSchema = z.array(listedUserSchema);

export const userProfileSchema = listedUserSchema.extend({
  website: z.string().nullable(),
  postCount: z.int().nonnegative(),
  followerCount: z.int().nonnegative(),
  followingCount: z.int().nonnegative(),
});

export type Me = z.infer<typeof meSchema>;
export type UserIdInput = z.infer<typeof userIdInput>;
export type FollowOutput = z.infer<typeof followOutput>;
export type ListedUser = z.infer<typeof listedUserSchema>;
export type UserProfile = z.infer<typeof userProfileSchema>;

import { z } from 'zod';

/** The signed-in user, as `GET /api/me` answers. */
export const meSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  email: z.email(),
  /** Address of the profile picture (same origin, under `/api`); null when the user has none. */
  image: z.string().min(1).nullable(),
});

/**
 * Whom a `users.*` procedure is about. Better Auth makes these ids, so their format is not ours to
 * check; only what no id can be is refused (PostgreSQL cannot store a NUL character in a text).
 */
export const userIdInput = z.object({
  userId: z
    .string()
    .min(1)
    .max(255)
    .refine((id) => !id.includes('\0'), 'Invalid user id'),
});

/** What `users.follow` and `users.unfollow` left behind. */
export const followOutput = z.object({ isFollowing: z.boolean() });

/** What everybody signed in may know about a user. Never the email. */
export const publicUserSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  /** Address of the profile picture; null when the user has none. */
  image: z.string().min(1).nullable(),
});

export const userListSchema = z.array(publicUserSchema);

export type Me = z.infer<typeof meSchema>;
export type UserIdInput = z.infer<typeof userIdInput>;
export type FollowOutput = z.infer<typeof followOutput>;
export type PublicUser = z.infer<typeof publicUserSchema>;

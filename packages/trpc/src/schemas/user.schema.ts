import { z } from 'zod';

import { cursorSchema, pageSchema } from './page.js';
import { isStorable } from './text.js';

export const USER_NAME_MIN_LENGTH = 2;
export const USER_NAME_MAX_LENGTH = 100;
export const BIO_MAX_LENGTH = 150;
export const WEBSITE_MAX_LENGTH = 200;

/** Something to see: spaces, invisible characters and the letters that are drawn as nothing are not. */
const VISIBLE = /(?![\u115f\u1160\u2800\u3164\uffa0])[\p{L}\p{N}\p{P}\p{S}]/u;

/** The name of a user, wherever it is written: at sign-up and when the profile is edited. */
export const userNameSchema = z
  .string()
  .trim()
  .min(USER_NAME_MIN_LENGTH, `Name must be at least ${USER_NAME_MIN_LENGTH} characters`)
  .max(USER_NAME_MAX_LENGTH, `Name must be at most ${USER_NAME_MAX_LENGTH} characters`)
  .refine(
    // One message is enough for an empty field.
    (name) => name.length < USER_NAME_MIN_LENGTH || VISIBLE.test(name),
    'Name must have a character that can be seen',
  )
  .refine(isStorable, 'Name has a character that is not allowed');

const ADULT_REQUIRED = 'You must confirm that you are 18 or older to sign up';

/**
 * The answer to "I am 18 or older" at sign-up, for the form and the API. Not `z.literal(true)`: after
 * its failure Zod skips the checks of the whole form, so an open answer would hide that the
 * passwords differ.
 */
export const isAdultSchema = z.boolean(ADULT_REQUIRED).refine((isAdult) => isAdult, ADULT_REQUIRED);

// The website becomes a link on a page that others open, so `javascript:` must never pass.
const webAddress = z.url({ protocol: /^https?$/ });

/** What users write about themselves. An empty bio or website means that there is none. */
export const editableProfileSchema = z.object({
  name: userNameSchema,
  bio: z
    .string()
    .trim()
    .max(BIO_MAX_LENGTH, `Bio must be at most ${BIO_MAX_LENGTH} characters`)
    .refine(isStorable, 'Bio has a character that is not allowed'),
  website: z
    .string()
    .trim()
    .max(WEBSITE_MAX_LENGTH, `Website must be at most ${WEBSITE_MAX_LENGTH} characters`)
    .refine(
      (text) => text === '' || (isStorable(text) && webAddress.safeParse(text).success),
      'Enter a full address, such as https://example.com',
    ),
});

/** A change of one's own profile: what is left out stays as it is. */
export const updateProfileInput = editableProfileSchema.partial();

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

/** Whose followers, or followed users, to list. */
export const followListInput = userIdInput.extend({
  cursor: cursorSchema(userIdSchema).optional(),
});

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
export const userPageSchema = pageSchema(listedUserSchema);

export const userProfileSchema = listedUserSchema.extend({
  website: z.string().nullable(),
  postCount: z.int().nonnegative(),
  followerCount: z.int().nonnegative(),
  followingCount: z.int().nonnegative(),
});

export type EditableProfile = z.infer<typeof editableProfileSchema>;
export type UpdateProfileInput = z.infer<typeof updateProfileInput>;
export type Me = z.infer<typeof meSchema>;
export type UserIdInput = z.infer<typeof userIdInput>;
export type FollowListInput = z.infer<typeof followListInput>;
export type FollowOutput = z.infer<typeof followOutput>;
export type ListedUser = z.infer<typeof listedUserSchema>;
export type UserPage = z.infer<typeof userPageSchema>;
export type UserProfile = z.infer<typeof userProfileSchema>;

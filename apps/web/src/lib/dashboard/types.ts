/**
 * Dashboard data as the web app expects it from the API. The posts and stories APIs do not exist
 * yet (Epic 6 and Epic 10), so these types are written to match what they will return: the author
 * as our Better Auth user (`name`, `image` that may be null) and the creation time as an ISO string,
 * formatted on render. T-6.3 replaces them with the shared Zod schemas.
 */

/** The public part of a user shown next to their posts and stories. */
export type UserSummary = {
  id: string;
  name: string;
  /** URL of the profile picture; null when the user has not uploaded one. */
  image: string | null;
};

export type Story = {
  id: number;
  user: UserSummary;
};

export type Post = {
  id: number;
  user: UserSummary;
  /** URL of the photo. */
  image: string;
  caption: string;
  likes: number;
  comments: number;
  /** ISO 8601 timestamp of when the post was created. */
  createdAt: string;
};

/** A user the side column suggests following (the follows API arrives in Epic 11). */
export type SuggestedUser = UserSummary & {
  /** Name of someone the viewer follows who follows this user; null when there is no one. */
  followedBy: string | null;
};

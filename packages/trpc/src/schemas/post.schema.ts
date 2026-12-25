import { z } from 'zod';

import { imageKeySchema } from './media.schema.js';
import { requiredText } from './text.js';
import { userIdSchema } from './user.schema.js';

/** Longest caption, counted after trimming. */
export const CAPTION_MAX_LENGTH = 2200;

export const captionSchema = requiredText({
  name: 'Caption',
  blank: 'Write a caption',
  maxLength: CAPTION_MAX_LENGTH,
});

export const createPostInput = z.object({
  image: imageKeySchema,
  caption: captionSchema,
});

/** Whose posts to list; without a user, the feed of the one who asks. */
export const findPostsInput = z.object({ userId: userIdSchema.optional() }).optional();

export const postAuthorSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  image: z.string().nullable(),
});

export const postSchema = z.object({
  id: z.uuid(),
  user: postAuthorSchema,
  image: z.string().min(1),
  caption: z.string(),
  likes: z.int().nonnegative(),
  /** Whether the user who asks likes the post. */
  isLiked: z.boolean(),
  comments: z.int().nonnegative(),
  createdAt: z.iso.datetime(),
});

export const feedSchema = z.array(postSchema);

export const likePostInput = z.object({ postId: z.uuid() });

/** What `posts.likePost` left behind: true after a like, false after taking it back. */
export const likePostOutput = z.object({ isLiked: z.boolean() });

export type CreatePostInput = z.infer<typeof createPostInput>;
export type FindPostsInput = z.infer<typeof findPostsInput>;
export type PostAuthor = z.infer<typeof postAuthorSchema>;
export type LikePostInput = z.infer<typeof likePostInput>;
export type LikePostOutput = z.infer<typeof likePostOutput>;
export type Post = z.infer<typeof postSchema>;

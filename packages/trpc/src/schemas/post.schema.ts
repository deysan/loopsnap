import { z } from 'zod';

import { imageKeySchema } from './media.schema.js';
import { cursorSchema, pageSchema } from './page.js';
import { requiredText } from './text.js';
import { userIdSchema } from './user.schema.js';

/** Longest caption, counted after trimming. */
export const CAPTION_MAX_LENGTH = 2200;

export const captionSchema = requiredText({
  name: 'Caption',
  blank: 'Write a caption',
  maxLength: CAPTION_MAX_LENGTH,
});

/** What a post shows: its photo, or a loop made from the photo. */
export const POST_MEDIA_TYPES = ['image', 'animation'] as const;

export const postMediaTypeSchema = z.enum(POST_MEDIA_TYPES);

export const createPostInput = z.object({
  image: imageKeySchema,
  caption: captionSchema,
});

const postCursorSchema = cursorSchema(z.uuid());

/** Whose posts to list; without a user, the feed of the one who asks. */
export const findPostsInput = z
  .object({ userId: userIdSchema.optional(), cursor: postCursorSchema.optional() })
  .optional();

/** The saved posts are always those of the user who asks. */
export const savedPostsInput = z.object({ cursor: postCursorSchema.optional() }).optional();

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
  /** Whether the user who asks has saved the post. Nobody else is told. */
  isSaved: z.boolean(),
  comments: z.int().nonnegative(),
  createdAt: z.iso.datetime(),
});

export const postPageSchema = pageSchema(postSchema);

export const likePostInput = z.object({ postId: z.uuid() });

/** What `posts.likePost` left behind: true after a like, false after taking it back. */
export const likePostOutput = z.object({ isLiked: z.boolean() });

export const savePostInput = z.object({ postId: z.uuid() });

/** What `posts.savePost` left behind: true after saving, false after taking the post out. */
export const savePostOutput = z.object({ isSaved: z.boolean() });

export type PostMediaType = z.infer<typeof postMediaTypeSchema>;
export type CreatePostInput = z.infer<typeof createPostInput>;
export type FindPostsInput = z.infer<typeof findPostsInput>;
export type SavedPostsInput = z.infer<typeof savedPostsInput>;
export type PostAuthor = z.infer<typeof postAuthorSchema>;
export type LikePostInput = z.infer<typeof likePostInput>;
export type LikePostOutput = z.infer<typeof likePostOutput>;
export type SavePostInput = z.infer<typeof savePostInput>;
export type SavePostOutput = z.infer<typeof savePostOutput>;
export type Post = z.infer<typeof postSchema>;
export type PostPage = z.infer<typeof postPageSchema>;

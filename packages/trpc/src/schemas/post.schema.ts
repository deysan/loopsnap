import { z } from 'zod';

import { animationFilesSchema } from './animation.schema.js';
import { imageKeySchema } from './media.schema.js';
import { cursorSchema, pageSchema } from './page.js';
import { optionalText } from './text.js';
import { userIdSchema } from './user.schema.js';

/** Longest caption, counted after trimming. */
export const CAPTION_MAX_LENGTH = 2200;

/** A post needs no caption. "No caption" is always `''`, whatever blank text was sent. */
export const captionSchema = optionalText({ name: 'Caption', maxLength: CAPTION_MAX_LENGTH });

/** What a post shows: its photo, or a loop made from the photo. */
export const POST_MEDIA_TYPES = ['image', 'animation'] as const;

export const postMediaTypeSchema = z.enum(POST_MEDIA_TYPES);

/** A photo, or a finished loop with the photo it was made from: never both, and none is dropped. */
export const createPostInput = z.union([
  z.object({
    image: imageKeySchema,
    caption: captionSchema,
    animationId: z.never().optional(),
  }),
  z.object({
    animationId: z.uuid(),
    caption: captionSchema,
    image: z.never().optional(),
  }),
]);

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
  /** Address of the uploaded photo, also when the post shows a loop made from it. */
  image: z.string().min(1),
  /** The loop; null for a photo. Its prompt and its style are private to the author. */
  animation: animationFilesSchema.nullable(),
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

/** Why somebody reports a loop. */
export const REPORT_REASONS = [
  'sexual',
  'violence',
  'hate',
  'person_without_consent',
  'other',
] as const;

export const reportReasonSchema = z.enum(REPORT_REASONS);

export const reportPostInput = z.object({ postId: z.uuid(), reason: reportReasonSchema });

/** `wasReported`: the user had reported this post before. Then the first reason stays. */
export const reportPostOutput = z.object({ wasReported: z.boolean() });

export type PostMediaType = z.infer<typeof postMediaTypeSchema>;
export type CreatePostInput = z.infer<typeof createPostInput>;
export type FindPostsInput = z.infer<typeof findPostsInput>;
export type SavedPostsInput = z.infer<typeof savedPostsInput>;
export type PostAuthor = z.infer<typeof postAuthorSchema>;
export type LikePostInput = z.infer<typeof likePostInput>;
export type LikePostOutput = z.infer<typeof likePostOutput>;
export type SavePostInput = z.infer<typeof savePostInput>;
export type SavePostOutput = z.infer<typeof savePostOutput>;
export type ReportReason = z.infer<typeof reportReasonSchema>;
export type ReportPostInput = z.infer<typeof reportPostInput>;
export type ReportPostOutput = z.infer<typeof reportPostOutput>;
export type Post = z.infer<typeof postSchema>;
export type PostPage = z.infer<typeof postPageSchema>;

import { imageKeySchema } from '@repo/trpc/schemas/media';
import { z } from 'zod';

/** Longest caption, counted after trimming. */
export const CAPTION_MAX_LENGTH = 2200;

export const captionSchema = z
  .string()
  .trim()
  .min(1, 'Write a caption')
  .max(CAPTION_MAX_LENGTH, 'Caption is too long');

export const createPostInput = z.object({
  image: imageKeySchema,
  caption: captionSchema,
});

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
  likes: z.number().int().nonnegative(),
  comments: z.number().int().nonnegative(),
  createdAt: z.iso.datetime(),
});

export const feedSchema = z.array(postSchema);

export type CreatePostInput = z.infer<typeof createPostInput>;
export type PostAuthor = z.infer<typeof postAuthorSchema>;
export type Post = z.infer<typeof postSchema>;

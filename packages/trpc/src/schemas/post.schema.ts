import { imageKeySchema } from '@repo/trpc/schemas/media';
import { z } from 'zod';

/** Longest caption, counted after trimming. */
export const CAPTION_MAX_LENGTH = 2200;

// TODO(human): a caption: trimmed, at least 1 character ("Write a caption"), at most
// CAPTION_MAX_LENGTH ("Caption is too long").
export const captionSchema = z.string();

// TODO(human): input of `posts.create`: the uploaded image's key (`imageKeySchema`) and the caption.
export const createPostInput = z.object({ image: imageKeySchema });

// TODO(human): the author shown with a post: `id`, `name`, and `image` (profile picture URL, or
// null when they have none). Only public fields. (`looseObject` only keeps the code around it
// compiling until then: use `z.object`.)
export const postAuthorSchema = z.looseObject({});

// TODO(human): a post as the API returns it: UUID `id`, `user` (the author), `image` (URL),
// `caption`, `likes` and `comments` (whole numbers, not negative), `createdAt` (ISO date-time).
// Use `z.object`, as above.
export const postSchema = z.looseObject({});

// TODO(human): output of `posts.findAll`: a list of posts.
export const feedSchema = z.unknown();

export type CreatePostInput = z.infer<typeof createPostInput>;
export type PostAuthor = z.infer<typeof postAuthorSchema>;
export type Post = z.infer<typeof postSchema>;

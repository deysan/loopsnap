import { z } from 'zod';

import { requiredText } from './text.js';

/** Longest comment, counted after trimming. */
export const COMMENT_MAX_LENGTH = 2200;

export const commentTextSchema = requiredText({
  name: 'Comment',
  blank: 'Write a comment',
  maxLength: COMMENT_MAX_LENGTH,
});

export const createCommentInput = z.object({ postId: z.uuid(), text: commentTextSchema });

export const findCommentsInput = z.object({ postId: z.uuid() });

export const deleteCommentInput = z.object({ commentId: z.uuid() });

/** The comment that `comments.delete` removed. */
export const deleteCommentOutput = z.object({ commentId: z.uuid() });

export const commentAuthorSchema = z.object({
  id: z.string().min(1),
  username: z.string(),
  /** Address of the profile picture; null when the author has none. */
  avatar: z.string().min(1).nullable(),
});

export const commentSchema = z.object({
  id: z.uuid(),
  text: z.string(),
  user: commentAuthorSchema,
  createdAt: z.iso.datetime(),
});

export const commentListSchema = z.array(commentSchema);

export type CreateCommentInput = z.infer<typeof createCommentInput>;
export type FindCommentsInput = z.infer<typeof findCommentsInput>;
export type DeleteCommentInput = z.infer<typeof deleteCommentInput>;
export type DeleteCommentOutput = z.infer<typeof deleteCommentOutput>;
export type Comment = z.infer<typeof commentSchema>;

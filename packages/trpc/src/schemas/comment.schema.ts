import { z } from 'zod';

/** Longest comment, counted after trimming. */
export const COMMENT_MAX_LENGTH = 2200;

export const commentTextSchema = z
  .string()
  .trim()
  // Not `min(1)`: PostgreSQL also counts U+0085 as a space, `trim` does not.
  .regex(/[^\s\u0085]/, 'Write a comment')
  .max(COMMENT_MAX_LENGTH, 'Comment is too long')
  // PostgreSQL cannot store this character in a text.
  .refine((text) => !text.includes('\0'), 'Comment has a character that is not allowed');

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

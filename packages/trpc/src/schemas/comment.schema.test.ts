import {
  COMMENT_MAX_LENGTH,
  commentSchema,
  commentTextSchema,
  createCommentInput,
  deleteCommentInput,
  findCommentsInput,
} from '@repo/trpc/schemas/comment';
import { describe, expect, it } from 'vitest';

const ID = '0193b6a0-7c1e-7000-8000-1a2b3c4d5e6f';

const validComment = {
  id: ID,
  text: 'Nice!',
  user: { id: 'u1JqZ8tY', username: 'Ada Lovelace', avatar: null },
  createdAt: '2026-12-23T10:00:00.000Z',
};

/** The messages of a failed parse, so a test proves which rule refused the value. */
const messages = (text: string) =>
  commentTextSchema.safeParse(text).error?.issues.map((issue) => issue.message);

describe('commentTextSchema', () => {
  it('trims the text and keeps line breaks and markup inside it', () => {
    expect(commentTextSchema.parse(' \n <b>One</b>\ntwo \t')).toBe('<b>One</b>\ntwo');
  });

  it.each(['', '   ', '\t\n \u00a0', '\u0085'])('refuses the blank text %j', (text) => {
    expect(messages(text)).toEqual(['Write a comment']);
  });

  it('refuses the NUL character, which PostgreSQL cannot store', () => {
    expect(messages('a\0b')).toEqual(['Comment has a character that is not allowed']);
  });

  it(`accepts ${COMMENT_MAX_LENGTH} characters after trimming and refuses one more`, () => {
    const longest = 'a'.repeat(COMMENT_MAX_LENGTH);
    expect(commentTextSchema.parse(` ${longest} `)).toBe(longest);
    expect(messages(`${longest}a`)).toEqual(['Comment is too long']);
  });
});

describe('comment inputs', () => {
  it('drop anything else, such as a user id', () => {
    expect(createCommentInput.parse({ postId: ID, text: ' Hi ', userId: 'u2' })).toEqual({
      postId: ID,
      text: 'Hi',
    });
    expect(deleteCommentInput.parse({ commentId: ID, userId: 'u2' })).toEqual({ commentId: ID });
  });

  it.each([undefined, null, 1, 'not-an-id'])('refuse the id %j', (id) => {
    expect(createCommentInput.safeParse({ postId: id, text: 'Hi' }).success).toBe(false);
    expect(findCommentsInput.safeParse({ postId: id }).success).toBe(false);
    expect(deleteCommentInput.safeParse({ commentId: id }).success).toBe(false);
  });
});

describe('commentSchema', () => {
  it('accepts a comment as the API returns it, with or without a picture', () => {
    expect(commentSchema.parse(validComment)).toEqual(validComment);
    const user = { ...validComment.user, avatar: '/api/uploads/ada.webp' };
    expect(commentSchema.safeParse({ ...validComment, user }).success).toBe(true);
  });

  it('drops author fields that are not part of the contract, such as the email', () => {
    const user = { ...validComment.user, email: 'ada@example.com' };
    expect(commentSchema.parse({ ...validComment, user })).toEqual(validComment);
  });

  it.each([
    ['a numeric id', { id: 4 }],
    ['a date that is not ISO 8601', { createdAt: 'Wed Dec 23 2026' }],
    ['a missing author', { user: undefined }],
    ['an empty picture address', { user: { ...validComment.user, avatar: '' } }],
  ])('refuses %s', (_name, change) => {
    expect(commentSchema.safeParse({ ...validComment, ...change }).success).toBe(false);
  });
});

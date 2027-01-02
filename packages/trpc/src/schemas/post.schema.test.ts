import { describe, expect, it } from 'vitest';

import {
  CAPTION_MAX_LENGTH,
  captionSchema,
  createPostInput,
  postPageSchema,
  findPostsInput,
  likePostInput,
  postSchema,
  REPORT_REASONS,
  reportPostInput,
} from './post.schema.js';

const validPost = {
  id: '0193b6a0-7c1e-7000-8000-1a2b3c4d5e6f',
  user: { id: 'u1JqZ8tY', name: 'Ada Lovelace', image: null },
  image: '/uploads/0193b6a0-7c1e-7000-8000-1a2b3c4d5e6f.webp',
  animation: null,
  caption: 'Sunset',
  likes: 0,
  isLiked: false,
  isSaved: false,
  comments: 0,
  createdAt: '2026-12-21T10:00:00.000Z',
};

/** The messages of a failed parse, so a test proves which rule refused the value. */
function messages(result: { success: boolean; error?: { issues: { message: string }[] } }) {
  return result.error?.issues.map((issue) => issue.message) ?? [];
}

describe('captionSchema', () => {
  it('trims the caption', () => {
    expect(captionSchema.parse('  Sunset at the lake \n')).toBe('Sunset at the lake');
  });

  it('keeps markup and quotes as typed (the web renders the caption as text)', () => {
    const caption = '<b>Bold?</b> <i>no</i> & "quotes"';
    expect(captionSchema.parse(caption)).toBe(caption);
  });

  it.each([
    ['empty', ''],
    ['spaces only', '   '],
    ['whitespace only', '\t\n \u00a0'],
    ['a next-line character only', '\u0085'],
    ['more spaces than a caption may have characters', ' '.repeat(CAPTION_MAX_LENGTH + 1)],
  ])('turns a caption that is %s into an empty one', (_name, caption) => {
    expect(captionSchema.parse(caption)).toBe('');
  });

  it('refuses the NUL character, which PostgreSQL cannot store', () => {
    expect(messages(captionSchema.safeParse('a\0b'))).toEqual([
      'Caption has a character that is not allowed',
    ]);
  });

  it(`accepts ${CAPTION_MAX_LENGTH} characters and refuses one more`, () => {
    expect(captionSchema.safeParse('a'.repeat(CAPTION_MAX_LENGTH)).success).toBe(true);
    const result = captionSchema.safeParse('a'.repeat(CAPTION_MAX_LENGTH + 1));
    expect(result.success).toBe(false);
    expect(messages(result)).toEqual(['Caption is too long']);
  });

  it('counts the length after trimming', () => {
    expect(captionSchema.safeParse(` ${'a'.repeat(CAPTION_MAX_LENGTH)} `).success).toBe(true);
  });
});

describe('createPostInput', () => {
  it('takes an image key and a caption, trimmed', () => {
    expect(createPostInput.parse({ image: 'a.webp', caption: ' Hi ' })).toEqual({
      image: 'a.webp',
      caption: 'Hi',
    });
  });

  it('refuses a missing caption or image', () => {
    expect(createPostInput.safeParse({ image: 'a.webp' }).success).toBe(false);
    expect(createPostInput.safeParse({ caption: 'Hi' }).success).toBe(false);
  });

  it('refuses an image key with a path', () => {
    expect(messages(createPostInput.safeParse({ image: '../a.webp', caption: 'Hi' }))).toEqual([
      'Invalid image',
    ]);
  });

  it('takes a loop instead of an image', () => {
    const animationId = validPost.id;
    expect(createPostInput.parse({ animationId, caption: ' Hi ' })).toEqual({
      animationId,
      caption: 'Hi',
    });
    expect(createPostInput.safeParse({ animationId: 'loop-1', caption: 'Hi' }).success).toBe(false);
  });

  it('refuses an image and a loop together, and neither', () => {
    const both = { image: 'a.webp', animationId: validPost.id, caption: 'Hi' };
    expect(createPostInput.safeParse(both).success).toBe(false);
    expect(createPostInput.safeParse({ caption: 'Hi' }).success).toBe(false);
  });

  it.each([{ image: 'a.webp' }, { animationId: validPost.id }])(
    'takes %j with a blank caption, but not without one or with one that is too long',
    (media) => {
      expect(createPostInput.parse({ ...media, caption: ' ' })).toEqual({ ...media, caption: '' });
      expect(createPostInput.safeParse(media).success).toBe(false);
      const long = 'a'.repeat(CAPTION_MAX_LENGTH + 1);
      expect(messages(createPostInput.safeParse({ ...media, caption: long }))).toEqual([
        'Caption is too long',
      ]);
    },
  );
});

describe('postSchema', () => {
  it('accepts a post as the API returns it', () => {
    expect(postSchema.parse(validPost)).toEqual(validPost);
  });

  it('has only the addresses of a loop, never its prompt', () => {
    const files = { video: '/uploads/a.mp4', gif: '/uploads/a.gif', poster: '/uploads/a.webp' };
    const animation = { ...files, id: validPost.id, prompt: 'my secret', preset: 'custom_prompt' };
    expect(postSchema.parse({ ...validPost, animation }).animation).toEqual(files);
  });

  it('accepts an author with a profile picture', () => {
    const post = { ...validPost, user: { ...validPost.user, image: '/uploads/me.webp' } };
    expect(postSchema.safeParse(post).success).toBe(true);
  });

  it('drops fields that are not part of the contract, such as the author email', () => {
    const post = { ...validPost, user: { ...validPost.user, email: 'ada@example.com' } };
    expect(postSchema.parse(post).user).toEqual(validPost.user);
  });

  it.each([
    ['a numeric id', { id: 4 }],
    ['an id that is not a UUID', { id: 'post-4' }],
    ['a date that is not ISO 8601', { createdAt: 'Mon Dec 21 2026' }],
    ['negative likes', { likes: -1 }],
    ['a missing isLiked', { isLiked: undefined }],
    ['a missing isSaved', { isSaved: undefined }],
    ['fractional comments', { comments: 1.5 }],
    ['an empty image', { image: '' }],
    ['a missing animation', { animation: undefined }],
    ['an animation without its files', { animation: {} }],
    ['a missing author', { user: undefined }],
    ['an author without a name', { user: { id: 'u1', image: null } }],
    ['an author picture that is undefined instead of null', { user: { id: 'u1', name: 'A' } }],
  ])('refuses %s', (_name, change) => {
    expect(postSchema.safeParse({ ...validPost, ...change }).success).toBe(false);
  });
});

describe('likePostInput', () => {
  it('takes a post id and drops anything else, such as a user id', () => {
    expect(likePostInput.parse({ postId: validPost.id, userId: 'u2' })).toEqual({
      postId: validPost.id,
    });
  });

  it.each([{}, { postId: null }, { postId: 1 }, { postId: 'not-an-id' }])('refuses %j', (input) => {
    expect(likePostInput.safeParse(input).success).toBe(false);
  });
});

describe('findPostsInput', () => {
  it.each([undefined, {}, { userId: 'u1JqZ8tY' }])('accepts %j', (input) => {
    expect(findPostsInput.parse(input)).toEqual(input);
  });

  // An empty id must not fall back to the posts of everybody.
  it.each([{ userId: '' }, { userId: null }, { userId: 1 }])('refuses %j', (input) => {
    expect(findPostsInput.safeParse(input).success).toBe(false);
  });
});

describe('postPageSchema', () => {
  it('is a page of posts', () => {
    const page = { items: [validPost, validPost], nextCursor: null };
    expect(postPageSchema.parse(page)).toEqual(page);
    expect(postPageSchema.safeParse({ ...page, items: [{ ...validPost, id: 4 }] }).success).toBe(
      false,
    );
    expect(postPageSchema.safeParse([validPost]).success).toBe(false);
  });
});

describe('reportPostInput', () => {
  it.each(REPORT_REASONS)('takes the reason %s, and drops the id of another user', (reason) => {
    const input = { postId: validPost.id, reason };
    expect(reportPostInput.parse({ ...input, userId: 'u2' })).toEqual(input);
  });

  it.each([
    { postId: validPost.id },
    { postId: validPost.id, reason: 'I do not like it' },
    { postId: 'post-1', reason: 'other' },
    { reason: 'other' },
  ])('refuses %j', (input) => {
    expect(reportPostInput.safeParse(input).success).toBe(false);
  });
});

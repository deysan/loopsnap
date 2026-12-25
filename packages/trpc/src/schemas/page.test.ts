import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { cursorSchema, pageSchema, splitCursor } from './page.js';
import { userIdSchema } from './user.schema.js';

const ID = '0193b6a0-7c1e-7000-8000-1a2b3c4d5e6f';
const TIME = '2026-12-21T10:00:00.123456Z';

describe('cursorSchema', () => {
  const cursor = cursorSchema(z.uuid());

  it('accepts a time with microseconds and an id', () => {
    expect(cursor.parse(`${TIME}_${ID}`)).toBe(`${TIME}_${ID}`);
  });

  it.each([
    ['a word', 'nonsense'],
    ['nothing', ''],
    ['only a time', TIME],
    ['an empty id', `${TIME}_`],
    ['an id of another kind', `${TIME}_12`],
    ['only milliseconds', `2026-12-21T10:00:00.123Z_${ID}`],
    ['a day that does not exist', `2026-02-30T10:00:00.123456Z_${ID}`],
    ['a year that PostgreSQL does not have', `0000-01-01T00:00:00.000000Z_${ID}`],
    ['an endless text', `${TIME}_${ID}${'a'.repeat(300)}`],
  ])('refuses %s', (_name, value) => {
    expect(cursor.safeParse(value).success).toBe(false);
  });

  it('takes ids with the separator in them, and refuses NUL', () => {
    const ofUsers = cursorSchema(userIdSchema);
    expect(ofUsers.safeParse(`${TIME}_a_b`).success).toBe(true);
    expect(splitCursor(`${TIME}_a_b`)).toEqual({ time: TIME, id: 'a_b' });
    expect(ofUsers.safeParse(`${TIME}_a\0b`).success).toBe(false);
  });
});

describe('pageSchema', () => {
  it('needs the items and says whether more come', () => {
    const page = pageSchema(z.string());
    expect(page.safeParse({ items: ['a'], nextCursor: null }).success).toBe(true);
    expect(page.safeParse({ items: ['a'] }).success).toBe(false);
    expect(page.safeParse({ items: [1], nextCursor: null }).success).toBe(false);
  });
});

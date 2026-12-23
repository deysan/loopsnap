import { describe, expect, it } from 'vitest';

import { createStoryInput, storyGroupSchema } from './story.schema.js';

const story = {
  id: '0193b6a0-7c1e-7000-8000-1a2b3c4d5e6f',
  image: '/api/uploads/a.webp',
  createdAt: '2026-12-23T10:00:00.000Z',
  expiresAt: '2026-12-24T10:00:00.000Z',
};
const group = { userId: 'u1', username: 'Ada', avatar: null, stories: [story] };

describe('createStoryInput', () => {
  it('keeps the photo and drops everything else', () => {
    const input = { image: 'a.webp', userId: 'u2', expiresAt: '2027-12-23T10:00:00.000Z' };
    expect(createStoryInput.parse(input)).toEqual({ image: 'a.webp' });
  });

  it.each([{}, { image: '' }, { image: 1 }, { image: null }, { image: 'https://a.example/b.png' }])(
    'refuses %j',
    (input) => {
      expect(createStoryInput.safeParse(input).success).toBe(false);
    },
  );
});

describe('storyGroupSchema', () => {
  it('accepts a user without a picture', () => {
    expect(storyGroupSchema.parse(group)).toEqual(group);
  });

  it('refuses a group without stories', () => {
    expect(storyGroupSchema.safeParse({ ...group, stories: [] }).success).toBe(false);
  });
});

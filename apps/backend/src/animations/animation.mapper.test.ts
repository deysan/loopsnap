import { animationSchema } from '@repo/trpc/schemas';
import { describe, expect, it } from 'vitest';

import { toAnimation } from './animation.mapper.js';
import type { Animation as AnimationRow } from './animations.schema.js';

const FINISHED = new Date('2026-12-30T10:00:00.000Z');
const HOUR = 60 * 60 * 1000;
const after = (ms: number) => new Date(FINISHED.getTime() + ms);

const waiting: AnimationRow = {
  id: '0193b6a0-7c1e-7000-8000-1a2b3c4d5e6f',
  userId: 'u1',
  sourceImage: 'photo.webp',
  preset: 'custom_prompt',
  prompt: 'Waves',
  provider: 'fal',
  model: 'gemini-omni-flash-1.2',
  providerJobId: 'job-1',
  status: 'succeeded',
  error: null,
  mp4Key: 'a.mp4',
  gifKey: 'a.gif',
  posterKey: 'a.webp',
  reservedCostUsd: 0.27,
  billedCostUsd: 0.26,
  createdAt: new Date('2026-12-30T09:59:00.000Z'),
  startedAt: new Date('2026-12-30T09:59:01.000Z'),
  finishedAt: FINISHED,
  closedAt: null,
  closedReason: null,
  checkResult: 'allowed',
  checkedAt: new Date('2026-12-30T09:59:00.500Z'),
  checkCategories: null,
};
const noFiles = { mp4Key: null, gifKey: null, posterKey: null };
const files = { video: '/files/a.mp4', gif: '/files/a.gif', poster: '/files/a.webp' };

const storage = { publicUrl: (key: string) => `/files/${key}` };
const show = (change: Partial<AnimationRow> = {}, now = after(HOUR)) =>
  toAnimation({ ...waiting, ...change }, now, storage);

describe('toAnimation', () => {
  it('shows a loop that waits, and nothing that is only for developers', () => {
    const loop = show();

    // Not `toEqual` alone: the schema would drop a field too many, so compare before it does.
    expect(loop).toStrictEqual({
      id: waiting.id,
      status: 'succeeded',
      preset: 'custom_prompt',
      prompt: 'Waves',
      image: '/files/photo.webp',
      imageKey: 'photo.webp',
      files,
      closedReason: null,
      failure: null,
      createdAt: '2026-12-30T09:59:00.000Z',
      expiresAt: '2026-12-31T10:00:00.000Z',
    });
    expect(animationSchema.parse(loop)).toEqual(loop);
  });

  it.each([
    ['prompt_refused', 'prompt_refused'],
    ['photo_refused', 'photo_refused'],
    ['photo_and_prompt_refused', 'photo_and_prompt_refused'],
    ['check_unavailable', 'check_unavailable'],
    ['content_policy_violation', 'refused_by_company'],
    ['time_limit', 'other'],
    ['constructor', 'other'],
  ])('shows the failure %s as %s, and not the code itself', (error, failure) => {
    const loop = show({ ...noFiles, status: 'failed', error, checkCategories: ['violence'] });

    expect(loop.failure).toBe(failure);
    expect(animationSchema.parse(loop)).toStrictEqual(loop);
  });

  it('ends the waiting after exactly 24 hours, without a cleanup', () => {
    expect(show({}, after(24 * HOUR - 1))).toMatchObject({
      files,
      closedReason: null,
      expiresAt: '2026-12-31T10:00:00.000Z',
    });
    expect(show({}, after(24 * HOUR))).toMatchObject({
      status: 'succeeded',
      files: null,
      closedReason: 'expired',
      expiresAt: null,
    });
  });

  it('shows the files of a shared loop for ever', () => {
    const shared = { closedAt: after(HOUR), closedReason: 'shared' } as const;

    expect(show(shared, after(1_000 * HOUR))).toMatchObject({
      files,
      closedReason: 'shared',
      expiresAt: null,
    });
  });

  it.each(['discarded', 'expired'] as const)(
    'hides the files of a loop that was %s, also when they are still there',
    (closedReason) => {
      const expected = { files: null, closedReason, expiresAt: null };

      expect(show({ closedAt: after(HOUR), closedReason })).toMatchObject(expected);
      expect(show({ closedAt: after(HOUR), closedReason, ...noFiles })).toMatchObject(expected);
    },
  );

  it.each([
    ['queued', { startedAt: null, finishedAt: null }],
    ['processing', { finishedAt: null }],
    ['canceled', {}],
    ['failed', { error: 'time_limit' }],
  ] as const)('shows a %s loop without files, a time and the error', (status, change) => {
    const loop = show({ status, ...noFiles, ...change }, after(48 * HOUR));

    expect(loop).toMatchObject({ status, files: null, closedReason: null, expiresAt: null });
    expect(JSON.stringify(loop)).not.toMatch(/time_limit|error|fal|gemini|0\.2/);
  });
});

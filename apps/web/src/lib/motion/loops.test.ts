import { describe, expect, it } from 'vitest';

import { makeLoop, ready } from '@/test/loops';

import { isBeingMade, isDropped, isOpenLoop, isReady, laterOf } from './loops';

const queued = makeLoop();
const processing = { ...queued, status: 'processing' as const };
const finished = { ...queued, ...ready() };
const canceled = { ...queued, status: 'canceled' as const };
const shared = { ...finished, closedReason: 'shared' as const };

it('knows which loops are open', () => {
  expect([queued, processing, finished, canceled, shared].map(isOpenLoop)).toEqual([
    true,
    true,
    true,
    false,
    false,
  ]);
  expect([processing, finished].map(isBeingMade)).toEqual([true, false]);
  expect([processing, finished, shared].map(isReady)).toEqual([false, true, false]);
});

it('knows which loops ended without a post, and that a failure is something else', () => {
  const expired = { ...finished, closedReason: 'expired' as const };
  const discarded = { ...finished, closedReason: 'discarded' as const };
  const failed = { ...queued, status: 'failed' as const };
  expect([canceled, discarded, expired].map(isDropped)).toEqual([true, true, true]);
  expect([processing, finished, shared, failed].map(isDropped)).toEqual(Array(4).fill(false));
});

describe('laterOf', () => {
  it.each([
    [queued, processing],
    [processing, finished],
    [processing, canceled],
    [finished, shared],
  ])('never goes back', (earlier, later) => {
    expect(laterOf(earlier, later)).toBe(later);
    expect(laterOf(later, earlier)).toBe(later);
  });
});

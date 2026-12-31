import { describe, expect, it } from 'vitest';

import { makeLoop, ready } from '@/test/loops';

import { isBeingMade, isOpenLoop, isReady, laterOf } from './loops';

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

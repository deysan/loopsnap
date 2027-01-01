import { ANIMATION_FAILURES, type MotionLimits } from '@repo/trpc/schemas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { makeLimits } from '@/test/loops';

import * as messages from './messages';
import {
  canStartLoop,
  failureMessage,
  isOnlyWaiting,
  isStyleAvailable,
  loopsLeftText,
  mayWorkAgain,
  motionNotice,
} from './messages';
import { MOTION_STYLES } from './styles';

const { keptText } = messages;

// Midnight UTC is a quarter to six there.
beforeEach(() => {
  vi.stubEnv('TZ', 'Asia/Kathmandu');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const off = makeLimits({ isAvailable: false, loopsLeft: 0, falStyles: 'switched_off' });
const none = makeLimits({ loopsLeft: 0, falStyles: 'budget_used_up' });
const switchedOff = makeLimits({ falStyles: 'switched_off' });
const usedUp = makeLimits({ falStyles: 'budget_used_up' });

const usable = (limits: MotionLimits, hasOpenLoop = false) =>
  MOTION_STYLES.filter(({ preset }) => canStartLoop(limits, hasOpenLoop, preset)).map(
    ({ name }) => name,
  );

describe('motionNotice', () => {
  it('names the first reason that is true, and which styles can still be used', () => {
    const free = ['Slow zoom', 'Parallax'];

    expect(motionNotice(off, true)).toMatch(/Motion is not available/);
    expect(usable(off)).toEqual([]);
    expect(MOTION_STYLES.some(({ preset }) => isStyleAvailable(off, preset))).toBe(false);

    expect(motionNotice(none, true)).toMatch(/one loop at a time/);
    expect(usable(makeLimits(), true)).toEqual([]);

    expect(motionNotice(none, false)).toMatch(/all your loops of today.* Saturday at 5:45/);
    expect(usable(none)).toEqual([]);

    expect(motionNotice(switchedOff, false)).toMatch(/not available.*your own limit/);
    expect(usable(switchedOff)).toEqual(free);

    expect(motionNotice(usedUp, false)).toMatch(/limit.*not your own limit.*Saturday at 5:45/);
    expect(usable(usedUp)).toEqual(free);

    expect(motionNotice(makeLimits(), false)).toBeNull();
    expect(usable(makeLimits())).toHaveLength(5);
  });

  it('never mentions what only developers know', () => {
    const texts = [
      ...[off, none, switchedOff, usedUp].flatMap((limits) => [
        motionNotice(limits, false),
        motionNotice(limits, true),
      ]),
      ...Object.values(messages).filter((value) => typeof value === 'string'),
      ...ANIMATION_FAILURES.map(failureMessage),
    ];

    expect(texts.length).toBeGreaterThan(12);
    for (const text of texts) {
      expect(text).not.toMatch(/\$|usd|dollar|budget|provider|ANIMATION_|\b[45]\d\d\b/i);
    }
  });
});

it('tells how many loops are left', () => {
  expect(loopsLeftText(makeLimits({ loopsLeft: 2 }))).toBe('2 of 3 loops left today');
  expect(loopsLeftText(none)).toBe('No loops left today');
});

it('tells until when a loop is kept', () => {
  expect(keptText('2027-01-02T00:00:00.000Z')).toMatch(/24 hours, until Saturday at 5:45/);
});

describe('failureMessage', () => {
  it('says what the user can do, and that the loop did not count', () => {
    for (const failure of ANIMATION_FAILURES) {
      expect(failureMessage(failure)).toMatch(/did not count for today's limit/);
    }
    expect(failureMessage('prompt_refused')).toMatch(/prompt breaks the rules.*change the prompt/);
    expect(failureMessage('prompt_refused')).not.toMatch(/photo/);
    expect(failureMessage('photo_refused')).toMatch(/photo breaks the rules.*use another one/);
    expect(failureMessage('photo_refused')).not.toMatch(/prompt/i);
    expect(failureMessage('photo_and_prompt_refused')).toMatch(/photo and its prompt.*change one/);
    expect(failureMessage('refused_by_company')).toMatch(/company.*prompt or use another photo/);
    expect(failureMessage('check_unavailable')).toMatch(/at the moment.*again later/);
    expect(failureMessage('check_unavailable')).not.toMatch(/rule|allowed/i);
  });

  it('offers the same loop again only when nobody refused it', () => {
    expect(ANIMATION_FAILURES.filter(mayWorkAgain)).toEqual(['check_unavailable', 'other']);
  });
});

it('knows when only too many attempts are in the way', () => {
  const tryAgainAt = '2027-01-01T10:07:00.000Z';
  expect(isOnlyWaiting(makeLimits({ tryAgainAt }))).toBe(true);
  expect(isOnlyWaiting(makeLimits({ tryAgainAt, falStyles: 'budget_used_up' }))).toBe(true);
  expect(isOnlyWaiting(makeLimits())).toBe(false);
  expect(isOnlyWaiting(makeLimits({ tryAgainAt, loopsLeft: 0 }))).toBe(false);
  expect(isOnlyWaiting(makeLimits({ tryAgainAt, isAvailable: false }))).toBe(false);
});

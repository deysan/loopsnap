import type { MotionLimits } from '@repo/trpc/schemas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { makeLimits } from '@/test/loops';

import * as messages from './messages';
import { canStartLoop, isStyleAvailable, loopsLeftText, motionNotice } from './messages';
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

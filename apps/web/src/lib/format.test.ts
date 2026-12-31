import { afterEach, describe, expect, it, vi } from 'vitest';

import { formatCount, formatMoment, formatRelativeTime } from './format';

const now = new Date('2026-12-20T12:00:00Z');
const before = (ms: number) => new Date(now.getTime() - ms);
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe('formatRelativeTime', () => {
  it.each([
    [0, 'just now'],
    [59 * SECOND, 'just now'],
    [MINUTE, '1 minute ago'],
    [59 * MINUTE + 59 * SECOND, '59 minutes ago'],
    [HOUR, '1 hour ago'],
    [2 * HOUR, '2 hours ago'],
    [23 * HOUR + 59 * MINUTE, '23 hours ago'],
    [DAY, '1 day ago'],
    [6 * DAY + 23 * HOUR, '6 days ago'],
    [7 * DAY, '1 week ago'],
    [27 * DAY, '3 weeks ago'],
  ])('%i ms before now reads "%s"', (elapsed, expected) => {
    expect(formatRelativeTime(before(elapsed), now)).toBe(expected);
  });

  it('shows the date after four weeks', () => {
    expect(formatRelativeTime(new Date('2026-11-01T08:00:00Z'), now)).toBe('November 1, 2026');
  });

  it('gives an empty string for an invalid date', () => {
    expect(formatRelativeTime(new Date('not a date'), now)).toBe('');
  });

  it('treats a time in the future as just now', () => {
    expect(formatRelativeTime(new Date(now.getTime() + 5 * MINUTE), now)).toBe('just now');
  });
});

describe('formatCount', () => {
  it.each([
    [0, '0 likes'],
    [1, '1 like'],
    [2, '2 likes'],
    [1284, '1,284 likes'],
  ])('%i reads "%s"', (count, expected) => {
    expect(formatCount(count, 'like', 'likes')).toBe(expected);
  });
});

describe('formatMoment', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    ['UTC', 'Saturday at 12:00 AM'],
    ['Asia/Kathmandu', 'Saturday at 5:45 AM'],
    ['America/New_York', 'Friday at 7:00 PM'],
  ])('uses the time zone of the user (%s)', (zone, expected) => {
    vi.stubEnv('TZ', zone);
    const text = formatMoment(new Date('2027-01-02T00:00:00.000Z'));
    // Newer versions of Intl put a narrow space before AM.
    expect(text.replaceAll('\u202f', ' ')).toBe(expected);
  });
});

// Text formatting for the UI. English only for now; the locale is fixed so the server and the
// browser always produce the same text.

const LOCALE = 'en';

const relativeTime = new Intl.RelativeTimeFormat(LOCALE, { numeric: 'always' });
const numbers = new Intl.NumberFormat(LOCALE);
const dates = new Intl.DateTimeFormat(LOCALE, {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  timeZone: 'UTC',
});

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

/**
 * How long ago `date` was, as a feed shows it: "just now", "5 minutes ago", "2 hours ago",
 * "3 days ago", "2 weeks ago", and the date itself after four weeks. A date in the future (clock
 * skew between machines) counts as "just now".
 */
export function formatRelativeTime(date: Date, now: Date): string {
  const elapsed = now.getTime() - date.getTime();
  if (elapsed < MINUTE) return 'just now';
  if (elapsed < HOUR) return relativeTime.format(-Math.floor(elapsed / MINUTE), 'minute');
  if (elapsed < DAY) return relativeTime.format(-Math.floor(elapsed / HOUR), 'hour');
  if (elapsed < WEEK) return relativeTime.format(-Math.floor(elapsed / DAY), 'day');
  if (elapsed < 4 * WEEK) return relativeTime.format(-Math.floor(elapsed / WEEK), 'week');
  return dates.format(date);
}

/** A count with its noun: "0 likes", "1 like", "1,284 likes". */
export function formatCount(count: number, singular: string, plural: string): string {
  return `${numbers.format(count)} ${count === 1 ? singular : plural}`;
}

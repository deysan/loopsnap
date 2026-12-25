import type { Page } from '@repo/trpc/schemas';
import { splitCursor } from '@repo/trpc/schemas';
import { sql, type AnyColumn, type SQL } from 'drizzle-orm';

// Paging by position in the order ("keyset"), not by number: `offset` counts from the top, so a new
// row on top would repeat the last entry of the page before.

/** Most entries in one page of any list. Divisible by three, for the grid of a profile. */
export const PAGE_SIZE = 24;

/** The two columns a list is sorted by, both descending. `id` breaks ties, so it must be unique. */
export type Keyset = { time: AnyColumn; id: AnyColumn };

/**
 * Selects the cursor of a row (`cursorSchema`). Written by PostgreSQL, because a JavaScript date
 * has no microseconds: the next page would skip the rows of the same millisecond.
 */
export const cursorOf = ({ time, id }: Keyset): SQL<string> =>
  sql<string>`to_char(${time} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || '_' || ${id}`;

/** Only the rows after the cursor; all rows without one. Compares both columns as one value. */
export function afterCursor({ time, id }: Keyset, cursor: string | undefined): SQL | undefined {
  if (cursor === undefined) return undefined;
  const last = splitCursor(cursor);
  return sql`(${time}, ${id}) < (${last.time}::timestamptz, ${last.id})`;
}

/** For `limit`: one row more than a page, which tells whether another page comes. */
export const PAGE_ROWS = PAGE_SIZE + 1;

/** Makes a page of at most `PAGE_ROWS` rows. */
export function toPage<Row extends { cursor: string }, Item>(
  rows: Row[],
  toItem: (row: Row) => Item,
): Page<Item> {
  const shown = rows.slice(0, PAGE_SIZE);
  return {
    items: shown.map(toItem),
    nextCursor: rows.length > PAGE_SIZE ? (shown.at(-1)?.cursor ?? null) : null,
  };
}

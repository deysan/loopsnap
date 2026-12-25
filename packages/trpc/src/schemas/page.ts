import { z } from 'zod';

/** With microseconds, as PostgreSQL keeps them. It has no year 0. */
const TIME = z.iso.datetime({ precision: 6 }).regex(/^(?!0000)/);
const SEPARATOR = '_';
const MAX_LENGTH = 300;

/**
 * Where the next page of a list starts: `<time>_<id>` of the last entry of the page before.
 *
 * @param id what the ids in that list look like.
 */
export const cursorSchema = (id: z.ZodType<string>) =>
  z
    .string()
    .max(MAX_LENGTH)
    .refine((cursor) => {
      const { time, id: lastId } = splitCursor(cursor);
      return TIME.safeParse(time).success && id.safeParse(lastId).success;
    }, 'Invalid cursor');

/** The two halves of a cursor. The id may have the separator in it, the time never. */
export function splitCursor(cursor: string): { time: string; id: string } {
  const end = cursor.indexOf(SEPARATOR);
  return { time: cursor.slice(0, Math.max(end, 0)), id: cursor.slice(end + 1) };
}

/** One part of a list. `nextCursor` is null when nothing comes after it. */
export const pageSchema = <Item extends z.ZodType>(item: Item) =>
  z.object({ items: z.array(item), nextCursor: z.string().nullable() });

export type Page<Item> = { items: Item[]; nextCursor: string | null };

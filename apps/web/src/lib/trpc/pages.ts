import type { Page } from '@repo/trpc/schemas';
import type { InfiniteData } from '@tanstack/react-query';

/**
 * A list as React Query caches it: the pages loaded so far. `Param` is tRPC's type of the cursor,
 * which is wider than a string for a procedure whose whole input is optional.
 */
export type Pages<Item, Param = unknown> = InfiniteData<Page<Item>, Param>;

/** For `infiniteQueryOptions` of a list. A null cursor ends it. */
export const byCursor = {
  getNextPageParam: (last: Page<unknown>): string | null => last.nextCursor,
  // By default a request made offline waits for the network without a word, and the list seems to
  // end. Failing lets `LoadMore` say so.
  networkMode: 'always' as const,
  // That mode would switch this off.
  refetchOnReconnect: true,
};

/** Every entry loaded so far, in the order of the API. */
export const itemsOf = <Item>(pages: Pages<Item>): Item[] =>
  pages.pages.flatMap(({ items }) => items);

/** Changes the entries of each page. */
export const mapPages = <Item, Param>(
  pages: Pages<Item, Param>,
  change: (items: Item[], index: number) => Item[],
): Pages<Item, Param> => ({
  ...pages,
  pages: pages.pages.map((page, index) => ({ ...page, items: change(page.items, index) })),
});

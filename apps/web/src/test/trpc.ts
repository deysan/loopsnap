import type { Page } from '@repo/trpc/schemas';
import type { Mock } from 'vitest';

type Fetch = typeof fetch;

/** The HTTP answer of the backend's tRPC server to a batch with one successful call. */
export function trpcData(data: unknown): Response {
  return Response.json([{ result: { data } }]);
}

/** The HTTP answer to a batch with one failed call. */
export function trpcError(httpStatus: number, code: string, message = 'server text'): Response {
  return Response.json([{ error: { message, code: -32000, data: { code, httpStatus } } }], {
    status: httpStatus,
  });
}

/** The addresses `fetch` was called with that contain `part`. */
export function callsTo(fetchMock: Mock<Fetch>, part: string): string[] {
  return fetchMock.mock.calls
    .map(([input]) => addressOf(input))
    .filter((url) => url.includes(part));
}

export function addressOf(input: Parameters<Fetch>[0]): string {
  if (typeof input === 'string') return input;
  return input instanceof URL ? input.href : input.url;
}

/** The only page of a list, as the API returns it. */
export const pageOf = <Item>(items: Item[], nextCursor: string | null = null): Page<Item> => ({
  items,
  nextCursor,
});

/** The page of `items` that starts at `cursor`, which is a position here. */
export function pageAt<Item>(items: Item[], cursor: string | undefined, size: number): Page<Item> {
  const start = Number(cursor ?? 0);
  const end = start + size;
  return pageOf(items.slice(start, end), end < items.length ? String(end) : null);
}

/** The answer to a batch with one call for a list that has only one page. */
export const trpcPage = (items: unknown[]): Response => trpcData(pageOf(items));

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

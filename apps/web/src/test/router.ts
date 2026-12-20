import type { useRouter } from 'next/navigation';
import { vi } from 'vitest';

type AppRouter = ReturnType<typeof useRouter>;

/**
 * The router every component gets from `useRouter()` in tests (mocked in `setup.ts`): jsdom has no
 * Next.js app router. Tests assert on these spies; `setup.ts` resets them after each test.
 * Spread copies the same spy objects, so a call through `routerInstance` shows on `router`.
 */
export const router = {
  back: vi.fn<AppRouter['back']>(),
  forward: vi.fn<AppRouter['forward']>(),
  refresh: vi.fn<AppRouter['refresh']>(),
  push: vi.fn<AppRouter['push']>(),
  replace: vi.fn<AppRouter['replace']>(),
  prefetch: vi.fn<AppRouter['prefetch']>(),
} satisfies Omit<AppRouter, 'bfcacheId'>;

/** What `useRouter()` returns in tests: the spies plus the router's non-function fields. */
export const routerInstance: AppRouter = { ...router, bfcacheId: 'test' };

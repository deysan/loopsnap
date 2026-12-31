import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

import { fakeMatchMedia, setReducedMotion } from './media';
import { router, routerInstance } from './router';
import { FakeIntersectionObserver } from './scroll';

// Not `vi.stubGlobal`: many tests end with `vi.unstubAllGlobals`.
globalThis.IntersectionObserver = FakeIntersectionObserver;
globalThis.matchMedia = fakeMatchMedia;

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => routerInstance,
}));

vi.mock('next/link', () => import('./link'));

// Vitest does not expose globals, so Testing Library cannot register its own cleanup.
afterEach(() => {
  cleanup();
  setReducedMotion(false);
  for (const spy of Object.values(router)) spy.mockReset();
});

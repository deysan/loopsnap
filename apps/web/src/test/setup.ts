import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

import { router } from './router';

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => router,
}));

// Vitest does not expose globals, so Testing Library cannot register its own cleanup.
afterEach(() => {
  cleanup();
  for (const spy of Object.values(router)) spy.mockReset();
});

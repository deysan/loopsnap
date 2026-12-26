import { test as base } from '@playwright/test';

/**
 * The `test` of every acceptance spec. After each test, also a failed one, it closes the browser
 * contexts that the test opened for other users. Playwright closes only the context of its own
 * `page`; the others would stay open until the worker ends: with one worker, the whole run unless a
 * test fails.
 */
export const test = base.extend<{ closeExtraContexts: void }>({
  closeExtraContexts: [
    async ({ browser }, use) => {
      await use();
      await Promise.all(browser.contexts().map((context) => context.close()));
    },
    { auto: true },
  ],
});

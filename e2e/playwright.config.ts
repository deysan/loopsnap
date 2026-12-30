import { defineConfig, devices } from '@playwright/test';

import { loadAcceptanceGrep } from '../scripts/acceptance-grep.mjs';
import { assertPortsAreFree, loadStack } from '../scripts/e2e-stack.mjs';
import { API_URL, WEB_URL } from './support/urls.ts';

const inCI = Boolean(process.env.CI);
const stack = loadStack();

if (inCI && stack.isExtraWorktree) {
  // `next build` has the backend's address built in, so that app would talk to port 4000, which
  // belongs to the main checkout.
  throw new Error(
    'CI mode tests a production build and works only in the main checkout. Unset CI.',
  );
}
// Other processes of the same run load this file again, while its servers are up.
if (!inCI && !process.env.E2E_PORTS_CHECKED) {
  await assertPortsAreFree(stack);
  process.env.E2E_PORTS_CHECKED = '1';
}

// The main checkout has its database running already.
const startDatabase = stack.isExtraWorktree ? 'node ../scripts/e2e-stack.mjs up && ' : '';

/**
 * End-to-end tests against the real stack: the web app, the backend and a migrated PostgreSQL
 * (the compose database locally, the same container in CI), and the worker that makes the loops of
 * Motion. Playwright starts all three and never reuses a running one (scripts/e2e-stack.mjs).
 *
 * The backend and the worker run from the build: CI has it from the Turbo step, locally it is made
 * here. The web app is a build in CI and a dev server locally. The backend reads the root env file
 * locally and real variables in CI; `stack.env` wins over both. An extra git worktree has its own
 * ports and database.
 */
export default defineConfig({
  globalSetup: './support/global-setup.ts',
  forbidOnly: inCI,
  // One retry in CI. A test that passes only then still fails the run: the retry is there to tell a
  // flaky test from a broken one and to keep the trace of the failed attempt.
  retries: inCI ? 1 : 0,
  failOnFlakyTests: inCI,
  // All tests share one feed: with several workers, posts of other tests push a post down while its
  // own test looks at it.
  workers: 1,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: WEB_URL,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'e2e',
      testDir: './tests',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      // The approved scenarios of e2e/acceptance, only those tagged with a shipped ticket.
      name: 'acceptance',
      testDir: './acceptance',
      testMatch: '**/*.spec.ts',
      grep: loadAcceptanceGrep(),
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: [
    {
      name: 'backend',
      // Locally it is built here, not before Playwright: a build would restart a running `pnpm dev`,
      // and only now is it sure that there is none.
      command: inCI
        ? 'pnpm --filter backend start'
        : `${startDatabase}pnpm -w exec turbo run build --filter=backend && pnpm --filter backend start`,
      // 200 only when the database answers too.
      url: `${API_URL}/api/health`,
      env: stack.env,
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      // Playwright starts one server after the other, so the build and the database are ready here.
      name: 'worker',
      command: 'pnpm --filter backend start:worker',
      // It listens on no port.
      wait: { stdout: /Worker ready/ },
      env: stack.env,
      timeout: 60_000,
    },
    {
      name: 'web',
      command: inCI
        ? 'pnpm --filter web start'
        : `pnpm --filter web exec next dev --port ${stack.webPort}`,
      url: `${WEB_URL}/login`,
      env: stack.env,
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});

import { defineConfig, devices } from '@playwright/test';

import { loadAcceptanceGrep } from '../scripts/acceptance-grep.mjs';
import { API_URL, WEB_URL } from './support/urls.ts';

const inCI = Boolean(process.env.CI);

/**
 * End-to-end tests against the real stack: the web app, the backend and a migrated PostgreSQL
 * (the compose database locally, the same container in CI). Playwright starts both servers.
 *
 * CI runs the build from the Turbo step (`start`). Locally it runs the dev servers, and reuses
 * servers that already answer, so a running `pnpm dev` is picked up. The backend reads the root
 * env file locally and real variables in CI.
 */
export default defineConfig({
  forbidOnly: inCI,
  // One retry in CI, reported as "flaky" so it is visible, never silent.
  retries: inCI ? 1 : 0,
  workers: inCI ? 1 : undefined,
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
      // Locally the shared package is built here, not before Playwright: a build restarts a backend
      // that is already running, and Playwright could then take it for missing.
      command: inCI
        ? 'pnpm --filter backend start'
        : 'pnpm -w exec turbo run build --filter=@repo/trpc && pnpm --filter backend dev',
      // 200 only when the database answers too.
      url: `${API_URL}/api/health`,
      reuseExistingServer: !inCI,
      timeout: 120_000,
    },
    {
      name: 'web',
      command: inCI ? 'pnpm --filter web start' : 'pnpm --filter web dev',
      url: `${WEB_URL}/login`,
      reuseExistingServer: !inCI,
      timeout: 120_000,
    },
  ],
});

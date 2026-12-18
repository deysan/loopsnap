import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    // A known, valid config for every test. Real variables win over the root env file,
    // so tests never depend on the developer's local values. The integration project points
    // DATABASE_URL at its own container instead (test/setup/database-url.ts).
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://loopsnap:loopsnap@localhost:5432/loopsnap',
      BETTER_AUTH_SECRET: 'test-only-secret-never-use-it-anywhere',
      UI_URL: 'http://localhost:3000',
      BETTER_AUTH_URL: 'http://localhost:4000',
    },
    projects: [
      {
        extends: true,
        test: { name: 'unit', include: ['src/**/*.test.ts'] },
      },
      {
        // Against a real PostgreSQL in a throwaway container: needs Docker running.
        extends: true,
        test: {
          name: 'integration',
          include: ['test/**/*.test.ts'],
          globalSetup: ['test/setup/postgres.ts'],
          setupFiles: ['test/setup/database-url.ts'],
          hookTimeout: 60_000,
        },
      },
    ],
  },
});

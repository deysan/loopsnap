import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    // A known, valid config for every test. Real variables win over the root env file,
    // so tests never depend on the developer's local values.
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://loopsnap:loopsnap@localhost:5432/loopsnap',
    },
  },
});

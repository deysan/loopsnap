import { base } from '@repo/eslint-config/base';

export default [
  ...base({ tsconfigRootDir: import.meta.dirname }),
  { ignores: ['playwright-report/**', 'test-results/**'] },
  {
    // Playwright's own `test` never closes the browser contexts that a scenario opens for other
    // users, and nothing fails when they pile up: two runs at once just run out of memory.
    files: ['acceptance/**'],
    ignores: ['acceptance/helpers/test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@playwright/test',
              // The default export is the same `test`.
              importNames: ['test', 'default'],
              message: 'Import `test` from acceptance/helpers/test.ts: it closes extra contexts.',
            },
          ],
        },
      ],
    },
  },
];

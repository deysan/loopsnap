import { base } from '@repo/eslint-config/base';

export default [
  ...base({ tsconfigRootDir: import.meta.dirname }),
  { ignores: ['playwright-report/**', 'test-results/**'] },
];

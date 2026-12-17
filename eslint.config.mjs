// Lints the root-level config files only (commitlint, this file). Every workspace package
// (apps/*, packages/*, scripts) lints itself with its own eslint.config.js.
import { base } from '@repo/eslint-config/base';

export default [
  { ignores: ['apps/**', 'packages/**', 'scripts/**', 'docs/**'] },
  ...base({ tsconfigRootDir: import.meta.dirname }),
];

import { base } from '@repo/eslint-config/base';

export default [
  // What `db:seed` compiles. Not into `dist`, which a running `pnpm dev` uses.
  { ignores: ['build/**'] },
  ...base({ tsconfigRootDir: import.meta.dirname }),
];

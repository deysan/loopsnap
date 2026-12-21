import { base } from '@repo/eslint-config/base';
import { defineConfig } from 'eslint/config';

export default defineConfig(
  // Written by `pnpm --filter backend trpc:generate` (nestjs-trpc). Its resolvers are
  // placeholders typed `any` by design; the file is never edited by hand.
  { ignores: ['src/server/server.ts'] },
  base({ tsconfigRootDir: import.meta.dirname }),
);

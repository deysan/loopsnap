// Shared flat config for every TypeScript package in the repo.
// Lint findings are errors: packages run ESLint with `--max-warnings 0`, and
// nothing here downgrades errors to warnings.
import js from '@eslint/js';
import prettier from 'eslint-config-prettier/flat';
import turbo from 'eslint-plugin-turbo';
import { defineConfig } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export const ignores = ['**/dist/**', '**/.next/**', '**/.turbo/**', '**/coverage/**'];

/**
 * @param {{ tsconfigRootDir: string }} options the package folder (`import.meta.dirname`),
 *   so typed rules find that package's tsconfig.json.
 */
export function base({ tsconfigRootDir }) {
  return defineConfig(
    { ignores },
    js.configs.recommended,
    tseslint.configs.recommendedTypeChecked,
    {
      languageOptions: {
        parserOptions: { projectService: true, tsconfigRootDir },
      },
    },
    {
      // Plain JS files (configs, scripts) run in Node and may sit outside the tsconfig.
      files: ['**/*.{js,mjs,cjs}'],
      extends: [tseslint.configs.disableTypeChecked],
      languageOptions: { globals: globals.node },
    },
    {
      plugins: { turbo },
      rules: {
        // An env var read at build time but missing from turbo.json gives stale cache hits.
        'turbo/no-undeclared-env-vars': 'error',
      },
    },
    // Last: turns off rules that would fight Prettier's formatting.
    prettier,
  );
}

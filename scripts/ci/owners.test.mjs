import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { findWarnings } from './guards.mjs';
import { ownedPaths, parseOwners } from './owners.mjs';

const CODEOWNERS = readFileSync(join(import.meta.dirname, '../../.github/CODEOWNERS'), 'utf8');

// A PR that changes a file either waits for its owner, or shows a warning, or neither.
describe('who notices a changed file', () => {
  it('has the human as the only owner of every pattern', () => {
    const rules = parseOwners(CODEOWNERS);
    expect(rules.length).toBeGreaterThan(0);
    for (const { pattern, owners } of rules) expect(owners, pattern).toEqual(['@deysan']);
  });

  it('picks the owned paths out of a list', () => {
    const paths = ['README.md', 'CLAUDE.md', 'docs/ü "x".md', 'apps/.claude/a b.md'];
    expect(ownedPaths(paths, CODEOWNERS)).toEqual(['CLAUDE.md', 'apps/.claude/a b.md']);
    expect(ownedPaths([], CODEOWNERS)).toEqual([]);
  });

  /** @param {string} path */
  const hasOwner = (path) => ownedPaths([path], CODEOWNERS).length > 0;
  /** @param {string} path */
  const warns = (path) => {
    const manifests = new Map(
      path.endsWith('package.json')
        ? [[path, { base: '{}', head: '{"scripts":{"postinstall":"node x.mjs"}}' }]]
        : [],
    );
    return findWarnings({ changes: [{ status: 'M', path }], manifests }).length > 0;
  };

  it.each([
    'CLAUDE.md',
    '.claude/settings.json',
    '.github/CODEOWNERS',
    'scripts/ci/guards.mjs',
    'e2e/acceptance/epic-1.md',
    'scripts/acceptance-grep.mjs',
    'scripts/e2e-stack.mjs',
    'scripts/prepare.mjs',
    'scripts/factory/run.mjs',
    'scripts/factory/dashboard.mjs',
    'scripts/images/check.mjs',
    'lefthook.yml',
    'lefthook-local.yml',
    '.config/lefthook.toml',
    'commitlint.config.mjs',
    '.commitlintrc.json',
    'eslint.config.mjs',
    'apps/web/eslint.config.js',
    'packages/eslint-config/base.js',
    'packages/eslint-config/next.js',
    'e2e/playwright.config.ts',
    'apps/backend/vitest.config.ts',
    'apps/web/vitest.config.ts',
    'scripts/vite.config.js',
  ])('%s waits for its owner', (path) => {
    expect({ owner: hasOwner(path), warning: warns(path) }).toEqual({
      owner: true,
      warning: false,
    });
  });

  it.each([
    'package.json',
    'apps/web/package.json',
    'packages/eslint-config/package.json',
    'turbo.json',
    'apps/web/turbo.json',
    'pnpm-workspace.yaml',
    '.npmrc',
    '.pnpmfile.cjs',
  ])('%s only gives a warning', (path) => {
    expect({ owner: hasOwner(path), warning: warns(path) }).toEqual({
      owner: false,
      warning: true,
    });
  });

  it.each([
    'README.md',
    'docs/progress.md',
    'apps/web/src/app/layout.tsx',
    'apps/backend/src/main.ts',
    'scripts/e2e-stack.test.mjs',
    'e2e/tests/create-post.spec.ts',
  ])('%s has neither', (path) => {
    expect({ owner: hasOwner(path), warning: warns(path) }).toEqual({
      owner: false,
      warning: false,
    });
  });
});

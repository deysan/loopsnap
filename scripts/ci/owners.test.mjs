import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { findWarnings } from './guards.mjs';

const CODEOWNERS = join(import.meta.dirname, '../../.github/CODEOWNERS');

// A PR that changes a file either waits for its owner, or shows a warning, or neither. CODEOWNERS
// patterns follow the rules of .gitignore (GitHub excludes only `!`, `[ ]` and `\#`), so git itself
// decides here which pattern matches, in an empty repository without ignore files of its own.
describe('who notices a changed file', () => {
  let repo = '';
  const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };

  beforeAll(() => {
    repo = mkdtempSync(join(tmpdir(), 'owners-'));
    execFileSync('git', ['init', '-q', repo], { env });
    const patterns = readFileSync(CODEOWNERS, 'utf8')
      .split('\n')
      .filter((line) => line.trim() !== '' && !line.startsWith('#'))
      .map((line) => {
        const [pattern, ...owners] = line.split(/\s+/);
        expect(owners, line).toEqual(['@deysan']);
        return pattern;
      });
    writeFileSync(join(repo, 'patterns'), patterns.join('\n'));
  });

  afterAll(() => rmSync(repo, { recursive: true, force: true }));

  const hasOwner = (path) => {
    const args = ['-c', 'core.excludesFile=patterns', 'check-ignore', '-q', '--no-index', path];
    const { status } = spawnSync('git', args, { cwd: repo, env });
    if (status !== 0 && status !== 1) throw new Error(`git check-ignore ended with ${status}`);
    return status === 0;
  };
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

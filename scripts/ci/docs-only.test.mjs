import { describe, expect, it } from 'vitest';

import { isDocsOnly } from './docs-only.mjs';

/** @param {string[]} paths */
const modify = (...paths) => paths.map((path) => ({ status: 'M', path }));

describe('isDocsOnly', () => {
  it.each([
    'README.md',
    'CLAUDE.md',
    'docs/roadmap.md',
    'docs/tickets/T-6.5.md',
    'docs/tickets/assets/T-6.5-dialog-desktop.png',
    '.claude/skills/run-ticket/SKILL.md',
    '.github/pull_request_template.md',
  ])('counts %s as documentation', (path) => {
    expect(isDocsOnly(modify(path))).toBe(true);
  });

  it.each([
    'apps/web/src/app/page.tsx',
    'package.json',
    'pnpm-lock.yaml',
    '.github/workflows/ci.yml',
    '.claude/settings.json',
    'scripts/ci/docs-only.mjs',
    'e2e/acceptance/epic-7.md',
    'apps/web/README.md',
    'docs/example.ts',
  ])('counts %s as code', (path) => {
    expect(isDocsOnly(modify(path))).toBe(false);
  });

  it('counts the progress board as code: it decides which acceptance scenarios run', () => {
    expect(isDocsOnly(modify('docs/progress.md'))).toBe(false);
  });

  it('is false when one file among the documentation is code', () => {
    expect(isDocsOnly(modify('docs/roadmap.md', 'apps/web/next.config.ts'))).toBe(false);
  });

  it('looks at both paths of a rename', () => {
    const rename = { status: 'R', path: 'docs/notes.md', oldPath: 'apps/web/notes.ts' };
    expect(isDocsOnly([rename])).toBe(false);
  });

  it('is false for an empty diff', () => {
    expect(isDocsOnly([])).toBe(false);
  });
});

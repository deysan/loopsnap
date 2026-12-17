import { describe, expect, it } from 'vitest';

import { findViolations, parseNameStatus } from './guards.mjs';

/** @param {Partial<Parameters<typeof findViolations>[0]>} input */
function rules(input) {
  return findViolations({ changes: [], headRef: 'feat/x', workspaceYaml: '', ...input }).map(
    (v) => v.rule,
  );
}

const add = (path) => ({ status: 'A', path });
const modify = (path) => ({ status: 'M', path });

describe('parseNameStatus', () => {
  it('returns nothing for empty output', () => {
    expect(parseNameStatus('')).toEqual([]);
    expect(parseNameStatus('\n')).toEqual([]);
  });

  it('parses plain changes and renames with scores', () => {
    const output =
      'M\tapps/web/src/app/page.tsx\nR100\told name.md\tdocs/new name.md\nD\tREADME.md\n';
    expect(parseNameStatus(output)).toEqual([
      { status: 'M', path: 'apps/web/src/app/page.tsx' },
      { status: 'R', path: 'docs/new name.md', oldPath: 'old name.md' },
      { status: 'D', path: 'README.md' },
    ]);
  });
});

describe('findViolations', () => {
  it('passes an empty diff and app-only changes', () => {
    expect(rules({})).toEqual([]);
    expect(rules({ changes: [modify('apps/web/src/app/page.tsx'), add('docs/x.md')] })).toEqual([]);
  });

  describe('acceptance scenarios', () => {
    const scenario = modify('e2e/acceptance/epic-1.md');

    it('allows acceptance-only changes from a test/* branch', () => {
      expect(
        rules({
          changes: [scenario, add('e2e/acceptance/epic-1.spec.ts')],
          headRef: 'test/epic-1-acceptance',
        }),
      ).toEqual([]);
    });

    it('rejects acceptance changes from another branch', () => {
      expect(rules({ changes: [scenario], headRef: 'feat/T-1.1-auth' })).toEqual([
        'acceptance-branch',
      ]);
    });

    it('rejects acceptance changes mixed with other files, even on a test/* branch', () => {
      expect(
        rules({ changes: [scenario, modify('apps/web/src/app/page.tsx')], headRef: 'test/x' }),
      ).toEqual(['acceptance-mixed']);
    });

    it('reports both rules when both are broken', () => {
      expect(rules({ changes: [scenario, modify('apps/web/src/app/page.tsx')] })).toEqual([
        'acceptance-mixed',
        'acceptance-branch',
      ]);
    });

    it('treats a rename out of the acceptance folder as touching both sides', () => {
      const rename = { status: 'R', path: 'docs/old.md', oldPath: 'e2e/acceptance/old.md' };
      expect(rules({ changes: [rename], headRef: 'test/x' })).toEqual(['acceptance-mixed']);
    });
  });

  describe('migrations', () => {
    const migration = 'apps/backend/drizzle/0001_init.sql';

    it('allows adding a migration', () => {
      expect(rules({ changes: [add(migration)] })).toEqual([]);
    });

    it.each(['M', 'D', 'T'])('rejects status %s on an existing migration', (status) => {
      expect(rules({ changes: [{ status, path: migration }] })).toEqual(['migration-changed']);
    });

    it('rejects renaming a migration away', () => {
      expect(
        rules({ changes: [{ status: 'R', path: 'tmp/0001.sql', oldPath: migration }] }),
      ).toEqual(['migration-changed']);
    });

    it('allows renaming a file into the migrations folder', () => {
      expect(
        rules({ changes: [{ status: 'R', path: migration, oldPath: 'tmp/0001.sql' }] }),
      ).toEqual([]);
    });
  });

  describe('env files', () => {
    it.each(['.env', 'apps/web/.env.local', 'apps/backend/.env.production'])(
      'rejects adding %s',
      (path) => {
        expect(rules({ changes: [add(path)] })).toEqual(['env-file']);
      },
    );

    it('rejects renaming a file to an env file', () => {
      expect(
        rules({ changes: [{ status: 'R', path: '.env.production', oldPath: 'notes.txt' }] }),
      ).toEqual(['env-file']);
    });

    it.each(['.env.example', 'apps/web/.env.example', '.envrc', 'apps/web/src/env.ts'])(
      'allows %s',
      (path) => {
        expect(rules({ changes: [add(path)] })).toEqual([]);
      },
    );

    it('allows deleting an env file that was committed by mistake', () => {
      expect(rules({ changes: [{ status: 'D', path: '.env' }] })).toEqual([]);
    });
  });

  describe('pnpm release-age policy', () => {
    it('rejects minimumReleaseAgeExclude in pnpm-workspace.yaml', () => {
      const workspaceYaml = 'packages:\n  - apps/*\nminimumReleaseAgeExclude:\n  - next\n';
      expect(rules({ workspaceYaml })).toEqual(['release-age-exclude']);
    });

    it('ignores the word in a comment', () => {
      const workspaceYaml =
        '# Never add minimumReleaseAgeExclude: see docs/stack.md\npackages:\n  - apps/*\n';
      expect(rules({ workspaceYaml })).toEqual([]);
    });
  });
});

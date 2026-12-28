import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  changedCommands,
  diffChanges,
  findCaseClashes,
  findViolations,
  findWarnings,
  formatAnnotation,
  listTracked,
  MIGRATION_JOURNAL,
  parseNameStatus,
  readJournalVersions,
  readManifests,
} from './guards.mjs';

/** @param {Partial<Parameters<typeof findViolations>[0]>} input */
function rules(input) {
  return findViolations({
    changes: [],
    headRef: 'feat/x',
    workspaceYaml: '',
    tracked: [],
    ...input,
  }).map((v) => v.rule);
}

/** @param {string} path */
const add = (path) => ({ status: 'A', path });
/** @param {string} path */
const modify = (path) => ({ status: 'M', path });

describe('parseNameStatus', () => {
  it('returns nothing for empty output', () => {
    expect(parseNameStatus('')).toEqual([]);
  });

  it('parses NUL-separated changes, renames and copies with scores', () => {
    const output =
      'M\0apps/web/src/app/page.tsx\0R100\0old name.md\0docs/new name.md\0C075\0a.md\0b.md\0D\0README.md\0';
    expect(parseNameStatus(output)).toEqual([
      { status: 'M', path: 'apps/web/src/app/page.tsx' },
      { status: 'R', path: 'docs/new name.md', oldPath: 'old name.md' },
      { status: 'C', path: 'b.md', oldPath: 'a.md' },
      { status: 'D', path: 'README.md' },
    ]);
  });

  it('keeps paths with tabs, quotes and non-ASCII characters verbatim', () => {
    expect(parseNameStatus('A\0e2e/acceptance/a"b\t\u00e9.md\0')).toEqual([
      { status: 'A', path: 'e2e/acceptance/a"b\t\u00e9.md' },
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

    describe('the journal', () => {
      /** @param {number} idx @param {string} tag */
      const entry = (idx, tag) => ({ idx, version: '7', when: 1000 + idx, tag, breakpoints: true });
      /** @param {unknown} entries */
      const journalText = (entries, extra = {}) =>
        JSON.stringify({ version: '7', dialect: 'postgresql', entries, ...extra });
      const empty = journalText([]);
      const one = journalText([entry(0, '0000_auth_tables')]);
      const two = journalText([entry(0, '0000_auth_tables'), entry(1, '0001_posts')]);
      /** @param {string} base @param {string} head */
      const journalRules = (base, head) =>
        rules({ changes: [modify(MIGRATION_JOURNAL)], journal: { base, head } });

      it.each([
        ['the first entry', empty, one],
        ['a later entry', one, two],
      ])('allows appending %s', (_name, base, head) => {
        expect(journalRules(base, head)).toEqual([]);
      });

      it.each([
        ['an existing entry changed', one, journalText([entry(0, '0000_renamed')])],
        ['an entry removed', two, one],
        [
          'entries reordered',
          two,
          journalText([entry(1, '0001_posts'), entry(0, '0000_auth_tables')]),
        ],
        [
          'another field changed',
          one,
          journalText([entry(0, '0000_auth_tables')], { dialect: 'mysql' }),
        ],
        ['entries no longer an array', one, journalText({})],
        ['invalid JSON', one, '{'],
      ])('rejects %s', (_name, base, head) => {
        expect(journalRules(base, head)).toEqual(['migration-changed']);
      });

      it('rejects a journal change when its versions are unknown', () => {
        expect(rules({ changes: [modify(MIGRATION_JOURNAL)] })).toEqual(['migration-changed']);
      });

      it.each(['D', 'T'])('rejects status %s on the journal', (status) => {
        expect(
          rules({
            changes: [{ status, path: MIGRATION_JOURNAL }],
            journal: { base: empty, head: one },
          }),
        ).toEqual(['migration-changed']);
      });

      it('still rejects other files under meta/, such as snapshots', () => {
        expect(
          rules({
            changes: [modify('apps/backend/drizzle/meta/0000_snapshot.json')],
            journal: { base: empty, head: one },
          }),
        ).toEqual(['migration-changed']);
      });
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

describe('changedCommands', () => {
  /** @param {Record<string, string>} scripts */
  const manifest = (scripts, rest = {}) => JSON.stringify({ name: 'x', scripts, ...rest });

  it('names added, changed and removed scripts', () => {
    const base = manifest({ a: '1', b: '2', c: '3' });
    const head = manifest({ a: '1', b: 'other', d: '4' });
    expect(changedCommands({ base, head })).toEqual(['scripts.b', 'scripts.c', 'scripts.d']);
  });

  it('ignores a dependency update and the order of the scripts', () => {
    const base = manifest({ a: '1', b: '2' }, { dependencies: { next: '1.0.0' } });
    const head = manifest({ b: '2', a: '1' }, { dependencies: { next: '1.0.1' } });
    expect(changedCommands({ base, head })).toEqual([]);
  });

  it('names another package manager', () => {
    const base = manifest({ a: '1' }, { packageManager: 'pnpm@1.0.0' });
    const head = manifest({ a: '1' }, { packageManager: 'pnpm@1.0.1' });
    expect(changedCommands({ base, head })).toEqual(['packageManager']);
  });

  it('names every script of a new or deleted file', () => {
    expect(changedCommands({ base: null, head: manifest({ a: '1' }) })).toEqual(['scripts.a']);
    expect(changedCommands({ base: manifest({ a: '1' }), head: null })).toEqual(['scripts.a']);
  });

  it('gives null when a version is not valid JSON', () => {
    expect(changedCommands({ base: '{', head: '{}' })).toBeNull();
  });
});

describe('findWarnings', () => {
  it('warns when a config is renamed away', () => {
    const changes = [{ status: 'R', path: 'old.json', oldPath: 'turbo.json' }];
    expect(findWarnings({ changes, manifests: new Map() })).toHaveLength(1);
  });

  it('warns about a package.json that cannot be read', () => {
    const manifests = new Map([['package.json', { base: '{}', head: '{' }]]);
    const [warning] = findWarnings({ changes: [modify('package.json')], manifests });
    expect(warning?.message).toContain('cannot be read');
  });
});

describe('findCaseClashes', () => {
  const base = ['CLAUDE.md', '.claude/settings.json', 'scripts/ci/guards.mjs', 'apps/web/a.ts'];

  it.each([
    ['a file', 'Claude.md', 'CLAUDE.md'],
    ['a folder', '.Claude/new.json', '.claude'],
    ['a parent folder', 'Scripts/other.mjs', 'scripts'],
    ['a file in place of a folder', 'scripts/CI', 'scripts/ci'],
    ['a letter that folds to another', 'ſcripts/ci/guards.mjs', 'scripts'],
    ['a nested agent file without an original', 'apps/web/claude.md', 'CLAUDE.md'],
    ['an ordinary file', 'apps/web/A.ts', 'apps/web/a.ts'],
  ])('finds %s in another letter case', (_name, path, clash) => {
    expect(findCaseClashes([...base, path]).map((c) => c.clash)).toContain(clash);
    expect(rules({ tracked: [...base, path] })).toContain('path-case');
  });

  it('accepts exact spellings, in nested folders too', () => {
    const nested = ['apps/web/CLAUDE.md', 'apps/web/.claude/settings.json', '.mcp.json'];
    expect(findCaseClashes([...base, ...nested])).toEqual([]);
  });

  it('finds none in this repository', () => {
    const files = listTracked();
    expect(files).toContain('CLAUDE.md');
    expect(findCaseClashes(files)).toEqual([]);
  });
});

describe('diffChanges (real git)', () => {
  /** @type {string | undefined} */
  let root;
  /** @type {string | undefined} */
  let repo;
  afterEach(() => {
    if (root) rmSync(root, { recursive: true, force: true });
    root = repo = undefined;
  });

  /** @param {string[]} args */
  const git = (...args) => {
    if (!root) throw new Error('no temp dir');
    execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', ...args], {
      cwd: repo,
      stdio: 'ignore',
      // Ignore the developer's global and system config (commit signing, hooksPath, ...).
      env: {
        ...process.env,
        GIT_CONFIG_GLOBAL: join(root, 'gitconfig'),
        GIT_CONFIG_NOSYSTEM: '1',
      },
    });
  };
  /** @param {string} path */
  const write = (path, content = 'x\n') => {
    if (!repo) throw new Error('no repo');
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), content);
  };

  it('catches every rule on paths that git would quote without -z', () => {
    root = mkdtempSync(join(tmpdir(), 'guards-'));
    writeFileSync(join(root, 'gitconfig'), '');
    repo = join(root, 'repo');
    mkdirSync(repo);
    git('init', '-q', '-b', 'main');
    write('apps/backend/drizzle/0001_\u00e9.sql', 'select 1;\n');
    git('add', '.');
    git('commit', '-q', '-m', 'base');
    git('switch', '-q', '-c', 'feat/x');
    write('apps/backend/drizzle/0001_\u00e9.sql', 'select 2;\n');
    write('e2e/acceptance/\u00e9pic.md');
    // Windows file names cannot contain a double quote.
    if (process.platform !== 'win32') write('e2e/acceptance/a"b.md');
    write('apps/w\u00e9b/.env');
    git('add', '.');
    git('commit', '-q', '-m', 'change');

    const changes = diffChanges('main', repo);
    expect(changes.map((c) => c.path)).toContain('e2e/acceptance/\u00e9pic.md');
    expect(rules({ changes, tracked: listTracked(repo) })).toEqual([
      'acceptance-mixed',
      'acceptance-branch',
      'migration-changed',
      'env-file',
    ]);
  });

  it('reads both versions of every changed package.json', () => {
    root = mkdtempSync(join(tmpdir(), 'guards-'));
    writeFileSync(join(root, 'gitconfig'), '');
    repo = join(root, 'repo');
    mkdirSync(repo);
    /** @param {string} script */
    const manifest = (script) =>
      `${JSON.stringify({ name: 'some-package', private: true, scripts: { test: script } }, null, 2)}\n`;
    git('init', '-q', '-b', 'main');
    write('package.json', manifest('root'));
    write('old/package.json', manifest('moved'));
    write('gone/package.json', manifest('a script that no other file has'));
    git('add', '.');
    git('commit', '-q', '-m', 'base');
    git('switch', '-q', '-c', 'feat/x');
    write('package.json', manifest('changed'));
    write('new/package.json', '{"scripts":{"postinstall":"node setup.mjs"}}\n');
    git('mv', 'old', 'moved');
    git('rm', '-q', 'gone/package.json');
    write('README.md');
    git('add', '.');
    git('commit', '-q', '-m', 'change');

    const changes = diffChanges('main', repo);
    const manifests = readManifests('main', changes, repo);
    expect(manifests.get('moved/package.json')).toEqual({
      base: manifest('moved'),
      head: manifest('moved'),
    });
    expect(findWarnings({ changes, manifests }).map((w) => w.path)).toEqual([
      'gone/package.json',
      'new/package.json',
      'package.json',
    ]);
  });

  it('reads the journal at the merge base and at HEAD, so an append passes', () => {
    root = mkdtempSync(join(tmpdir(), 'guards-'));
    writeFileSync(join(root, 'gitconfig'), '');
    repo = join(root, 'repo');
    mkdirSync(repo);
    const base = '{"version":"7","dialect":"postgresql","entries":[]}\n';
    const head =
      '{"version":"7","dialect":"postgresql","entries":[{"idx":0,"tag":"0000_auth_tables"}]}\n';
    git('init', '-q', '-b', 'main');
    write(MIGRATION_JOURNAL, base);
    git('add', '.');
    git('commit', '-q', '-m', 'base');
    git('switch', '-q', '-c', 'feat/x');
    write(MIGRATION_JOURNAL, head);
    write('apps/backend/drizzle/0000_auth_tables.sql', 'select 1;\n');
    git('add', '.');
    git('commit', '-q', '-m', 'migration');
    // main moves on after the branch: the merge base, not main's tip, is the comparison point.
    git('switch', '-q', 'main');
    write('README.md');
    git('add', '.');
    git('commit', '-q', '-m', 'later');
    git('switch', '-q', 'feat/x');

    const journal = readJournalVersions('main', repo);
    expect(journal).toEqual({ base, head });
    expect(
      findViolations({
        changes: diffChanges('main', repo),
        headRef: 'feat/x',
        workspaceYaml: '',
        journal,
        tracked: listTracked(repo),
      }),
    ).toEqual([]);
  });
});

describe('formatAnnotation', () => {
  it('escapes properties and data as GitHub workflow commands require', () => {
    expect(
      formatAnnotation({ rule: 'env-file', path: 'a,b:c%.env', message: '100% bad\nnext' }),
    ).toBe('::error file=a%2Cb%3Ac%25.env,title=guards/env-file::100%25 bad%0Anext');
  });

  it('writes a warning when asked to', () => {
    expect(formatAnnotation({ rule: 'x', message: 'm' }, 'warning')).toBe(
      '::warning title=guards/x::m',
    );
  });

  it('omits file= when the violation has no path', () => {
    expect(formatAnnotation({ rule: 'x', message: 'm' })).toBe('::error title=guards/x::m');
  });
});

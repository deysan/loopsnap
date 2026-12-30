import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { humanGates, mergePr, parseArgs, WAIT_LIMIT_MS } from './merge-pr.mjs';

const CODEOWNERS = readFileSync(join(import.meta.dirname, '../../.github/CODEOWNERS'), 'utf8');
const ROADMAP = [
  '### T-6.3 Posts router · you build',
  '### T-12.4 Story viewer · light',
  '### T-14.1 S3 storage',
].join('\n');
const TICKET = 'Status: shipped\nLane: light\n\n## Metrics\n- Second review: not needed\n';
const MAIN = 'a'.repeat(40);
const HEAD = 'b'.repeat(40);
const ACTIONS = 15368;

/**
 * @typedef {import('./merge-pr.mjs').Run} Run
 * @typedef {import('./merge-pr.mjs').CheckRun} CheckRun
 * @typedef {{ user: { login: string }, state: string }} Review
 * @typedef {Record<string, string | null>} Files text by path; null: the file is not there
 * @typedef {object} World
 * @property {{ state: string, isDraft: boolean, baseRefName: string, headRefName: string, headRefOid: string, title: string, reviewRequests: { login: string }[] }} pr
 * @property {Review[]} reviews
 * @property {string} main
 * @property {Run[]} runs
 * @property {string[]} required
 * @property {CheckRun[]} checks
 * @property {string} diff
 * @property {Files} files
 * @property {Files} headFiles what the PR itself changes in `files`
 * @property {(world: World, clock: number) => void} onSleep
 * @property {boolean} commentFails
 * @property {boolean} mergeFails
 * @property {boolean} mergedAnyway
 * @property {boolean} lookFails
 */

/** @param {string | null} conclusion @param {Partial<Run>} [extra] @returns {Run} */
const run = (conclusion, extra = {}) => ({
  head_sha: MAIN,
  head_branch: 'main',
  event: 'push',
  status: conclusion ? 'completed' : 'in_progress',
  conclusion,
  html_url: 'https://github.test/run',
  ...extra,
});
/** @param {string} name @param {string | null} conclusion @param {Partial<CheckRun>} [extra] @returns {CheckRun} */
const check = (name, conclusion, extra = {}) => ({
  name,
  status: conclusion ? 'completed' : 'in_progress',
  conclusion,
  started_at: '2026-12-27T10:00:00Z',
  app: { id: ACTIONS },
  ...extra,
});
const greenChecks = () => ['checks', 'guards', 'pr-title'].map((name) => check(name, 'success'));

/**
 * A fake GitHub and git. Every field of `world` can be changed by a test, also while the script waits
 * (`onSleep`).
 * @param {Partial<World>} [changes]
 */
function fakeWorld(changes = {}) {
  /** @type {World} */
  const world = {
    pr: {
      state: 'OPEN',
      isDraft: false,
      baseRefName: 'main',
      headRefName: 'feat/T-12.4-story-viewer',
      headRefOid: HEAD,
      title: 'feat(stories): go on to the next user (T-12.4)',
      reviewRequests: [],
    },
    reviews: [],
    main: MAIN,
    runs: [run('success')],
    required: ['checks', 'guards', 'pr-title'],
    checks: greenChecks(),
    diff: 'M\0apps/web/src/app/page.tsx\0',
    files: {
      'CLAUDE.md': 'Autonomy: **HIGH** (since …)',
      '.github/CODEOWNERS': CODEOWNERS,
      'docs/roadmap.md': ROADMAP,
      'docs/tickets/T-12.4.md': TICKET,
    },
    headFiles: {},
    onSleep: () => {},
    commentFails: false,
    mergeFails: false,
    mergedAnyway: false,
    lookFails: false,
    ...changes,
  };
  /** @type {string[]} */
  const log = [];
  /** @type {string[][]} */
  const writes = [];
  let clock = 0;
  let merged = false;

  /** @param {string[]} args */
  const gh = (args) => {
    const [group, name = ''] = args;
    if (group === 'pr' && name === 'view') {
      if (writes.length > 0 && world.lookFails) throw new Error('no network');
      const state = merged ? 'MERGED' : world.pr.state;
      return JSON.stringify({ ...world.pr, state, mergeCommit: { oid: 'c'.repeat(40) } });
    }
    if (group === 'pr' && name === 'comment') {
      if (world.commentFails) throw new Error('no comment');
      writes.push(args);
      return '';
    }
    if (group === 'pr' && name === 'merge') {
      writes.push(args);
      merged = !world.mergeFails || world.mergedAnyway;
      if (world.mergeFails) throw new Error('gh said no');
      return '';
    }
    expect(group).toBe('api');
    if (name.endsWith('/git/ref/heads/main'))
      return JSON.stringify({ object: { sha: world.main } });
    if (name.includes('/pulls/7/reviews')) return JSON.stringify(world.reviews);
    if (name.endsWith('/rules/branches/main')) {
      const required = world.required.map((context) => ({ context, integration_id: ACTIONS }));
      return JSON.stringify([
        { type: 'deletion' },
        { type: 'required_status_checks', parameters: { required_status_checks: required } },
      ]);
    }
    if (name.includes(`/commits/${world.pr.headRefOid}/check-runs`)) {
      return JSON.stringify({ total_count: world.checks.length, check_runs: world.checks });
    }
    if (name.includes('/actions/workflows/ci.yml/runs')) {
      expect(name).toContain(`head_sha=${world.main}`);
      return JSON.stringify({ workflow_runs: world.runs });
    }
    throw new Error(`unexpected: gh ${args.join(' ')}`);
  };
  /** @param {string[]} args */
  const git = (args) => {
    if (args[0] === 'fetch') return '';
    if (args[0] === 'diff') {
      expect(args.at(-1)).toBe(`${world.main}...${world.pr.headRefOid}`);
      return world.diff;
    }
    /**
     * The files of a commit: `main`, or the PR's head with its own changes.
     * @param {string} commit
     * @returns {Files}
     */
    const filesAt = (commit) => {
      expect([world.main, world.pr.headRefOid]).toContain(commit);
      return commit === world.main ? world.files : { ...world.files, ...world.headFiles };
    };
    if (args[0] === 'ls-tree') {
      const path = args.at(-1) ?? '';
      return path in filesAt(args.at(-3) ?? '') ? path : '';
    }
    if (args[0] === 'show') {
      const [commit = '', path = ''] = (args[1] ?? '').split(':');
      const text = filesAt(commit)[path];
      if (typeof text !== 'string') throw new Error(`git show: no ${path} in ${commit}`);
      return text;
    }
    throw new Error(`unexpected: git ${args.join(' ')}`);
  };
  const tools = {
    gh,
    git,
    now: () => clock,
    log: (/** @type {string} */ line) => void log.push(line),
    sleep: async (/** @type {number} */ ms) => {
      clock += ms;
      world.onSleep(world, clock);
    },
  };
  return {
    world,
    writes,
    log,
    merge: (/** @type {string[]} */ ...options) => mergePr(['7', ...options], tools),
    waited: () => clock,
  };
}

/** @param {string} sha */
const mergeCall = (sha) => [
  ...['pr', 'merge', '7', '--repo', 'deysan/loopsnap', '--squash', '--delete-branch'],
  ...['--match-head-commit', sha],
];

/**
 * The PR must be refused with this message, and nothing may be written to GitHub.
 * @param {ReturnType<typeof fakeWorld>} fake
 * @param {string | RegExp} message
 * @param {string[]} options
 */
async function expectRefusal(fake, message, ...options) {
  await expect(fake.merge(...options)).rejects.toThrow(message);
  expect(fake.writes).toEqual([]);
}

describe('CI on main', () => {
  it('merges the checked commit when the run of the head of main is green', async () => {
    const fake = fakeWorld();
    await fake.merge();
    expect(fake.writes).toEqual([mergeCall(HEAD)]);
    expect(fake.waited()).toBe(0);
  });

  it.each([
    ['failed', [run('failure')], /not green.*"failure"/],
    ['timed out', [run('timed_out')], /"timed_out"/],
    ['cancelled', [run('cancelled')], /"cancelled"/],
    ['skipped', [run('skipped')], /"skipped"/],
    ['missing', [], /no CI run/],
    ['of an older commit', [run('success', { head_sha: 'd'.repeat(40) })], /no CI run/],
    ['of a PR', [run('success', { event: 'pull_request' })], /no CI run/],
    ['of another branch', [run('success', { head_branch: 'x' })], /no CI run/],
    ['green next to a failed one', [run('success'), run('failure')], /"failure"/],
  ])('refuses when the run is %s', async (_, runs, message) => {
    await expectRefusal(fakeWorld({ runs }), message);
  });

  it('waits for a running one and merges when it is green', async () => {
    /** @type {World['onSleep']} */
    const onSleep = (world, clock) => {
      if (clock >= 120_000) world.runs = [run('success')];
    };
    const fake = fakeWorld({ runs: [run(null)], onSleep });
    await fake.merge();
    expect(fake.waited()).toBe(120_000);
    expect(fake.writes).toHaveLength(1);
  });

  it('waits for a running one and refuses when it fails', async () => {
    /** @type {World['onSleep']} */
    const onSleep = (world) => {
      world.runs = [run('failure')];
    };
    await expectRefusal(fakeWorld({ runs: [run(null)], onSleep }), /"failure"/);
  });

  it.each(['in_progress', 'queued', 'waiting'])(
    'stops waiting for a run that is %s',
    async (status) => {
      const fake = fakeWorld({ runs: [run(null, { status })] });
      await expectRefusal(fake, /not green after 30 minutes/);
      expect(fake.waited()).toBe(WAIT_LIMIT_MS);
    },
  );

  it('looks at the new head when main moves during the wait', async () => {
    const next = 'e'.repeat(40);
    /** @type {World['onSleep']} */
    const onSleep = (world) => {
      world.main = next;
      world.runs = [run('success'), run('failure', { head_sha: next })];
    };
    await expectRefusal(
      fakeWorld({ runs: [run(null)], onSleep }),
      new RegExp(`${next}.*not green`),
    );
  });
});

describe('the PR itself', () => {
  it.each([
    ['a draft', { isDraft: true }, /draft/],
    ['closed', { state: 'CLOSED' }, /CLOSED/],
    ['already merged', { state: 'MERGED' }, /MERGED/],
    ['for another base', { baseRefName: 'feat/x' }, /into feat\/x/],
    ['waiting for a review', { reviewRequests: [{ login: 'deysan' }] }, /requested review/],
  ])('refuses a PR that is %s', async (_, pr, message) => {
    const fake = fakeWorld();
    Object.assign(fake.world.pr, pr);
    await expectRefusal(fake, message);
  });

  /** @param {string} state */
  const review = (state, login = 'deysan') => ({ user: { login }, state });
  it.each([
    ['one', [review('CHANGES_REQUESTED')]],
    ['one with a later comment', [review('CHANGES_REQUESTED'), review('COMMENTED')]],
    ['one after an approval', [review('APPROVED'), review('CHANGES_REQUESTED')]],
    ['one, approved by somebody else', [review('CHANGES_REQUESTED'), review('APPROVED', 'x')]],
  ])('refuses while a review asks for changes: %s', async (_, reviews) => {
    await expectRefusal(fakeWorld({ reviews }), /changes are requested by deysan/);
  });

  it.each(['APPROVED', 'DISMISSED'])('goes on when the request ended as %s', async (state) => {
    const fake = fakeWorld({ reviews: [review('CHANGES_REQUESTED'), review(state)] });
    await fake.merge();
    expect(fake.writes).toHaveLength(1);
  });

  it('says that the result is unknown when GitHub does not answer after the merge', async () => {
    const fake = fakeWorld({ lookFails: true });
    await expect(fake.merge()).rejects.toThrow(/was sent, but its result is UNKNOWN/);
  });

  /** @param {string} name @param {CheckRun[]} runs */
  const replace = (name, ...runs) => [...greenChecks().filter((c) => c.name !== name), ...runs];
  it.each([
    ['red', replace('checks', check('checks', 'failure')), /"checks" ended with "failure"/],
    ['running', replace('guards', check('guards', null)), /"guards" has not finished/],
    ['missing', replace('pr-title'), /"pr-title" is missing/],
    ['cancelled', replace('checks', check('checks', 'cancelled')), /"cancelled"/],
    ['skipped with code', replace('checks', check('checks', 'skipped')), /"skipped"/],
    [
      'from another app',
      replace('checks', check('checks', 'success', { app: { id: 1 } })),
      /"checks" is missing/,
    ],
    [
      'red after an older green one',
      [...greenChecks(), check('checks', 'failure', { started_at: '2026-12-27T11:00:00Z' })],
      /"checks" ended with "failure"/,
    ],
  ])('refuses when a required check is %s', async (_, checks, message) => {
    await expectRefusal(fakeWorld({ checks }), message);
  });

  it('refuses when the ruleset names no checks', async () => {
    await expectRefusal(fakeWorld({ required: [] }), /no required checks/);
  });

  it('takes the newest run of a check: an edited title cancels the older one', async () => {
    const old = check('pr-title', 'cancelled', { started_at: '2026-12-27T09:00:00Z' });
    const fake = fakeWorld({ checks: [...greenChecks(), old] });
    await fake.merge();
    expect(fake.writes).toHaveLength(1);
  });

  it('accepts skipped `checks` only for a documentation-only PR', async () => {
    const checks = replace('checks', check('checks', 'skipped'));
    const fake = fakeWorld({ checks, diff: 'M\0docs/roadmap.md\0' });
    await fake.merge();
    expect(fake.writes).toHaveLength(1);
    // The board is read by code, so ci.yml does not skip `checks` for it.
    await expectRefusal(fakeWorld({ checks, diff: 'M\0docs/progress.md\0' }), /"skipped"/);
  });

  it('checks a commit that was pushed during the wait, and merges that one', async () => {
    const pushed = 'f'.repeat(40);
    /** @type {(checks: CheckRun[]) => World['onSleep']} */
    const push = (checks) => (world) => {
      world.pr.headRefOid = pushed;
      world.checks = checks;
      world.runs = [run('success')];
    };
    const good = fakeWorld({ runs: [run(null)], onSleep: push(greenChecks()) });
    await good.merge();
    expect(good.writes).toEqual([mergeCall(pushed)]);
    const bad = fakeWorld({ runs: [run(null)], onSleep: push([check('checks', null)]) });
    await expectRefusal(bad, /has not finished/);
  });

  it('reports a refused merge, and a merge that gh complained about', async () => {
    await expect(fakeWorld({ mergeFails: true }).merge()).rejects.toThrow(/not merged/);
    const fake = fakeWorld({ mergeFails: true, mergedAnyway: true });
    await fake.merge();
    expect(fake.log.join('\n')).toMatch(/Merged PR #7[^]*gh said no/);
  });

  it('refuses a PR that waits for the human, also with a green main', async () => {
    await expectRefusal(fakeWorld({ diff: 'M\0CLAUDE.md\0' }), /waits for the human/);
  });

  it('judges a PR by the rules on main, and by its own ticket file', async () => {
    const diff = 'M\0scripts/ci/guards.mjs\0M\0.github/CODEOWNERS\0';
    const headFiles = { '.github/CODEOWNERS': 'nothing @deysan' };
    await expectRefusal(fakeWorld({ diff, headFiles }), /an owner: scripts\/ci\/guards\.mjs/);
    const blocked = { 'docs/tickets/T-12.4.md': TICKET.replace('shipped', 'BLOCKED: x') };
    await expectRefusal(fakeWorld({ headFiles: blocked }), /BLOCKED: x/);
  });
});

describe('--fixes-red-main', () => {
  const flag = ['--fixes-red-main', 'the seed test is split'];

  it('merges on a failed main, prints the reason and writes it to the PR first', async () => {
    const fake = fakeWorld({ runs: [run('failure')] });
    await fake.merge(...flag);
    const [comment, merge] = fake.writes;
    expect(comment?.slice(0, 3)).toEqual(['pr', 'comment', '7']);
    expect(comment?.at(-1)).toContain('the seed test is split');
    expect(merge).toEqual(mergeCall(HEAD));
    expect(fake.log.join('\n')).toMatch(/EXCEPTION.*the seed test is split/);
  });

  it('does not merge when the comment cannot be written', async () => {
    const fake = fakeWorld({ runs: [run('failure')], commentFails: true });
    await expectRefusal(fake, /no comment/, ...flag);
  });

  it('does not skip the checks of the PR, its draft state or the human gates', async () => {
    const runs = [run('failure')];
    const checks = [check('checks', 'failure')];
    await expectRefusal(fakeWorld({ runs, checks }), /not green/, ...flag);
    const draft = fakeWorld({ runs });
    draft.world.pr.isDraft = true;
    await expectRefusal(draft, /draft/, ...flag);
    await expectRefusal(fakeWorld({ runs, diff: 'M\0CLAUDE.md\0' }), /human/, ...flag);
  });

  it.each([
    ['cancelled', [run('cancelled')]],
    ['missing', []],
  ])('does not help when the run is %s', async (_, runs) => {
    await expectRefusal(fakeWorld({ runs }), /not green/, ...flag);
  });

  it('still waits for a running main, and writes no comment when it turns green', async () => {
    /** @type {World['onSleep']} */
    const onSleep = (world) => {
      world.runs = [run('success')];
    };
    const fake = fakeWorld({ runs: [run(null)], onSleep });
    await fake.merge(...flag);
    expect(fake.writes).toEqual([mergeCall(HEAD)]);
  });

  it('needs a reason', () => {
    for (const argv of [
      ['7', '--fixes-red-main'],
      ['7', '--fixes-red-main', ' '],
      ['7', '--fixes-red-main', '--force'],
    ]) {
      expect(() => parseArgs(argv)).toThrow(/needs a reason/);
    }
    for (const argv of [[], ['x'], ['7', '--force'], ['7', '--fixes-red-main', 'a', 'b']]) {
      expect(() => parseArgs(argv)).toThrow(/usage/);
    }
  });
});

describe('humanGates', () => {
  const { files } = fakeWorld().world;
  /**
   * The gates of a PR for T-12.4 that changes one page, with some things replaced.
   * @typedef {{ onMain?: Files, onHead?: Files, title?: string, branch?: string, changes?: import('../ci/guards.mjs').Change[] }} Replaced
   * @param {Replaced} [replaced]
   */
  function gates({ onMain = {}, onHead = {}, ...pr } = {}) {
    /** @type {(own: Files) => (path: string) => string | null} */
    const read = (own) => (path) => ({ ...files, ...own })[path] ?? null;
    return humanGates({
      title: 'feat(stories): x (T-12.4)',
      branch: 'feat/T-12.4-x',
      changes: [{ status: 'M', path: 'apps/web/src/app/page.tsx' }],
      readMain: read(onMain),
      readHead: read({ ...onMain, ...onHead }),
      ...pr,
    });
  }
  /** @param {string} path */
  const changed = (path, status = 'M') => ({ changes: [{ status, path }] });

  it('lets an ordinary ticket PR through', () => {
    expect(gates()).toEqual([]);
  });

  it.each([
    'CLAUDE.md',
    '.claude/skills/ship-ticket/SKILL.md',
    'scripts/hooks/guard.mjs',
    'scripts/agent/merge-pr.mjs',
    '.github/workflows/ci.yml',
    'e2e/acceptance/epic-1.md',
    'e2e/playwright.config.ts',
  ])('stops at the owned path %s', (path) => {
    expect(gates(changed(path)).join()).toContain(`an owner: ${path}`);
  });

  it('sees an owned path that is renamed away', () => {
    const rename = { status: 'R', oldPath: 'scripts/ci/guards.mjs', path: 'scripts/old.mjs' };
    expect(gates({ changes: [rename] }).join()).toContain('scripts/ci/guards.mjs');
  });

  it('takes the rules from main, not from the PR', () => {
    const weaker = { '.github/CODEOWNERS': 'nothing @deysan', 'CLAUDE.md': 'Autonomy: **HIGH**' };
    const pr = { ...changed('scripts/ci/guards.mjs'), onHead: weaker };
    expect(gates(pr).join()).toContain('an owner');
    const medium = { onMain: { 'CLAUDE.md': 'Autonomy: **MEDIUM**' }, onHead: weaker };
    expect(gates(medium).join()).toMatch(/does not say/);
    expect(gates({ onMain: { '.github/CODEOWNERS': null } }).join()).toMatch(/no .*CODEOWNERS/);
  });

  it.each([
    ['the roadmap', { title: 'feat(posts): router (T-6.3)', branch: 'feat/posts' }],
    ['the branch name', { title: 'feat(posts): router', branch: 'feat/T-6.3-posts' }],
    [
      'the ticket file',
      { onHead: { 'docs/tickets/T-12.4.md': TICKET.replace('light', 'you build') } },
    ],
  ])('stops a "you build" ticket known from %s', (_, pr) => {
    expect(gates(pr).join()).toMatch(/"you build" ticket/);
  });

  it.each([
    [{ title: 'feat: s3 (T-14.1)' }, /infrastructure ticket/],
    [{ title: 'feat: deploy motion (T-B.10)' }, /infrastructure ticket/],
    [{ branch: 'infra/T-12.4-x' }, /branch is infra/],
    [changed('infra/main.tf'), /infrastructure files/],
    [changed('apps/backend/Dockerfile'), /infrastructure files/],
    [changed('docker-compose.yml'), /infrastructure files/],
  ])('stops infrastructure work %#', (pr, message) => {
    expect(gates(pr).join()).toMatch(message);
  });

  const migration = 'apps/backend/drizzle/0010_x.sql';
  it.each([
    'DROP TABLE "post";',
    'ALTER TABLE "post" DROP COLUMN "caption";',
    'ALTER TABLE "post" ALTER COLUMN "caption" SET DATA TYPE varchar(10);',
    'truncate "post";',
    'DELETE FROM "post" WHERE true;',
    `UPDATE "post" SET "caption" = '';`,
    'ALTER TABLE "post" DROP "caption";',
    'ALTER TABLE "post" DROP IF EXISTS "caption";',
    'ALTER TABLE "post" ADD COLUMN "a" text, DROP COLUMN "caption";',
    'ALTER TABLE "post" RENAME COLUMN "caption" TO "text";',
    `UPDATE "post" AS p SET "caption" = '';`,
    `UPDATE ONLY "post" SET "caption" = '';`,
    `INSERT INTO "post" VALUES (1) ON CONFLICT DO UPDATE SET "caption" = '';`,
    'MERGE INTO "post" USING "x" ON true WHEN MATCHED THEN DELETE;',
    'CREATE INDEX "i" ON "post" ("id");--> statement-breakpoint\nDROP TABLE "post";',
    'CREATE INDEX "i" ON "post" ("id")\n--> statement-breakpoint\nDROP TABLE "post"',
    'ALTER TABLE "post" ADD "a" text\n--> statement-breakpoint\nUPDATE "post" p SET "a" = 1',
    'ALTER TABLE "post" ADD "a" text, -- note\nDROP COLUMN "b";',
    'ALTER TABLE "post" ADD "a" text, /* note */ DROP COLUMN "b";',
    `ALTER TABLE "post" ADD "a" text DEFAULT '\n-- '; DROP TABLE "post";`,
    `ALTER TABLE "post" ADD "a" text DEFAULT ';\n-- ', DROP COLUMN "b";`,
    'DO $$ BEGIN DELETE FROM "post"; END $$;',
  ])('stops the destructive migration `%s`', (sql) => {
    const pr = { ...changed(migration, 'A'), onHead: { [migration]: sql } };
    expect(gates(pr).join()).toMatch(/may lose data/);
  });

  it('lets a safe migration with a comment in front of a statement through', () => {
    const sql = '-- Why this index\n-- exists.\nCREATE INDEX "i" ON "post" ("id");\n';
    expect(gates({ ...changed(migration, 'A'), onHead: { [migration]: sql } })).toEqual([]);
  });

  describe('the migrations of this repo', () => {
    const folder = join(import.meta.dirname, '../../apps/backend/drizzle');
    const names = readdirSync(folder).filter((name) => name.endsWith('.sql'));
    /**
     * Migrations that the gate rightly leaves to the human, each with the reason. A name may be here
     * before its file is on `main`.
     */
    const FOR_THE_HUMAN = new Map([
      ['0011_job_queue.sql', 'creates the tables and functions of pg-boss (ADR 0012)'],
    ]);
    /** @param {string} name */
    const gatesOf = (name) => {
      const onHead = { [migration]: readFileSync(join(folder, name), 'utf8') };
      return gates({ ...changed(migration, 'A'), onHead });
    };

    it('lets every one through that is not listed for the human', () => {
      const others = names.filter((name) => !FOR_THE_HUMAN.has(name));
      expect(others.length).toBeGreaterThanOrEqual(10);
      for (const name of others) expect(gatesOf(name), name).toEqual([]);
    });

    it('stops every listed one that exists, so the list hides no mistake', () => {
      for (const name of names.filter((file) => FOR_THE_HUMAN.has(file))) {
        expect(gatesOf(name), name).toEqual([expect.stringContaining('may lose data')]);
      }
    });
  });

  it.each([
    ['not filled in', 'ran / not needed / skipped (why)'],
    ['requested', 'requested (human)'],
    ['done for one part', 'part 1 ran (`/security-review`), part 2 not run yet'],
    ['empty', ''],
  ])('stops when the second review is %s', (_, answer) => {
    const label =
      '- Second review (`/security-review` or `/code-review`, high-risk tickets only): ';
    const onHead = { 'docs/tickets/T-12.4.md': `Lane: full\n${label}${answer}\n- Started: x\n` };
    expect(gates({ onHead }).join()).toMatch(/second review/);
  });

  it.each(['ran (`/security-review`, 2026-12-23, 0 findings)', 'skipped (no time)'])(
    'accepts the second review `%s`',
    (answer) => {
      const onHead = { 'docs/tickets/T-12.4.md': `- Second review (high-risk only): ${answer}` };
      expect(gates({ onHead })).toEqual([]);
    },
  );

  it.each(['BLOCKED: needs a key', 'waiting-for-human-merge'])(
    'stops at `Status: %s`',
    (status) => {
      const onHead = { 'docs/tickets/T-12.4.md': TICKET.replace('shipped', status) };
      expect(gates({ onHead }).join()).toContain(status);
    },
  );

  it('stops code without a ticket, and lets documentation without one through', () => {
    const noTicket = { title: 'chore: x', branch: 'chore/x' };
    expect(gates(noTicket).join()).toMatch(/names a ticket/);
    expect(gates({ ...noTicket, ...changed('docs/tickets/EPIC-12-report.md') })).toEqual([]);
    expect(gates({ title: 'fix: x (T-99.9)', branch: 'fix/x' }).join()).toMatch(/no ticket file/);
  });
});

// The whole path of a ticket in a temporary git repository: real git, the real guard hook and the
// repo's own CODEOWNERS; a fake `claude`, a fake `gh` and no waiting.
import { execFileSync, spawn } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, it } from 'vitest';

import { settingsProblem } from './preflight.mjs';
import { createRepo, execIn } from './repo.mjs';
import { run } from './run.mjs';
import { field, readLog, rounds, setField } from './ticket.mjs';

const PROJECT = join(import.meta.dirname, '../..');
const FAKE = join(import.meta.dirname, 'testing/fake-claude.mjs');
const TICKET = 'docs/tickets/T-F.3.md';

const ROADMAP = `## Epic 8 — Likes

### T-8.1 Likes
- **Lessons**: 90

## Epic 9 — Comments

### T-9.1 Comments
- **Lessons**: 95

### T-9.2 Old ticket
- **Lessons**: 96

## Epic F — Factory evolution · beyond course

### T-F.1 Ticket driver script
- x

### T-F.3 Factory dashboard
- **Build**: a page
`;

// The driver refuses to start outside Linux, and its cleanup needs /proc.
describe.runIf(process.platform === 'linux').concurrent('run', { timeout: 60_000 }, () => {
  const base = mkdtempSync(join(tmpdir(), 'factory-run-'));
  const identity = ['-c', 'user.name=test', '-c', 'user.email=test@example.com'];
  const gitEnv = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
  const git = (cwd, ...args) =>
    execFileSync('git', [...identity, ...args], {
      cwd,
      env: gitEnv,
      encoding: 'utf8',
      stdio: 'pipe',
    });

  beforeAll(() => {
    const seed = join(base, 'seed');
    mkdirSync(seed);
    const copies = ['.claude/settings.json', '.github/CODEOWNERS', '.gitignore'];
    copies.push('docs/templates/ticket.md', 'scripts/hooks');
    for (const path of copies) cpSync(join(PROJECT, path), join(seed, path), { recursive: true });
    const write = (path, text) => {
      mkdirSync(join(seed, path, '..'), { recursive: true });
      writeFileSync(join(seed, path), text);
    };
    write('CLAUDE.md', 'rules\n');
    write('scripts/factory/run.mjs', '// the driver\n');
    write('docs/roadmap.md', ROADMAP);
    write(
      'docs/progress.md',
      '| Epic F | T-F.3 | Dashboard | todo | |\n| Epic 9 | T-9.1 | C | todo | |\n',
    );
    write('docs/agent-metrics.md', '| Ticket |\n');
    write('docs/tickets/T-9.2.md', '# T-9.2\n\nStatus: shipped\n');
    write('e2e/acceptance/epic-9.md', 'scenarios\n');
    git(seed, 'init', '-q', '-b', 'main');
    git(seed, 'add', '.');
    git(seed, 'commit', '-q', '-m', 'seed');
    git(base, 'clone', '-q', '--bare', 'seed', 'origin.git');
  });
  afterAll(() => rmSync(base, { recursive: true, force: true }));

  /** A fresh repository, and a driver whose `claude` follows `queue`. */
  function setup(queue = [], { ci = [], down = () => false } = {}) {
    const dir = mkdtempSync(join(base, 'case-'));
    const root = join(dir, 'repo');
    git(dir, 'clone', '-q', '--bare', join(base, 'origin.git'), 'origin.git');
    git(dir, 'clone', '-q', 'origin.git', 'repo');
    git(root, 'config', 'user.name', 'test');
    git(root, 'config', 'user.email', 'test@example.com');
    writeFileSync(join(dir, 'queue.json'), JSON.stringify(queue));

    const checks = ['checks', 'guards'];
    const gh = (args) => {
      const path = join(dir, 'pr.json');
      const head = git(root, 'rev-parse', 'HEAD').trim();
      if (args[0] === 'pr') {
        const pr = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
        return pr ? [{ ...pr, headRefOid: head, url: 'https://x/7', title: 'A title' }] : [];
      }
      if (args[1]?.includes('rules')) {
        const parameters = { required_status_checks: checks.map((context) => ({ context })) };
        return [{ type: 'required_status_checks', parameters }];
      }
      const conclusion = ci.shift() ?? 'success';
      const status = conclusion === 'running' ? 'in_progress' : 'completed';
      const runs = checks.map((name) => ({ name, status, conclusion, started_at: '', app: {} }));
      return { total_count: 2, check_runs: runs };
    };
    const real = execIn(root);
    const exec = (file, args, input) => {
      if (down(file, args)) throw new Error('HTTP 502');
      return file === 'gh' ? JSON.stringify(gh(args)) : real(file, args, input);
    };

    // Plain lists: Vitest clears the calls of every `vi.fn` when another concurrent test starts.
    const lines = [];
    const posts = [];
    const sleeps = [];
    const deps = {
      root,
      home: dir,
      env: gitEnv,
      command: [process.execPath, FAKE, dir],
      repo: createRepo(root, exec, [0, 0]),
      sleep: async (ms) => sleeps.push(ms),
      now: Date.now,
      log: (line) => lines.push(line),
      post: async (message) => void posts.push(message),
      graceMs: 200,
    };
    return {
      dir,
      root,
      deps,
      lines,
      posts,
      sleeps,
      go: (...args) => run(args, deps),
      ticket: (path = TICKET) => readFileSync(join(root, path), 'utf8'),
      calls: () =>
        existsSync(join(dir, 'calls.jsonl'))
          ? readFileSync(join(dir, 'calls.jsonl'), 'utf8')
              .trim()
              .split('\n')
              .map((l) => JSON.parse(l))
          : [],
      steps() {
        return this.calls().map(({ step }) => step);
      },
      main: () => git(join(dir, 'origin.git'), 'rev-parse', 'main').trim(),
      head: () => git(root, 'rev-parse', 'HEAD').trim(),
    };
  }

  it('takes a ticket from todo to waiting-for-human-merge, and a second run changes nothing', async ({
    expect,
  }) => {
    const t = setup([], { ci: ['running'] });
    const main = t.main();
    expect(await t.go('T-F.3')).toBe(10);
    expect(t.steps()).toEqual(['plan', 'implement', 'verify', 'review', 'ship']);
    expect(field(t.ticket(), 'Status')).toBe('shipped');
    expect(readLog(t.ticket()).map(({ step, result }) => `${step} ${result}`)).toEqual([
      'plan done',
      'implement done',
      'verify PASS',
      'review APPROVE',
      'ship done',
    ]);
    expect(t.ticket()).toMatch(/^- Second review.*: not needed$/m);
    expect(t.posts).toHaveLength(1);
    expect(t.posts[0]).toMatch(/^:eyes: T-F\.3 waits for your merge: A title\n/);

    const head = t.head();
    expect(await t.go('T-F.3')).toBe(10);
    expect(t.steps()).toHaveLength(5);
    expect(t.head()).toBe(head);
    expect(git(t.root, 'status', '--porcelain')).toBe('');
    expect(t.posts).toHaveLength(1);
    // The driver never merges.
    expect(t.main()).toBe(main);
  });

  it('analyzes the lessons of a course ticket first', async ({ expect }) => {
    const t = setup([{ do: 'work', step: 'implement', file: 'apps/x.ts' }]);
    expect(await t.go('T-9.1')).toBe(10);
    expect(t.steps().slice(0, 3)).toEqual(['analyze', 'plan', 'implement']);
    expect(git(t.root, 'branch', '--show-current').trim()).toBe('feat/T-9.1-comments');
  });

  it('gives the reviewer the diff, the commits and the verification, and no Bash', async ({
    expect,
  }) => {
    const t = setup();
    await t.go('T-F.3');
    const review = t.calls().find(({ step }) => step === 'review');
    expect(review.args[review.args.indexOf('--tools') + 1]).toBe('Read,Grep,Glob');
    const dir = join(t.root, '.factory/T-F.3/review-1');
    expect(readFileSync(join(dir, 'changes.diff'), 'utf8')).toContain('+// implement');
    expect(readFileSync(join(dir, 'commits.txt'), 'utf8')).toMatch(/implement\n[^]*dashboard\.mjs/);
    expect(readFileSync(join(dir, 'verification.md'), 'utf8')).toContain('Verdict: **PASS**');
    expect(readdirSync(dir)).toHaveLength(3);
    expect(review.prompt).toContain('.factory/T-F.3/review-1/changes.diff');
  });

  it('goes back to implement after findings, then verifies and reviews again', async ({
    expect,
  }) => {
    const finding = { severity: 'major', place: 'a:1', finding: 'x', fix: 'y' };
    const review = { verdict: 'CHANGES REQUESTED', findings: [finding] };
    const t = setup([{ do: 'work', step: 'review', review }]);
    expect(await t.go('T-F.3')).toBe(10);
    const again = ['implement', 'verify', 'review'];
    expect(t.steps()).toEqual(['plan', ...again, ...again, 'ship']);
    expect(rounds(t.ticket(), 'Review')).toHaveLength(2);
  });

  it('blocks the ticket after three failed verifications', async ({ expect }) => {
    const fail = { do: 'work', step: 'verify', verdict: 'FAIL' };
    const t = setup([fail, fail, fail]);
    expect(await t.go('T-F.3')).toBe(11);
    expect(field(t.ticket(), 'Status')).toBe('BLOCKED: verification failed 3 times');
    expect(t.ticket('docs/progress.md')).toContain('| BLOCKED: verification failed 3 times |');
    expect(git(t.root, 'status', '--porcelain')).toBe('');
  });

  it('repairs a red CI, and then verifies and reviews the new code', async ({ expect }) => {
    const t = setup([], { ci: ['failure'] });
    expect(await t.go('T-F.3')).toBe(10);
    expect(t.steps().slice(4)).toEqual(['ship', 'fix-ci', 'verify', 'review', 'ship']);
    expect(t.calls().find(({ step }) => step === 'fix-ci').prompt).toContain('"checks" ended with');
  });

  it('stops when CI stays red', async ({ expect }) => {
    const t = setup([], { ci: ['failure', 'failure', 'failure'] });
    expect(await t.go('T-F.3')).toBe(21);
    expect(t.steps().filter((step) => step === 'fix-ci')).toHaveLength(2);
  });

  it.for([
    ['a false "done"', { do: 'say-done' }, 'the status is not "verifying"'],
    ['lost background work', { do: 'task-running', work: true }, 'background task b1 is running'],
    ['a crash', { do: 'crash' }, 'without a result'],
  ])('%s does not finish a step; the retry learns why', async ([, bad, reason], { expect }) => {
    const t = setup([{ ...bad, step: 'implement' }]);
    expect(await t.go('T-F.3')).toBe(10);
    // Not `verify` next, even if the lost step had already written "verifying".
    expect(t.steps().slice(0, 4)).toEqual(['plan', 'implement', 'implement', 'verify']);
    expect(t.calls()[2].prompt).toContain(reason);
    const results = readLog(t.ticket()).map(({ step, result }) => `${step} ${result}`);
    expect(results.slice(1, 3)).toEqual(['implement failed', 'implement done']);
  });

  it('gives up after two retries, says so once, and goes on with --retry', async ({ expect }) => {
    const bad = { do: 'say-done', step: 'plan' };
    const t = setup([bad, bad, bad]);
    expect(await t.go('T-F.3')).toBe(16);
    expect(t.steps()).toEqual(['plan', 'plan', 'plan']);
    expect(await t.go('T-F.3')).toBe(16);
    expect(t.steps()).toHaveLength(3);
    expect(t.posts).toHaveLength(1);
    expect(await t.go('T-F.3', '--retry')).toBe(10);
  });

  it('a usage limit costs no retry, and the same command goes on', async ({ expect }) => {
    const limit = { do: 'usage-limit', step: 'plan' };
    const t = setup([limit, limit, limit, limit]);
    for (let i = 0; i < 4; i += 1) expect(await t.go('T-F.3')).toBe(15);
    expect(t.lines.at(-1)).toContain('resets at 2027-01-15T08:00:00.000Z');
    expect(await t.go('T-F.3')).toBe(10);
  });

  it('waits before it repeats a step after an API error', async ({ expect }) => {
    const t = setup([{ do: 'api-error', step: 'plan' }]);
    expect(await t.go('T-F.3')).toBe(10);
    expect(t.sleeps).toContain(300_000);
  });

  it('stops when a step writes BLOCKED', async ({ expect }) => {
    const t = setup([{ do: 'work', step: 'implement', blocked: true }]);
    expect(await t.go('T-F.3')).toBe(11);
    expect(t.posts[0]).toMatch(/^:no_entry: T-F\.3 BLOCKED: needs a secret\n/);
    expect(await t.go('T-F.3')).toBe(11);
    expect(t.steps()).toEqual(['plan', 'implement']);
    expect(t.posts).toHaveLength(1);
  });

  it.for(['scripts/factory/run.mjs', 'scripts/hooks/guard.mjs', 'CLAUDE.md', '.claude/x.md'])(
    'stops when a step changes %s',
    async (file, { expect }) => {
      const t = setup([{ do: 'work', step: 'implement', file }]);
      expect(await t.go('T-F.3')).toBe(19);
      expect(t.lines.at(-1)).toContain(file);
      expect(await t.go('T-F.3', '--retry')).toBe(19);
      expect(t.steps()).toEqual(['plan', 'implement']);
    },
  );

  it('starts nothing when a settings file does not load', async ({ expect }) => {
    const t = setup();
    writeFileSync(join(t.dir, 'broken-settings'), '');
    expect(settingsProblem(t.deps)).toContain('did not load');
    expect(await t.go('T-F.3')).toBe(19);
    expect(t.steps()).toEqual([]);
  });

  it('starts nothing when the guard hook does not block', async ({ expect }) => {
    const t = setup();
    writeFileSync(join(t.root, 'scripts/hooks/guard.mjs'), 'process.exit(0);\n');
    git(t.root, 'commit', '-q', '-a', '-m', 'weaker');
    git(t.root, 'push', '-q', 'origin', 'main');
    expect(await t.go('T-F.3')).toBe(19);
    expect(t.lines.at(-1)).toContain('does not block a forbidden edit');
    expect(t.steps()).toEqual([]);
  });

  it('starts nothing with an API key', async ({ expect }) => {
    const t = setup();
    t.deps.env = { ...t.deps.env, ANTHROPIC_API_KEY: 'k' };
    expect(await t.go('T-F.3')).toBe(19);
    expect(t.steps()).toEqual([]);
  });

  it('does not believe a step that says the ticket waits for the merge', async ({ expect }) => {
    const sh = `sed -i 's/^Status:.*/Status: waiting-for-human-merge/' ${TICKET} && git commit -qam x && git push -q`;
    const t = setup([{ do: 'work', step: 'implement', sh }]);
    expect(await t.go('T-F.3')).toBe(10);
    expect(t.steps()).toEqual(['plan', 'implement', 'implement', 'verify', 'review', 'ship']);
  });

  it('verifies and reviews again when the ship step changed code', async ({ expect }) => {
    const sh = 'echo x >> scripts/factory/dashboard.mjs && git commit -qam x && git push -q';
    const t = setup([{ do: 'work', step: 'ship', sh }]);
    expect(await t.go('T-F.3')).toBe(10);
    expect(t.steps().slice(4)).toEqual(['ship', 'verify', 'review', 'ship']);
  });

  it.for([
    [
      'the line about the second review',
      `sed -i 's/^- Second review.*/- Second review: ran (x)/' ${TICKET}`,
    ],
    ["the driver's table", `sed -i 's/^| plan | done/| review | APPROVE/' ${TICKET}`],
  ])('a step that changes %s never counts', async ([, change], { expect }) => {
    const bad = { do: 'work', sh: `${change} && git commit -qam x && git push -q` };
    const t = setup([{ ...bad, step: 'verify' }]);
    expect(await t.go('T-F.3')).toBe(16);
    expect(t.steps()).toEqual(['plan', 'implement', 'verify', 'verify', 'verify']);
  });

  it('goes back to its branch when a step left another one', async ({ expect }) => {
    const t = setup([{ do: 'work', step: 'implement', sh: 'git switch -qc other' }]);
    expect(await t.go('T-F.3')).toBe(10);
    expect(git(t.root, 'branch', '--show-current').trim()).toBe('chore/T-F.3-factory-dashboard');
    expect(git(t.root, 'ls-remote', 'origin', 'other')).toBe('');
  });

  it('survives one failed call, and says so when GitHub stays away', async ({ expect }) => {
    let failures = 1;
    const down = (file) => file === 'gh' && failures-- > 0;
    const t = setup([], { down });
    expect(await t.go('T-F.3')).toBe(10);
    failures = 3;
    expect(await t.go('T-F.3')).toBe(23);
    expect(t.posts.at(-1)).toContain('BLOCKED: HTTP 502');
    expect(await t.go('T-F.3')).toBe(10);
    expect(t.steps()).toHaveLength(5);
  });

  it('does not repeat a step whose last push failed', async ({ expect }) => {
    let t;
    // The driver's own push after the plan: the table is committed by then.
    const down = (file, args) =>
      file === 'git' && args[0] === 'push' && !t.fixed && readLog(t.ticket()).length === 1;
    t = setup([], { down });
    expect(await t.go('T-F.3')).toBe(23);
    t.fixed = true;
    expect(await t.go('T-F.3')).toBe(10);
    expect(t.steps()).toEqual(['plan', 'implement', 'verify', 'review', 'ship']);
  });

  it('after a driver that died: stops its step, and does not believe its status', async ({
    expect,
  }) => {
    const t = setup([{ do: 'usage-limit', step: 'implement' }]);
    expect(await t.go('T-F.3')).toBe(15);
    const statePath = join(t.root, '.factory/T-F.3/state.json');
    const state = JSON.parse(readFileSync(statePath, 'utf8'));
    const running = { step: 'implement', runId: `dead-${t.dir}`, output: 7, cached: 8, ms: 60_000 };
    writeFileSync(statePath, JSON.stringify({ ...state, attempts: [], running }));
    writeFileSync(join(t.root, TICKET), setField(t.ticket(), 'Status', 'verifying'));
    git(t.root, 'commit', '-qam', 'not checked');
    const env = { ...process.env, LOOPSNAP_FACTORY_RUN: running.runId };
    const step = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { env });
    const ended = new Promise((done) => step.once('exit', (_, signal) => done(signal)));

    // What it left uncommitted could be the human's.
    writeFileSync(join(t.root, 'scripts/factory/dashboard.mjs'), 'half\n');
    expect(await t.go('T-F.3')).toBe(22);
    expect(await ended).toBe('SIGTERM');
    expect(t.lines.at(-1)).toContain('--retry');
    expect(await t.go('T-F.3', '--retry')).toBe(10);
    expect(t.steps()).toEqual(['plan', 'implement', 'implement', 'verify', 'review', 'ship']);
    expect(readLog(t.ticket())[1]).toMatchObject({ step: 'implement', output: 7, minutes: 1 });
  });

  it('takes files of the last attempt, but not files that came later', async ({ expect }) => {
    const sh = 'echo half > notes.txt';
    const limit = { do: 'usage-limit', step: 'implement' };
    const t = setup([{ do: 'work', step: 'implement', sh }, limit]);
    expect(await t.go('T-F.3')).toBe(15);
    writeFileSync(join(t.root, 'mine.txt'), 'mine\n');
    expect(await t.go('T-F.3')).toBe(22);
    expect(t.lines.at(-1)).toContain('mine.txt');
    expect(t.lines.at(-1)).not.toContain('notes.txt');
    rmSync(join(t.root, 'mine.txt'));
    writeFileSync(join(t.root, 'notes.txt'), 'the human went on\n');
    expect(await t.go('T-F.3')).toBe(22);
    expect(t.steps()).toEqual(['plan', 'implement', 'implement']);
  });

  /** A commit of the human from another clone. */
  const pushFromElsewhere = (t, change) => {
    const other = join(t.dir, 'other');
    const branch = git(t.root, 'branch', '--show-current').trim();
    git(t.dir, 'clone', '-q', '--branch', branch, 'origin.git', 'other');
    change(other);
    git(other, 'add', '.');
    git(other, 'commit', '-q', '-m', 'by the human');
    git(other, 'push', '-q');
  };

  it('takes over what the human pushed to the branch, and leaves a finished PR alone', async ({
    expect,
  }) => {
    const t = setup();
    expect(await t.go('T-F.3')).toBe(10);
    git(t.root, 'switch', '-q', 'main');
    git(t.root, 'commit', '-q', '--allow-empty', '-m', 'main moves');
    git(t.root, 'push', '-q', 'origin', 'main');
    git(t.root, 'switch', '-q', '-');
    const head = t.head();
    expect(await t.go('T-F.3')).toBe(10);
    expect(t.head()).toBe(head);

    pushFromElsewhere(t, (other) => writeFileSync(join(other, 'docs/more.md'), 'x\n'));
    expect(await t.go('T-F.3')).toBe(10);
    expect(existsSync(join(t.root, 'docs/more.md'))).toBe(true);
    expect(t.steps()).toHaveLength(5);
  });

  it('goes on after the human pushed the second review', async ({ expect }) => {
    const review = { highRisk: true, highRiskReason: 'uploads' };
    const t = setup([{ do: 'work', step: 'review', review }]);
    expect(await t.go('T-F.3')).toBe(14);
    pushFromElsewhere(t, (other) => {
      const path = join(other, TICKET);
      const text = readFileSync(path, 'utf8');
      writeFileSync(path, text.replace(/^(- Second review.*?:).*$/m, '$1 ran (x)'));
    });
    expect(await t.go('T-F.3')).toBe(10);
  });

  it('stops when somebody adds a file between two attempts', async ({ expect }) => {
    const t = setup([{ do: 'api-error', step: 'implement' }]);
    t.deps.sleep = async () => writeFileSync(join(t.root, 'mine.txt'), 'mine\n');
    expect(await t.go('T-F.3')).toBe(22);
    expect(t.steps()).toEqual(['plan', 'implement']);
    expect(t.posts.at(-1)).toContain('mine.txt');
  });

  it('--retry accepts what the human changed in the ticket while a step was open', async ({
    expect,
  }) => {
    const t = setup([{ do: 'usage-limit', step: 'implement' }]);
    expect(await t.go('T-F.3')).toBe(15);
    const text = t.ticket().replace(/^(- Second review.*?:).*$/m, '$1 ran (x)');
    writeFileSync(join(t.root, TICKET), text);
    git(t.root, 'commit', '-qam', 'by the human');
    expect(await t.go('T-F.3', '--retry')).toBe(10);
    expect(t.steps()).toEqual(['plan', 'implement', 'implement', 'verify', 'review', 'ship']);
  });

  it('does not repeat a step that was committed just before the driver died', async ({
    expect,
  }) => {
    const t = setup([{ do: 'crash', step: 'plan' }]);
    const statePath = join(t.root, '.factory/T-F.3/state.json');
    const { commit } = t.deps.repo;
    let saved = '';
    t.deps.repo.commit = (paths, message) => {
      commit(paths, message);
      if (!message.includes('record the step plan')) return;
      saved = readFileSync(statePath, 'utf8');
      throw new Error('killed');
    };
    await expect(t.go('T-F.3')).rejects.toThrow('killed');
    writeFileSync(statePath, saved); // a killed driver writes nothing more
    t.deps.repo.commit = commit;
    expect(await t.go('T-F.3')).toBe(10);
    expect(t.steps()).toEqual(['plan', 'plan', 'implement', 'verify', 'review', 'ship']);
  });

  it('stops at a state file that it cannot read, and keeps it', async ({ expect }) => {
    const t = setup();
    mkdirSync(join(t.root, '.factory/T-F.3'), { recursive: true });
    const statePath = join(t.root, '.factory/T-F.3/state.json');
    writeFileSync(statePath, '');
    expect(await t.go('T-F.3')).toBe(22);
    expect(readFileSync(statePath, 'utf8')).toBe('');
    expect(t.steps()).toEqual([]);
  });

  it('does not take a merge of main for a CI fix', async ({ expect }) => {
    const empty = { do: 'say-done', step: 'fix-ci' };
    const t = setup([empty, empty], { ci: ['failure'] });
    const { updateFrom } = t.deps.repo;
    t.deps.repo.updateFrom = (from) => {
      // `main` moves before every step.
      if (from === 'main') {
        const main = git(t.root, 'rev-parse', 'origin/main').trim();
        const tree = git(t.root, 'rev-parse', 'origin/main^{tree}').trim();
        const next = git(t.root, 'commit-tree', tree, '-p', main, '-m', 'main moves').trim();
        git(t.root, 'push', '-q', 'origin', `${next}:refs/heads/main`);
      }
      return updateFrom(from);
    };
    expect(await t.go('T-F.3')).toBe(10);
    expect(t.steps().filter((step) => step === 'fix-ci')).toHaveLength(3);
  });

  // Not at the same time as the others: every driver in this process gets the signal.
  it(
    'stops the step when the terminal closes, and goes on later',
    { concurrent: false },
    async ({ expect }) => {
      const t = setup([{ do: 'ignore-sigterm', step: 'plan' }]);
      const going = t.go('T-F.3');
      await expect.poll(() => t.steps().length, { timeout: 10_000 }).toBe(1);
      process.emit('SIGHUP', 'SIGHUP');
      process.emit('SIGINT', 'SIGINT');
      expect(await going).toBe(130);
      expect(await t.go('T-F.3')).toBe(10);
      expect(t.steps().slice(0, 3)).toEqual(['plan', 'plan', 'implement']);
    },
  );

  it('the fingerprint sees a change of white space, and not a merge of main', async ({
    expect,
  }) => {
    const { root, deps } = setup();
    git(root, 'switch', '-qc', 'feat/T-1.1-x');
    const commit = (text) => {
      writeFileSync(join(root, 'a.yml'), text);
      git(root, 'add', 'a.yml');
      git(root, 'commit', '-qm', 'x');
      return deps.repo.codeId();
    };
    const nested = commit('a:\n  b: 1\n');
    expect(commit('a:\nb: 1\n')).not.toBe(nested);
    expect(commit('a:\n  b: 1\n')).toBe(nested);

    git(root, 'switch', '-q', 'main');
    writeFileSync(join(root, 'other.txt'), 'x\n');
    git(root, 'add', 'other.txt');
    git(root, 'commit', '-qm', 'main moves');
    git(root, 'push', '-q', 'origin', 'main');
    git(root, 'switch', '-q', 'feat/T-1.1-x');
    expect(deps.repo.updateFrom('main')).toBe(true);
    expect(existsSync(join(root, 'other.txt'))).toBe(true);
    expect(deps.repo.codeId()).toBe(nested);
  });

  it('pushes only the branch of the ticket', ({ expect }) => {
    const { root, deps, main } = setup();
    const before = main();
    git(root, 'commit', '-q', '--allow-empty', '-m', 'x');
    expect(() => deps.repo.push('main')).toThrow('is not main');
    expect(() => deps.repo.push('feat/T-1.1-x')).toThrow('main is not feat/T-1.1-x');
    expect(main()).toBe(before);
  });

  it.for([
    ['T-F.1', 18],
    ['T-7.7', 18],
    ['T-8.1', 13],
    ['T-9.2', 0],
    ['nonsense', 1],
  ])('%s ends with %i and changes nothing', async ([id, code], { expect }) => {
    const t = setup();
    const head = t.head();
    expect(await t.go(id)).toBe(code);
    expect(t.head()).toBe(head);
    expect(git(t.root, 'branch', '--show-current').trim()).toBe('main');
    expect(existsSync(join(t.root, '.factory'))).toBe(false);
    expect(t.steps()).toEqual([]);
    expect(t.posts).toEqual([]);
  });

  it('leaves uncommitted work alone', async ({ expect }) => {
    const t = setup();
    writeFileSync(join(t.root, 'CLAUDE.md'), 'mine\n');
    expect(await t.go('T-F.3')).toBe(22);
    expect(t.ticket('CLAUDE.md')).toBe('mine\n');
    expect(t.steps()).toEqual([]);
  });

  it('refuses a second run, and takes over the lock of a dead one', async ({ expect }) => {
    const t = setup();
    mkdirSync(join(t.root, '.factory'));
    const lock = join(t.root, '.factory/lock');
    const start = readFileSync('/proc/self/stat', 'utf8').split(') ')[1].split(' ')[19];
    writeFileSync(lock, `${process.pid} ${start}`);
    expect(await t.go('T-F.3')).toBe(22);
    expect(t.steps()).toEqual([]);
    // Another process has its number now.
    writeFileSync(lock, `${process.pid} 1`);
    expect(await t.go('T-F.3')).toBe(10);
    expect(existsSync(lock)).toBe(false);
  });
});

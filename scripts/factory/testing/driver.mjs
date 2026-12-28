// For the tests of whole runs: a temporary git repository with real git, the real guard hook and the
// repo's own CODEOWNERS; a fake `claude`, a fake `gh` and no waiting. The tests are in several files,
// because git blocks the thread: in one file every test would wait for all the others.
import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll } from 'vitest';

import { createRepo, execIn } from '../repo.mjs';
import { run } from '../run.mjs';

const PROJECT = join(import.meta.dirname, '../../..');
const FAKE = join(import.meta.dirname, 'fake-claude.mjs');
export const TICKET = 'docs/tickets/T-F.3.md';

/**
 * What one run of the fake `claude` does; `fake-claude.mjs` explains the fields.
 * @typedef {object} Behaviour
 * @property {string} [do]
 * @property {string} [step]
 * @property {string} [sh]
 * @property {Partial<Review>} [review]
 * @property {string} [verdict]
 * @property {string} [status]
 * @property {string} [file]
 * @property {boolean} [blocked]
 * @property {boolean} [code]
 * @property {boolean} [work]
 * @property {boolean} [noCode]
 * @property {boolean} [noAnswers]
 * @property {boolean} [noUsage]
 * @property {number} [output]
 * @property {string} [apiKeySource]
 *
 * @typedef {{ severity: string, place: string, finding: string, fix: string }} Finding
 * @typedef {{ verdict: string, summary: string, highRisk: boolean, highRiskReason: string, findings: Finding[] }} Review
 * @typedef {{ step: string, args: string[], prompt: string }} Call one start of the fake `claude`
 * @typedef {ReturnType<typeof setup>} Driver
 */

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

const base = mkdtempSync(join(tmpdir(), 'factory-run-'));
const identity = ['-c', 'user.name=test', '-c', 'user.email=test@example.com'];
const gitEnv = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
/** @param {string} cwd @param {string[]} args */
export const git = (cwd, ...args) =>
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
  /** @param {string} path @param {string} text */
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

/**
 * A fresh repository, and a driver whose `claude` follows `queue`.
 * @param {Behaviour[]} [queue]
 * @param {{ ci?: string[], down?: (file: string, args: string[]) => boolean }} [github] `ci`: how each
 *   CI run ends; `down`: whether this command fails
 */
export function setup(queue = [], { ci = [], down = () => false } = {}) {
  const dir = mkdtempSync(join(base, 'case-'));
  const root = join(dir, 'repo');
  git(dir, 'clone', '-q', '--bare', join(base, 'origin.git'), 'origin.git');
  git(dir, 'clone', '-q', 'origin.git', 'repo');
  git(root, 'config', 'user.name', 'test');
  git(root, 'config', 'user.email', 'test@example.com');
  writeFileSync(join(dir, 'queue.json'), JSON.stringify(queue));

  const checks = ['checks', 'guards'];
  /** @param {string[]} args */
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
  /** @type {import('../repo.mjs').Exec} */
  const exec = (file, args, input) => {
    if (down(file, args)) throw new Error('HTTP 502');
    return file === 'gh' ? JSON.stringify(gh(args)) : real(file, args, input);
  };

  // Plain lists: Vitest clears the calls of every `vi.fn` when another concurrent test starts.
  /** @type {string[]} */
  const lines = [];
  /** @type {string[]} */
  const posts = [];
  /** @type {number[]} */
  const sleeps = [];
  /** @type {import('../run.mjs').Deps} */
  const deps = {
    root,
    home: dir,
    env: gitEnv,
    command: [process.execPath, FAKE, dir],
    repo: createRepo(root, exec, [0, 0]),
    sleep: async (ms) => sleeps.push(ms),
    now: Date.now,
    log: (line) => void lines.push(line),
    post: async (message) => void posts.push(message),
    graceMs: 200,
  };
  /** @returns {Call[]} */
  const calls = () =>
    existsSync(join(dir, 'calls.jsonl'))
      ? readFileSync(join(dir, 'calls.jsonl'), 'utf8')
          .trim()
          .split('\n')
          .map((l) => JSON.parse(l))
      : [];
  return {
    dir,
    root,
    deps,
    lines,
    posts,
    sleeps,
    go: (/** @type {string[]} */ ...args) => run(args, deps),
    ticket: (path = TICKET) => readFileSync(join(root, path), 'utf8'),
    calls,
    steps: () => calls().map(({ step }) => step),
    main: () => git(join(dir, 'origin.git'), 'rev-parse', 'main').trim(),
    head: () => git(root, 'rev-parse', 'HEAD').trim(),
  };
}

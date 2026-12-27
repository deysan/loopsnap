// Takes one ticket from `todo` to `waiting-for-human-merge`: each step is a headless Claude process with
// a fresh context, and this script decides what runs next and whether a step is really finished.
//
//   node scripts/factory/run.mjs T-x.y            start, or go on where the last run stopped
//   node scripts/factory/run.mjs T-x.y --retry    also after all attempts of a step are used up
//
// It never merges. It runs in the agent's sandbox and uses the plan of the human's Claude login.
// Design: docs/adr/0010-ticket-driver.md. Limits: steps.mjs. Which tickets it refuses: ticket.mjs.
//
// Exit codes:
//    0  the ticket was finished before; nothing changed
//    1  wrong usage, or an unexpected error
//   10  waiting-for-human-merge: the PR is open and CI is green
//   11  BLOCKED (also after three rounds of verify or review)
//   12  waiting-for-human-code
//   13  the epic has no approved acceptance scenarios
//   14  a high-risk ticket without its second review
//   15  the plan's usage limit; run the same command after the reset
//   16  all attempts of a step are used up
//   17  the ticket has used up its tokens or its time
//   18  the driver may not run this ticket
//   19  a safety check failed, or the branch changes files that the ticket may not change
//   20  a status that the driver does not know
//   21  CI is red after two fixes, or does not finish
//   22  the checkout is not ready: another run, uncommitted work, a merge conflict
//  130  stopped with Ctrl+C or a signal
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { IDENTITY_DIR } from '../agent/github-app.mjs';
import { postMessage } from '../agent/slack.mjs';
import { claudeArgs, runClaude } from './claude.mjs';
import { driverHash, safetyProblems } from './preflight.mjs';
import { createRepo } from './repo.mjs';
import {
  insertSection,
  missingWork,
  promptFor,
  REVIEW_SCHEMA,
  reviewSection,
  STEPS,
  TICKET_LIMITS,
} from './steps.mjs';
import {
  appendLog,
  branchName,
  field,
  forbiddenPaths,
  isHighRisk,
  newTicket,
  nextStep,
  readLog,
  refusal,
  roadmapEntry,
  rounds,
  setBoardStatus,
  setField,
} from './ticket.mjs';

const EXIT = {
  finished: 0,
  'human-merge': 10,
  blocked: 11,
  'human-code': 12,
  scenarios: 13,
  'second-review': 14,
  'usage-limit': 15,
  retries: 16,
  'ticket-limit': 17,
  refused: 18,
  unsafe: 19,
  'unknown-status': 20,
  ci: 21,
  checkout: 22,
  interrupted: 130,
};

const MODEL = 'claude-opus-5-6';
/** The first try and two retries. */
const MAX_ATTEMPTS = 3;
const MAX_CI_FIXES = 2;
const API_PAUSE_MS = 5 * 60_000;
const CI_POLL_MS = 30_000;
/** `checks` may take 25 minutes (ci.yml), and may have to wait for a runner. */
const CI_LIMIT_MS = 45 * 60_000;
const BOARD = 'docs/progress.md';

/** The end of a run. `quiet`: whoever started it sees the reason at once, so no Slack message. */
class Stop extends Error {
  /** @param {keyof typeof EXIT} code @param {string} reason @param {{ quiet?: boolean, message?: string }} [options] */
  constructor(code, reason, { quiet = false, message } = {}) {
    super(reason);
    this.code = code;
    this.quiet = quiet;
    this.slack = message;
  }
}

/**
 * @typedef {import('./ticket.mjs').LogRow} LogRow
 * @typedef {LogRow & { reason: string, counts: boolean }} Attempt
 * @typedef {import('./steps.mjs').Snapshot} Snapshot
 * @typedef {{ attempts: Attempt[], before: Snapshot | null, told: string }} State
 *   `attempts`: of the step that is not finished yet, so they are not in the ticket's table; `before`:
 *   the ticket before the first of them; `told`: the last Slack message
 *
 * @typedef {object} Deps
 * @property {string} root
 * @property {string} home
 * @property {NodeJS.ProcessEnv} env
 * @property {string[]} command how to start Claude Code
 * @property {import('./repo.mjs').Repo} repo
 * @property {(ms: number) => Promise<unknown>} sleep
 * @property {() => number} now
 * @property {(line: string) => void} log
 * @property {(message: string) => Promise<void>} post to Slack
 * @property {number} [graceMs]
 */

/** One run at a time in this checkout. @param {string} dir */
function takeLock(dir) {
  const path = join(dir, 'lock');
  for (const last of [false, true]) {
    try {
      writeFileSync(path, String(process.pid), { flag: 'wx' });
      return () => rmSync(path, { force: true });
    } catch (error) {
      if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'EEXIST') throw error;
      const pid = Number(readFileSync(path, 'utf8'));
      if (last || isAlive(pid)) {
        throw new Stop('checkout', `another run is going on (process ${pid})`, { quiet: true });
      }
      rmSync(path, { force: true }); // left by a run that was killed
    }
  }
  throw new Error('unreachable');
}

/** @param {number} pid */
function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return /** @type {NodeJS.ErrnoException} */ (error).code === 'EPERM';
  }
}

/** @param {number} value */
const oneDecimal = (value) => Math.round(value * 10) / 10;

/**
 * @param {string} id
 * @param {boolean} retry
 * @param {Deps} deps
 */
async function drive(id, retry, deps) {
  const { root, home, env, command, repo, sleep, log, graceMs } = deps;
  const ticketPath = `docs/tickets/${id}.md`;
  const workDir = join(root, '.factory', id);
  const statePath = join(workDir, 'state.json');

  repo.fetch();
  const entry = roadmapEntry(repo.onMain('docs/roadmap.md') ?? '', id);
  const refused = refusal(id, entry);
  if (refused || !entry) throw new Stop('refused', refused ?? '', { quiet: true });
  if (field(repo.onMain(ticketPath) ?? '', 'Status') === 'shipped') {
    throw new Stop('finished', `${id} is shipped and merged`, { quiet: true });
  }
  const scenarios = `e2e/acceptance/epic-${entry.epic.toLowerCase()}.md`;
  if (/^([1-9]|1[0-2]|B)$/.test(entry.epic) && repo.onMain(scenarios) === null) {
    throw new Stop('scenarios', `${scenarios} is not on main`, { quiet: true });
  }

  mkdirSync(workDir, { recursive: true });
  /** @type {State} */
  let state = { attempts: [], before: null, told: '' };
  try {
    state = JSON.parse(readFileSync(statePath, 'utf8'));
  } catch {
    // The first run of this ticket.
  }
  const save = () => writeFileSync(statePath, JSON.stringify(state, null, 2));
  if (retry) {
    for (const attempt of state.attempts) attempt.counts = false;
    save();
  }

  /** The ticket file, which must exist from here on. */
  const ticket = () => repo.read(ticketPath) ?? '';
  /** @param {string} text @param {string} message @param {Record<string, string>} [more] other files */
  const record = (text, message, more = {}) => {
    const files = { [ticketPath]: text, ...more };
    for (const [path, content] of Object.entries(files)) writeFileSync(join(root, path), content);
    repo.commit(Object.keys(files), `docs(${id}): ${message}`);
    repo.push();
  };

  const checkout = () => {
    const branches = repo.ticketBranches(id).filter((name) => !name.startsWith('test/'));
    if (branches.length > 1) {
      throw new Stop('checkout', `more than one branch: ${branches.join(', ')}`, { quiet: true });
    }
    const [existing] = branches;
    const here = existing === repo.branch();
    if (repo.dirty().length > 0 && !(here && state.attempts.length > 0)) {
      const files = repo.dirty().slice(0, 5).join(', ');
      throw new Stop('checkout', `there is uncommitted work: ${files}`, { quiet: true });
    }
    const name = existing ?? branchName(entry);
    if (!here) repo.switchTo(name, existing === undefined);
    if (repo.read(ticketPath) === null) {
      const template = repo.onMain('docs/templates/ticket.md') ?? '';
      record(newTicket(template, entry, name), 'start the ticket');
    }
  };

  /** Stops the run when the branch changes a file that only the human may change. */
  const checkPaths = () => {
    const paths = forbiddenPaths(id, repo.ownedChanges());
    if (paths.length > 0) {
      throw new Stop('unsafe', `the branch changes files with a code owner: ${paths.join(', ')}`);
    }
  };

  /** @param {string} step @returns {Snapshot} */
  const snapshot = (step) => {
    const text = ticket();
    const note = field(text, 'Learning note').replace(/^\W*(docs\/learning\/[\w.-]+\.md).*$/, '$1');
    return {
      ticket: text,
      head: repo.head(),
      branch: repo.branch(),
      code: repo.codeId(),
      dirty: repo.dirty(),
      pushed: repo.pushed(),
      log: JSON.stringify(readLog(text)),
      note: repo.read(note) !== null,
      board: repo.read(BOARD) ?? '',
      metrics: repo.read('docs/agent-metrics.md') ?? '',
      pr: step === 'ship' ? repo.pullRequest() : null,
    };
  };

  /** Waits for CI on the open PR. Returns what to fix, or ends the run. */
  const finish = async () => {
    const pr = repo.pullRequest();
    if (pr?.state === 'MERGED') throw new Stop('finished', `${pr.url} is merged`, { quiet: true });
    if (pr?.state !== 'OPEN') return { step: 'ship', problems: '' };
    if (!repo.pushed()) repo.push();
    const deadline = deps.now() + CI_LIMIT_MS;
    let ci = repo.ciState();
    while (ci.state === 'running') {
      if (deps.now() >= deadline) {
        throw new Stop('ci', `CI on ${pr.url} did not finish: ${ci.problems.join(', ')}`);
      }
      log(`waiting for CI: ${ci.problems.join(', ')}`);
      await sleep(CI_POLL_MS);
      ci = repo.ciState();
    }
    if (ci.state === 'green') {
      const message = `:eyes: ${id} waits for your merge: ${pr.title}\n${pr.url}\n${field(ticket(), 'Learning note')}`;
      throw new Stop('human-merge', `${pr.url} is green and waits for the human`, { message });
    }
    const problems = ci.problems.join(', ');
    if (readLog(ticket()).filter(({ step }) => step === 'fix-ci').length >= MAX_CI_FIXES) {
      throw new Stop('ci', `CI on ${pr.url} is still red after ${MAX_CI_FIXES} fixes: ${problems}`);
    }
    return { step: 'fix-ci', problems };
  };

  /** What the ticket has used, with attempts that did not count. */
  const used = () => {
    const rows = [...readLog(ticket()), ...state.attempts];
    /** @param {'output' | 'cached' | 'minutes'} key */
    const sum = (key) => rows.reduce((total, row) => total + row[key], 0);
    return { output: sum('output'), cached: sum('cached'), minutes: sum('minutes') };
  };

  /** @param {number} round @returns {string} the folder with the reviewer's files */
  const writeReviewInput = (round) => {
    const dir = `.factory/${id}/review-${round}`;
    mkdirSync(join(root, dir), { recursive: true });
    const { commits, stat, diff } = repo.reviewInput();
    const verification = rounds(ticket(), 'Verification').at(-1);
    writeFileSync(join(root, dir, 'commits.txt'), `${commits}\n${stat}`);
    writeFileSync(join(root, dir, 'changes.diff'), diff);
    writeFileSync(join(root, dir, 'verification.md'), verification?.body ?? 'none');
    return dir;
  };

  /**
   * Writes the result of a finished step into the ticket.
   * @param {string} step @param {Attempt} row @param {string} oldCode @param {{ verdict: string, text: string } | null} review
   */
  const finishStep = (step, row, oldCode, review) => {
    let text = ticket();
    const blocked = field(text, 'Status').startsWith('BLOCKED');
    row.result = 'done';
    if (blocked) row.result = 'blocked';
    else if (step === 'verify') row.result = rounds(text, 'Verification').at(-1)?.verdict ?? '';
    else if (review) {
      row.result = review.verdict;
      text = insertSection(text, review.text);
      if (review.verdict !== 'APPROVE') text = setField(text, 'Status', 'in-progress');
      else if (!isHighRisk(repo.changedPaths()) && /^High risk: no/m.test(review.text)) {
        text = text.replace(/^(- Second review.*?:)[ \t]*$/m, '$1 not needed');
      }
    } else if (step === 'fix-ci' && row.code !== oldCode) {
      text = setField(text, 'Status', 'verifying'); // the PASS and the APPROVE were for other code
    }
    record(appendLog(text, [...state.attempts, row]), `record the step ${step}`);
    state.attempts = [];
    state.before = null;
    save();
    log(`${id}: ${step} finished: ${row.result}`);
  };

  /** @param {string} step @param {string} problems */
  const attempt = async (step, problems) => {
    const limits = STEPS[step];
    if (!limits) throw new Error(`unknown step ${step}`);
    const counted = state.attempts.filter((a) => a.step === step && a.counts);
    if (counted.length >= MAX_ATTEMPTS) {
      const reason = `${step} failed ${counted.length} times, last: ${counted.at(-1)?.reason}`;
      throw new Stop('retries', `${reason}\nAfter a look at it: --retry`);
    }
    const { output, cached, minutes } = used();
    const minutesLeft = TICKET_LIMITS.minutes - minutes;
    if (output >= TICKET_LIMITS.output || cached >= TICKET_LIMITS.cached || minutesLeft <= 0) {
      const sums = `${output} output and ${cached} cached tokens, ${oneDecimal(minutes)} minutes`;
      throw new Stop('ticket-limit', `the ticket has used ${sums}`);
    }

    repo.fetch();
    if (repo.dirty().length === 0) {
      if (!repo.updateFromMain()) throw new Stop('checkout', 'main does not merge into the branch');
      if (!repo.pushed()) repo.push();
    }
    checkPaths();
    if (driverHash(root) !== startHash) {
      throw new Stop('unsafe', 'the driver itself has changed: start it again', { quiet: true });
    }
    const unsafe = safetyProblems({ root, env, home, command });
    if (unsafe.length > 0) throw new Stop('unsafe', unsafe.join('\n'));

    const current = snapshot(step);
    // A retry may find that an earlier attempt did the work, so it is measured from the first one. A
    // verification or a review always has to be a new one.
    const before = step === 'verify' || step === 'review' ? current : (state.before ?? current);
    state.before = before;
    save();
    const isReview = limits.mode === 'review';
    const round = rounds(before.ticket, isReview ? 'Review' : 'Verification').length + 1;
    const n = readLog(before.ticket).length + state.attempts.length + 1;
    log(`${id}: ${step} starts (attempt ${counted.length + 1} of ${MAX_ATTEMPTS})`);
    const outcome = await runClaude({
      command,
      args: claudeArgs({
        prompt: promptFor(step, {
          entry,
          branch: before.branch,
          round,
          problems,
          lastFailure: state.attempts.findLast((a) => a.step === step)?.reason ?? '',
          inputDir: isReview ? writeReviewInput(round) : '',
        }),
        model: MODEL,
        mode: limits.mode,
        turns: limits.turns,
        budgetUsd: limits.budgetUsd,
        schema: isReview ? REVIEW_SCHEMA : undefined,
      }),
      cwd: root,
      env,
      runId: randomUUID(),
      minutes: Math.min(limits.minutes, minutesLeft),
      outputLeft: TICKET_LIMITS.output - output,
      cachedLeft: TICKET_LIMITS.cached - cached,
      logFile: join(workDir, `${String(n).padStart(2, '0')}-${step}.jsonl`),
      graceMs,
    });

    /** @type {Attempt} */
    const row = {
      step,
      result: 'failed',
      code: '',
      model: outcome.model,
      turns: outcome.turns,
      minutes: oneDecimal(outcome.ms / 60_000),
      output: outcome.usage.output,
      cached: outcome.usage.cached,
      cost: Math.round(outcome.usage.cost * 100) / 100,
      reason: outcome.detail,
      counts: !['usage-limit', 'interrupted', 'ticket-limit'].includes(outcome.kind),
    };
    const after = snapshot(step);
    row.code = after.code;
    /** @type {{ verdict: string, text: string } | null} */
    let review = null;
    let missing = [outcome.detail];
    if (outcome.kind === 'ok' && isReview) {
      const answer = reviewSection(outcome.structured, round);
      const moved = after.head !== before.head || after.dirty.join() !== before.dirty.join();
      missing = 'problem' in answer ? [answer.problem] : moved ? ['the review changed files'] : [];
      if (!('problem' in answer)) review = answer;
    } else if (outcome.kind === 'ok') {
      missing = missingWork(step, after, before, id);
    }
    if (outcome.kind !== 'ok' || missing.length > 0) {
      row.reason = missing.join('; ');
      state.attempts.push(row);
      save();
      log(`${id}: ${step} did not finish: ${row.reason}`);
    }
    state.told = '';
    save();

    // Whatever else happened: a forbidden change ends the run, it is not repaired by a retry.
    checkPaths();
    if (outcome.kind === 'interrupted') throw new Stop('interrupted', row.reason, { quiet: true });
    if (outcome.kind === 'unsafe') throw new Stop('unsafe', row.reason);
    if (outcome.kind === 'ticket-limit') throw new Stop('ticket-limit', row.reason);
    if (outcome.kind === 'usage-limit') {
      const reset = outcome.resetsAt ? `, resets at ${outcome.resetsAt.toISOString()}` : '';
      throw new Stop('usage-limit', `the plan's usage limit${reset}: ${row.reason}`);
    }
    if (outcome.kind === 'api-error') await sleep(API_PAUSE_MS);
    if (missing.length === 0) finishStep(step, row, before.code, review);
  };

  const startHash = driverHash(root);
  const releaseLock = takeLock(join(root, '.factory'));
  try {
    checkout();
    for (;;) {
      const code = repo.codeId();
      const next = nextStep({ text: ticket(), entry, code, paths: repo.changedPaths() });
      if ('stop' in next) {
        if (next.stop !== 'rounds') {
          throw new Stop(/** @type {keyof typeof EXIT} */ (next.stop), next.reason);
        }
        const status = `BLOCKED: ${next.reason}`;
        const board = setBoardStatus(repo.read(BOARD) ?? '', id, status);
        record(setField(ticket(), 'Status', status), 'blocked', { [BOARD]: board });
        throw new Stop('blocked', status);
      }
      // The status in the ticket may be ahead: a step can write it and still not count.
      const open = state.attempts.at(-1)?.step ?? 'fix-ci';
      const wanted = open === 'fix-ci' ? next.step : open;
      const { step, problems } =
        wanted === 'finish' ? await finish() : { step: wanted, problems: '' };
      await attempt(step, problems);
    }
  } catch (error) {
    if (error instanceof Stop && !error.quiet) {
      const reason = error.message.replace(/^BLOCKED: /, '');
      const message =
        error.slack ?? `:no_entry: ${id} BLOCKED: ${reason.slice(0, 300)}\n${ticketPath}`;
      // Once per state: a second run that finds the same state says nothing.
      if (state.told !== message) {
        try {
          await deps.post(message);
          state.told = message;
          save();
        } catch (failure) {
          log(`no Slack message: ${failure instanceof Error ? failure.message : String(failure)}`);
        }
      }
    }
    throw error;
  } finally {
    releaseLock();
  }
}

/**
 * @param {string[]} argv
 * @param {Deps} deps
 * @returns {Promise<number>} the exit code
 */
export async function run(argv, deps) {
  const [id = '', flag, ...rest] = argv;
  if (!/^T-\w+\.\d+$/.test(id) || (flag !== undefined && flag !== '--retry') || rest.length > 0) {
    deps.log('usage: node scripts/factory/run.mjs T-x.y [--retry]');
    return 1;
  }
  try {
    return await drive(id, flag === '--retry', deps);
  } catch (error) {
    if (!(error instanceof Stop)) throw error;
    deps.log(`${id}: ${error.code}: ${error.message}`);
    return EXIT[error.code];
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const root = resolve(import.meta.dirname, '../..');
  process.exitCode = await run(process.argv.slice(2), {
    root,
    home: homedir(),
    env: process.env,
    command: ['claude'],
    repo: createRepo(root),
    sleep: delay,
    now: Date.now,
    log: (line) => process.stdout.write(`${new Date().toISOString().slice(11, 19)} ${line}\n`),
    post: (message) => postMessage({ dir: IDENTITY_DIR, message }),
  });
}

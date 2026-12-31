// Takes one ticket from `todo` to `waiting-for-human-merge`: each step is a headless Claude process with
// a fresh context, and this script decides what runs next and whether a step is really finished.
//
//   node scripts/factory/run.mjs T-x.y            start, or go on where the last run stopped
//   node scripts/factory/run.mjs T-x.y --retry    also after all attempts of a step are used up. Uncommitted
//                                                 files and changes in the ticket file are taken as right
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
//   17  the ticket has used up its tokens or its time; go on by hand with the run-ticket skill
//   18  the driver may not run this ticket
//   19  a safety check failed, or the branch changes files that the ticket may not change
//   20  a status that the driver does not know
//   21  CI is red after two fixes, or does not finish
//   22  the checkout is not ready: another run, uncommitted work, a merge conflict, a broken state file
//   23  git or GitHub did not answer, or refused; the same command goes on
//  130  stopped with Ctrl+C or a signal
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { IDENTITY_DIR } from '../agent/github-app.mjs';
import { postMessage } from '../agent/slack.mjs';
import { claudeArgs, runClaude, stopLeftovers } from './claude.mjs';
import { driverHash, safetyProblems } from './preflight.mjs';
import { createRepo, RemoteError } from './repo.mjs';
import {
  decidingChanges,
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
  hasOwnSecondReview,
  isHighRisk,
  newTicket,
  nextStep,
  readLog,
  refusal,
  roadmapEntry,
  rounds,
  saysHighRisk,
  secondReviewLine,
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
  remote: 23,
  interrupted: 130,
};

const MODEL = 'claude-opus-5-6';
/** The first try and two retries. */
const MAX_ATTEMPTS = 3;
const MAX_CI_FIXES = 2;
const API_PAUSE_MS = 5 * 60_000;
const CI_POLL_MS = 30_000;
/** `checks` may end after 30 minutes (the time limits in ci.yml), and may have to wait for a runner. */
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
 * @typedef {{ step: string, runId: string, output: number, cached: number, ms: number }} Running
 * @typedef {{ attempts: Attempt[], running: Running | null, step: string, before: Snapshot | null, problems: string, dirty: Record<string, string>, recorded: string, told: string }} State
 *   `attempts`: of the step that is not finished yet, so they are not in the ticket's table;
 *   `running`: the attempt that is going on, for the case that the driver dies; `before`: the ticket
 *   before the first attempt of `step`; `problems`: what `fix-ci` has to fix; `dirty`: the files that
 *   the last attempt left uncommitted; `recorded`: the ticket file that is being committed; `told`: the last Slack message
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

/**
 * When a process started, or ''. A process id is used again after a restart of the sandbox; together
 * with this it is unique.
 * @param {number} pid
 */
function startOf(pid) {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    return stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19] ?? '';
  } catch {
    return '';
  }
}

/** One run at a time in this checkout. @param {string} dir */
function takeLock(dir) {
  const path = join(dir, 'lock');
  for (const last of [false, true]) {
    try {
      writeFileSync(path, `${process.pid} ${startOf(process.pid)}`, { flag: 'wx' });
      return () => rmSync(path, { force: true });
    } catch (error) {
      if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'EEXIST') throw error;
      const [pid = '', start = ''] = readFileSync(path, 'utf8').split(' ');
      if (last || (start !== '' && startOf(Number(pid)) === start)) {
        throw new Stop('checkout', `another run is going on (process ${pid})`, { quiet: true });
      }
      rmSync(path, { force: true }); // left by a run that was killed
    }
  }
  throw new Error('unreachable');
}

/** @param {number} value */
const oneDecimal = (value) => Math.round(value * 10) / 10;

/**
 * @param {string} id
 * @param {boolean} retry
 * @param {Deps} deps
 * @returns {Promise<never>} it always ends with a Stop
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
  let state = {
    ...{ attempts: [], running: null, step: '', before: null },
    ...{ problems: '', dirty: {}, recorded: '', told: '' },
  };
  /** In one move: a driver that is killed here must not leave half a file. */
  const save = () => {
    writeFileSync(`${statePath}.new`, JSON.stringify(state, null, 2));
    renameSync(`${statePath}.new`, statePath);
  };
  let branch = '';

  const loadState = async () => {
    if (existsSync(statePath)) {
      try {
        state = JSON.parse(readFileSync(statePath, 'utf8'));
      } catch {
        const hint = 'look at the last log next to it and at the branch, then delete it';
        throw new Stop('checkout', `${statePath} cannot be read: ${hint}`, { quiet: true });
      }
    }
    if (state.running) {
      // The driver died. Its step may still be at work, and what it wrote was never checked.
      const { step, runId, output, cached, ms } = state.running;
      await stopLeftovers(runId, graceMs);
      const reason = 'the driver ended before it could check the step';
      const numbers = { turns: 0, minutes: oneDecimal(ms / 60_000), output, cached, cost: 0 };
      const row = { step, result: 'failed', code: '', model: MODEL, ...numbers };
      state.attempts.push({ ...row, reason, counts: false });
      state.running = null;
      state.dirty = {};
    }
    if (retry) for (const attempt of state.attempts) attempt.counts = false;
    save();
  };

  /** The ticket file, which must exist from here on. */
  const ticket = () => repo.read(ticketPath) ?? '';
  /** @param {string} text @param {string} message @param {Record<string, string>} [more] other files */
  const record = (text, message, more = {}) => {
    const files = { [ticketPath]: text, ...more };
    for (const [path, content] of Object.entries(files)) writeFileSync(join(root, path), content);
    repo.commit(Object.keys(files), `docs(${id}): ${message}`);
  };

  const forgetStep = () => {
    const nothing = { attempts: [], step: '', before: null, problems: '', dirty: {}, recorded: '' };
    Object.assign(state, nothing);
  };

  /** Stops when there are files that the last attempt did not leave like this. @param {boolean} quiet */
  const checkFiles = (quiet) => {
    const foreign = Object.entries(repo.dirtyFiles())
      .filter(([path, hash]) => state.dirty[path] !== hash)
      .map(([path]) => path);
    if (foreign.length === 0) return;
    const hint = state.attempts.length > 0 ? '. If all of it belongs to the step: --retry' : '';
    const files = foreign.slice(0, 5).join(', ');
    throw new Stop('checkout', `there is uncommitted work: ${files}${hint}`, { quiet });
  };

  /** Takes over what the human pushed: a commit, or a line in the ticket file. */
  const mergeOwnBranch = () => {
    if (repo.dirty().length === 0 && !repo.updateFrom('branch')) {
      throw new Stop('checkout', 'the branch on GitHub does not merge into the local one');
    }
  };

  const checkout = () => {
    const branches = repo.ticketBranches(id).filter((name) => !name.startsWith('test/'));
    if (branches.length > 1) {
      throw new Stop('checkout', `more than one branch: ${branches.join(', ')}`, { quiet: true });
    }
    const [existing] = branches;
    const here = existing === repo.branch();
    if (here && state.recorded !== '' && state.recorded === repo.read(ticketPath)) {
      // The driver died between writing the ticket and its commit, or right after it.
      if (repo.dirty().join() === ticketPath)
        repo.commit([ticketPath], `docs(${id}): record a step`);
    }
    if (!here) state.dirty = {};
    else if (retry && state.attempts.length > 0) state.dirty = repo.dirtyFiles();
    checkFiles(true);
    branch = existing ?? branchName(entry);
    if (!here) repo.switchTo(branch, existing === undefined);
    mergeOwnBranch();
    const table = JSON.stringify(readLog(ticket()));
    const isRecorded = state.recorded !== '' && JSON.stringify(readLog(state.recorded)) === table;
    if (isRecorded && repo.dirty().length === 0) {
      forgetStep(); // the step was finished
    } else if (retry && state.before) {
      // The human has looked at the ticket, and may have settled the second review in it.
      Object.assign(state.before, { log: table, secondReview: secondReviewLine(ticket()) });
      if (state.step === 'polish') state.before.ticket = ticket();
    }
    save();
    if (repo.read(ticketPath) === null) {
      const template = repo.onMain('docs/templates/ticket.md') ?? '';
      record(newTicket(template, entry, branch), 'start the ticket');
      repo.push(branch);
    }
  };

  /** A step may have left another branch checked out. */
  const backToBranch = () => {
    if (repo.branch() === branch) return;
    if (repo.dirty().length > 0) {
      const where = `${repo.branch()} is checked out instead of ${branch}`;
      throw new Stop('checkout', `${where}, with uncommitted files`);
    }
    repo.switchTo(branch);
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
      commits: repo.commits(),
      branch: repo.branch(),
      code: repo.codeId(),
      dirty: repo.dirty(),
      pushed: repo.pushed(),
      log: JSON.stringify(readLog(text)),
      secondReview: secondReviewLine(text),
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
    if (!repo.pushed()) repo.push(branch);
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
    const fixes = readLog(ticket()).filter((r) => r.step === 'fix-ci' && r.result === 'done');
    if (fixes.length >= MAX_CI_FIXES) {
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
   * Writes the ticket with the row of a step that is over, and the attempts before it.
   * @param {string} step @param {string} text @param {LogRow} row
   */
  const recordStep = (step, text, row) => {
    const rows = [...state.attempts, row];
    const recorded = appendLog(text, rows);
    // Every later decision reads this table.
    if (readLog(recorded).length !== readLog(text).length + rows.length) {
      throw new Error(`the driver's table in ${ticketPath} cannot be read back`);
    }
    state.recorded = recorded;
    save();
    record(recorded, `record the step ${step}`);
    forgetStep();
    save();
    repo.push(branch); // last: when it fails, the step is recorded and the next run pushes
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
      else if (!isHighRisk(repo.changedPaths()) && !saysHighRisk(text)) {
        text = text.replace(/^(- Second review.*?:)[ \t]*$/m, '$1 not needed');
      }
    } else if (['fix-ci', 'polish'].includes(step) && row.code !== oldCode) {
      text = setField(text, 'Status', 'verifying'); // the PASS and the APPROVE were for other code
    }
    recordStep(step, text, row);
    log(`${id}: ${step} finished: ${row.result}`);
  };

  /**
   * The polish is optional: when it cannot finish or should not start, the approved ticket goes on
   * without it, and the open findings become follow-ups. Code that a failed one changed is verified
   * and reviewed as always.
   * @param {number} failed how many attempts counted
   * @returns {boolean} false: go on as with every other step
   */
  const skipPolish = (failed) => {
    if (repo.dirty().length > 0) return false; // the driver throws nothing away
    const { output, cached, minutes } = used();
    const { output: maxOutput, cached: maxCached, minutes: maxMinutes } = TICKET_LIMITS;
    // After it come a verification and a review.
    const large = output >= maxOutput / 2 || cached >= maxCached / 2 || minutes >= maxMinutes / 2;
    const reason =
      (failed >= MAX_ATTEMPTS && `it failed ${failed} times`) ||
      (large && 'the ticket has used half of its limits') ||
      (hasOwnSecondReview(ticket()) && 'the second review is recorded already');
    if (!reason) return false;
    const nothing = { turns: 0, minutes: 0, output: 0, cached: 0, cost: 0 };
    const row = { step: 'polish', result: 'skipped', code: '', model: MODEL, ...nothing };
    recordStep('polish', ticket(), row);
    log(`${id}: polish skipped: ${reason}`);
    return true;
  };

  /**
   * After a polish that did not finish: its changes of the parts that decide are undone at once. So
   * whatever differs later was written by the human.
   * @param {string} text the ticket before the attempt
   */
  const undoPolish = (text) => {
    if (decidingChanges(ticket(), text).length === 0) return;
    writeFileSync(join(root, ticketPath), text);
    if (repo.dirty().includes(ticketPath)) {
      repo.commit([ticketPath], `docs(${id}): undo what a failed polish wrote`);
    }
    state.dirty = repo.dirtyFiles();
    save();
    repo.push(branch);
  };

  /** Stops when somebody changed the ticket while a polish is open, until they say it is right. */
  const checkPolish = () => {
    if (state.step !== 'polish' || !state.before) return;
    const changes = decidingChanges(ticket(), state.before.ticket);
    if (changes.length === 0) return;
    const what = changes.join(' and ');
    throw new Stop(
      'checkout',
      `${what} changed while the polish was open. If it is right: --retry`,
    );
  };

  /** @param {string} step @param {string} problems */
  const attempt = async (step, problems) => {
    const limits = STEPS[step];
    if (!limits) throw new Error(`unknown step ${step}`);
    const counted = state.attempts.filter((a) => a.step === step && a.counts);
    if (step === 'polish') {
      checkPolish();
      if (skipPolish(counted.length)) return;
    }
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

    if (repo.dirty().length === 0) {
      if (!repo.updateFrom('main')) {
        throw new Stop('checkout', 'main does not merge into the branch');
      }
      if (!repo.pushed()) repo.push(branch);
    }
    checkPaths();
    if (driverHash(root) !== startHash) {
      throw new Stop('unsafe', 'the driver itself has changed: start it again', { quiet: true });
    }
    const unsafe = safetyProblems({ root, env, home, command });
    if (unsafe.length > 0) throw new Stop('unsafe', unsafe.join('\n'));

    const current = snapshot(step);
    // A retry may find that an earlier attempt did the work, so it is measured from the first one. A
    // verification or a review always has to be a new one, but what no step may touch still has to be
    // as it was before the first.
    const first = (state.step === step && state.before) || current;
    const before =
      step === 'verify' || step === 'review'
        ? { ...current, log: first.log, secondReview: first.secondReview }
        : first;
    const runId = randomUUID();
    Object.assign(state, { step, before: first, problems, recorded: '' });
    state.running = { step, runId, output: 0, cached: 0, ms: 0 };
    save();
    const started = deps.now();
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
      runId,
      minutes: Math.min(limits.minutes, minutesLeft),
      outputLeft: TICKET_LIMITS.output - output,
      cachedLeft: TICKET_LIMITS.cached - cached,
      logFile: join(workDir, `${String(n).padStart(2, '0')}-${step}.jsonl`),
      graceMs,
      onEvent({ type }, usage) {
        if (type !== 'assistant' && type !== 'user') return;
        const { output, cached } = usage;
        state.running = { step, runId, output, cached, ms: deps.now() - started };
        save();
      },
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
      reason: outcome.detail || 'the driver could not check the step',
      counts: false,
    };
    // Saved before the checks: they ask GitHub, which may not answer.
    const earlier = state.attempts;
    Object.assign(state, { running: null, attempts: [...earlier, row], told: '' });
    state.dirty = repo.dirtyFiles();
    save();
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
      row.counts = !['usage-limit', 'interrupted', 'ticket-limit'].includes(outcome.kind);
      log(`${id}: ${step} did not finish: ${row.reason}`);
    } else {
      state.attempts = earlier;
    }
    save();
    if (step === 'polish' && missing.length > 0) undoPolish(current.ticket);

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

  /**
   * What comes next. A step can write a status and still not count, so an open step goes first,
   * whatever the ticket says. Only a step that asks for the human is believed.
   */
  const decide = () => {
    const code = repo.codeId();
    const paths = repo.changedPaths();
    /** @param {string} text */
    const from = (text) => nextStep({ text, entry, code, paths });
    const next = from(ticket());
    const open = state.attempts.at(-1)?.step;
    if (!open || ('stop' in next && ['blocked', 'human-code'].includes(next.stop))) return next;
    // An attempt to ship may have changed the code, or `main` did. Then its PASS and APPROVE are gone.
    const ownTable = JSON.stringify(readLog(ticket())) === state.before?.log;
    if (open === 'ship' && ownTable) return from(setField(ticket(), 'Status', 'in-review'));
    // The human sent the ticket back while a polish was open, and said with --retry that it is right.
    const status = field(ticket(), 'Status');
    if (open === 'polish' && status !== 'in-review') {
      if (field(state.before?.ticket ?? '', 'Status') === status) return next;
    }
    // CI may be green by now without a fix: a broken runner, or `main` was the cause.
    if (open === 'fix-ci' && ownTable && repo.dirty().length === 0) {
      return from(setField(ticket(), 'Status', 'shipped'));
    }
    return { step: open };
  };

  const startHash = driverHash(root);
  const releaseLock = takeLock(join(root, '.factory'));
  try {
    await loadState();
    checkout();
    for (;;) {
      checkFiles(false);
      backToBranch();
      repo.fetch();
      // `main` is merged only before a step: a finished PR would lose its approval.
      mergeOwnBranch();
      const next = decide();
      if ('stop' in next) {
        if (next.stop !== 'rounds') {
          throw new Stop(/** @type {keyof typeof EXIT} */ (next.stop), next.reason);
        }
        const status = `BLOCKED: ${next.reason}`;
        const board = setBoardStatus(repo.read(BOARD) ?? '', id, status);
        record(setField(ticket(), 'Status', status), 'blocked', { [BOARD]: board });
        repo.push(branch);
        throw new Stop('blocked', status);
      }
      const { step, problems } =
        next.step === 'finish'
          ? await finish()
          : { step: next.step, problems: next.step === state.step ? state.problems : '' };
      checkFiles(false); // the wait for CI can be long
      await attempt(step, problems);
    }
  } catch (caught) {
    const isRemote = caught instanceof RemoteError;
    const error = isRemote ? new Stop('remote', caught.message) : caught;
    if (!(error instanceof Stop && error.quiet)) {
      const text = error instanceof Error ? error.message : String(error);
      const reason = text.replace(/^BLOCKED: /, '').slice(0, 300);
      const message =
        (error instanceof Stop && error.slack) ||
        `:no_entry: ${id} BLOCKED: ${reason}\n${ticketPath}`;
      // Once per state: a second run that finds the same state says nothing. A failed call says
      // nothing about the state.
      if (state.told !== message || isRemote) {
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
    if (error instanceof RemoteError) {
      deps.log(`${id}: remote: ${error.message}`);
      return EXIT.remote;
    }
    if (!(error instanceof Stop)) throw error;
    deps.log(`${id}: ${error.code}: ${error.message}`);
    return EXIT[error.code];
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const root = resolve(import.meta.dirname, '../..');
  // A closed terminal takes the output away. The driver still has to stop its step.
  process.stdout.on('error', () => {});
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

// The ledger of the Motion spike: which paid requests were sent, and whether one more may be sent.
//
// A request is written here with its highest possible price BEFORE it is sent, and it stays counted
// whatever comes back. So a crash, a lost answer or a failure can only make the ledger too high.
// When something is unclear (a damaged file, a request without an answer) the ledger refuses.
import { randomUUID } from 'node:crypto';
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';

import { CAP, formatUsd, MAX_PORTRAITS, MAX_REPEATS, modelOf, usd } from './models.mjs';

/**
 * - `reserved`: written, and perhaps sent. Nobody knows if fal has it.
 * - `submitted`: fal has it and gave us its id; the result is not stored yet.
 * - `done`, `failed`: finished.
 * @typedef {'reserved' | 'submitted' | 'done' | 'failed'} State
 * @typedef {{
 *   id: number, kind: 'clip' | 'portrait', photo: string, model: string, repeat: boolean,
 *   ceiling: number, state: State, reservedAt: string, acknowledged?: boolean,
 *   requestId?: string, statusUrl?: string, responseUrl?: string, submittedAt?: string,
 *   finishedAt?: string, seconds?: number, billableUnits?: string, estimate?: number,
 *   estimateFrom?: 'fal' | 'list', billed?: number, fileUrl?: string, file?: string, error?: string,
 * }} Entry
 * What the human read on the fal dashboard. `spent` and `counted` are from the last amount that was
 * plausible, `clips` are the clips that were done then. `overrun`: a later amount was too high.
 * @typedef {{ spent: number, counted: number, clips: number[], overrun?: boolean, final?: boolean }} Dashboard
 * @typedef {{ version: 1, entries: Entry[], dashboard?: Dashboard }} Ledger
 */

const STATES = new Set(['reserved', 'submitted', 'done', 'failed']);

const isAmount = (/** @type {unknown} */ value) =>
  Number.isSafeInteger(value) && Number(value) >= 0;

/**
 * @param {unknown} data
 * @returns {data is Ledger}
 */
function isLedger(data) {
  if (typeof data !== 'object' || data === null) return false;
  const { version, entries, dashboard } = /** @type {Partial<Ledger>} */ (data);
  if (version !== 1 || !Array.isArray(entries)) return false;
  if (
    dashboard !== undefined &&
    !(isAmount(dashboard?.spent) && isAmount(dashboard?.counted) && Array.isArray(dashboard?.clips))
  ) {
    return false;
  }
  return entries.every(
    (entry, index) =>
      entry?.id === index + 1 &&
      isAmount(entry.ceiling) &&
      entry.ceiling > 0 &&
      STATES.has(entry.state) &&
      (entry.kind === 'clip' || entry.kind === 'portrait') &&
      typeof entry.photo === 'string' &&
      typeof entry.model === 'string',
  );
}

/** @param {string} path */
export function readLedger(path) {
  // A missing file is not an empty ledger: money may have been spent before it was lost.
  if (!existsSync(path))
    throw new Error(
      `no ledger at ${path}. "init" creates it, but only if nothing was ever sent: a new ledger forgets what was spent`,
    );
  let data;
  try {
    data = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    data = undefined;
  }
  if (!isLedger(data)) {
    throw new Error(`the ledger ${path} is damaged: compare it with the fal dashboard by hand`);
  }
  return data;
}

/**
 * Replaces the file in one step, so that a crash leaves the old or the new ledger, never half of one.
 * @param {string} path
 * @param {Ledger} ledger
 */
export function writeLedger(path, ledger) {
  const next = `${path}.next`;
  const file = openSync(next, 'w', 0o600);
  try {
    writeFileSync(file, `${JSON.stringify(ledger, null, 2)}\n`); // all of it, or it throws
    fsyncSync(file);
  } finally {
    closeSync(file);
  }
  renameSync(next, path);
  // Windows cannot open a folder. Elsewhere this makes the rename survive a power cut.
  if (process.platform === 'win32') return;
  const folder = openSync(dirname(path), 'r');
  try {
    fsyncSync(folder);
  } finally {
    closeSync(folder);
  }
}

/** @param {string} path */
export function createLedger(path) {
  if (existsSync(path)) throw new Error(`${path} exists already: it is never started again`);
  const traces = [`${path}.lock`, `${path}.next`].filter((file) => existsSync(file));
  for (const folder of ['clips', 'photos'].map((name) => join(dirname(path), name))) {
    // Files of paid requests end with the number of the request.
    if (existsSync(folder)) traces.push(...readdirSync(folder).filter((f) => /-\d+\.\w+$/.test(f)));
  }
  if (traces.length > 0) {
    throw new Error(`something was sent before (${traces[0]}): find the old ledger instead`);
  }
  mkdirSync(dirname(path), { recursive: true });
  writeLedger(path, { version: 1, entries: [] });
}

/**
 * Runs `work` while no other process can use the ledger: two at once could both see room for one clip.
 * @template T
 * @param {string} path
 * @param {() => Promise<T>} work
 */
export async function withLock(path, work) {
  const lock = `${path}.lock`;
  const owner = `process ${process.pid}, ${randomUUID()}\n`;
  try {
    writeFileSync(lock, owner, { flag: 'wx' });
  } catch {
    throw new Error(`${lock} exists: the process named in it is at work, or it died. Check first`);
  }
  try {
    return await work();
  } finally {
    // Somebody may have deleted it, and the next run has its own.
    if (existsSync(lock) && readFileSync(lock, 'utf8') === owner) rmSync(lock);
  }
}

/** @param {Ledger} ledger */
export const total = (ledger) => ledger.entries.reduce((sum, entry) => sum + entry.ceiling, 0);

/**
 * What fal billed: units times the base price. Undefined when the units are missing or make no sense.
 * @param {Pick<Entry, 'kind' | 'photo' | 'model' | 'repeat' | 'billableUnits'>} entry
 */
export function billedOf(entry) {
  const units = Number(entry.billableUnits);
  if (!Number.isFinite(units) || units <= 0) return undefined;
  return usd(units * modelOf(entry).unitPrice);
}

/** fal has made it, so it has a bill, also when the file could not be downloaded yet. */
const isMade = (/** @type {Entry} */ { state, fileUrl }) => state === 'done' || Boolean(fileUrl);

/**
 * What is wrong with the bill of a clip, or undefined.
 * @param {Entry} entry
 */
function billProblem(entry) {
  const { id, ceiling, estimate = 0, acknowledged } = entry;
  const billed = billedOf(entry);
  // For good: the ledger has counted too little.
  if (billed !== undefined && billed > ceiling) {
    return `fal billed ${formatUsd(billed, 4)} for request ${id}, more than the ${formatUsd(ceiling, 4)} that was counted`;
  }
  if (!isMade(entry) || acknowledged) return undefined;
  if (billed === undefined) {
    return `fal did not say what it billed for request ${id}: look at the dashboard, then "acknowledge ${id}"`;
  }
  // Then the units may not mean what they are taken for, and the bill proves nothing.
  if (billed < estimate * 0.9) {
    return `fal billed only ${formatUsd(billed, 4)} for request ${id}, expected ${formatUsd(estimate, 4)}: look at the dashboard, then "acknowledge ${id}"`;
  }
  return undefined;
}

/**
 * Why this job must not be sent now, or undefined.
 * @param {Ledger} ledger
 * @param {import('./models.mjs').Job} job
 * @returns {string | undefined}
 */
export function refusal(ledger, job) {
  const { entries, dashboard } = ledger;
  const unknown = entries.find((entry) => entry.state === 'reserved' && !entry.acknowledged);
  if (unknown) {
    return `request ${unknown.id} got no answer: look for it in the fal dashboard, then "acknowledge ${unknown.id}"`;
  }
  // Before the question about open requests, so that nobody acknowledges a bill without having seen it.
  const clips = entries.filter((entry) => entry.kind === 'clip');
  const problem = clips.map(billProblem).find(Boolean);
  if (problem) return problem;

  const open = entries.find((entry) => entry.state === 'submitted' && !entry.acknowledged);
  if (open) return `request ${open.id} is not finished: "resume" asks for its result`;

  const lastTwo = entries.slice(-2);
  if (
    lastTwo.length === 2 &&
    lastTwo.every((entry) => entry.state !== 'done' && !entry.acknowledged)
  ) {
    return `two failures in a row: find the cause, then "acknowledge ${lastTwo[1]?.id}"`;
  }

  if (dashboard?.overrun) {
    return 'the fal dashboard showed more than the ledger had counted: the prices here are wrong';
  }
  // The first clip of each model is looked at alone, so that no price hides behind another one.
  const unchecked = clips.find(
    (entry) =>
      isMade(entry) &&
      !dashboard?.clips.includes(entry.id) &&
      !clips.some((other) => other.id < entry.id && other.model === entry.model && isMade(other)),
  );
  if (job.kind === 'clip' && unchecked) {
    return `compare the dashboard of fal with request ${unchecked.id}, then "checked <dollars>"`;
  }

  if (job.kind === 'portrait') {
    if (entries.length - clips.length >= MAX_PORTRAITS) return 'no portraits left';
  } else {
    const before = clips.some((entry) => entry.photo === job.photo && entry.model === job.model);
    if (before && !job.repeat) return 'this clip was requested before: it needs --repeat';
    if (!before && job.repeat) return 'nothing to repeat: this clip was never requested';
    if (job.repeat && clips.filter((entry) => entry.repeat).length >= MAX_REPEATS) {
      return 'no repeats left';
    }
  }

  const after = total(ledger) + modelOf(job).ceiling;
  if (after > CAP) return `it would bring the total to ${formatUsd(after)}, over ${formatUsd(CAP)}`;
  return undefined;
}

/**
 * Counts the job and stores it. Only after this may it be sent.
 * @param {string} path
 * @param {import('./models.mjs').Job} job
 * @param {{ now: Date, estimate: number, estimateFrom?: Entry['estimateFrom'] }} facts
 * @returns {Entry}
 */
export function reserve(path, job, { now, estimate, estimateFrom = 'fal' }) {
  const ledger = readLedger(path);
  const reason = refusal(ledger, job);
  if (reason) throw new Error(`refused: ${reason}`);
  /** @type {Entry} */
  const entry = {
    id: ledger.entries.length + 1,
    ...job,
    ceiling: modelOf(job).ceiling,
    state: 'reserved',
    reservedAt: now.toISOString(),
    estimate,
    estimateFrom,
  };
  writeLedger(path, { ...ledger, entries: [...ledger.entries, entry] });
  // The disk must really have it: this is the last moment before money is spent.
  if (total(readLedger(path)) !== total(ledger) + entry.ceiling) {
    throw new Error('the ledger was not stored: nothing was sent');
  }
  return entry;
}

/**
 * Adds facts to an entry. Its price cannot be changed.
 * @param {string} path
 * @param {number} id
 * @param {Partial<Omit<Entry, 'id' | 'ceiling'>>} facts
 */
export function update(path, id, facts) {
  const ledger = readLedger(path);
  if (!ledger.entries.some((entry) => entry.id === id)) throw new Error(`no request ${id}`);
  writeLedger(path, {
    ...ledger,
    entries: ledger.entries.map((entry) =>
      entry.id === id ? { ...entry, ...facts, id, ceiling: entry.ceiling } : entry,
    ),
  });
}

/**
 * Stores what the human read on the fal dashboard. It must fit what was sent since the last time.
 * @param {string} path
 * @param {number} spent
 * @param {{ final?: boolean }} [options] `final`: the human confirms that a low amount is the last word.
 */
export function recordDashboard(path, spent, { final = false } = {}) {
  if (!isAmount(spent)) throw new Error('the amount must be a number of dollars, such as 0.16');
  const ledger = readLedger(path);
  const done = ledger.entries.filter(isMade);
  const clips = done.filter(({ kind }) => kind === 'clip').map(({ id }) => id);
  if (clips.length === 0) throw new Error('there is no finished clip to check yet');

  const counted = total(ledger);
  const last = ledger.dashboard ?? { spent: 0, counted: 0, clips: [] };
  if (spent > counted || spent - last.spent > counted - last.counted) {
    // Kept next to the last good amount: a typo can be corrected, a real overrun cannot be repeated away.
    writeLedger(path, { ...ledger, dashboard: { ...last, overrun: true } });
    return { spent, counted, overrun: true };
  }
  // Less than the estimates usually means that the dashboard does not show the last requests yet.
  const expected = done.reduce((sum, { estimate = 0 }) => sum + estimate, 0);
  if (spent < expected * 0.9 && !final) {
    throw new Error(
      `fal announced ${formatUsd(expected)}: wait until the dashboard shows it, or add --final if this is the final bill`,
    );
  }
  writeLedger(path, { ...ledger, dashboard: { spent, counted, clips, ...(final && { final }) } });
  return { spent, counted, overrun: false };
}

// The ledger of the Motion spike: which paid requests were sent, and whether one more may be sent.
//
// A request is written here with its highest possible price BEFORE it is sent, and it stays counted
// whatever comes back. So a crash, a lost answer or a failure can only make the ledger too high.
// When something is unclear (a damaged file, a request without an answer) the ledger refuses.
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeSync,
} from 'node:fs';
import { dirname } from 'node:path';

import { CAP, formatUsd, MAX_PORTRAITS, MAX_REPEATS, modelOf } from './models.mjs';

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
 *   file?: string, error?: string,
 * }} Entry
 * @typedef {{ version: 1, entries: Entry[], dashboard?: { spent: number, counted: number } }} Ledger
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
  if (dashboard !== undefined && !(isAmount(dashboard?.spent) && isAmount(dashboard?.counted))) {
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
  if (!existsSync(path)) throw new Error(`no ledger at ${path}: "init" creates it, once`);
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
    writeSync(file, `${JSON.stringify(ledger, null, 2)}\n`);
    fsyncSync(file);
  } finally {
    closeSync(file);
  }
  renameSync(next, path);
}

/** @param {string} path */
export function createLedger(path) {
  if (existsSync(path)) throw new Error(`${path} exists already: it is never started again`);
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
  try {
    closeSync(openSync(lock, 'wx'));
  } catch {
    throw new Error(`${lock} exists: another run is at work, or one died. Check, then delete it`);
  }
  try {
    return await work();
  } finally {
    rmSync(lock, { force: true });
  }
}

/** @param {Ledger} ledger */
export const total = (ledger) => ledger.entries.reduce((sum, entry) => sum + entry.ceiling, 0);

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
  const open = entries.find((entry) => entry.state === 'submitted' && !entry.acknowledged);
  if (open) return `request ${open.id} is not finished: "resume" asks for its result`;

  const lastTwo = entries.slice(-2);
  if (
    lastTwo.length === 2 &&
    lastTwo.every((entry) => entry.state !== 'done' && !entry.acknowledged)
  ) {
    return `two failures in a row: find the cause, then "acknowledge ${lastTwo[1]?.id}"`;
  }

  if (dashboard && dashboard.spent > dashboard.counted) {
    return 'the fal dashboard showed more than the ledger had counted: the prices here are wrong';
  }
  const clips = entries.filter((entry) => entry.kind === 'clip');
  if (job.kind === 'clip' && clips.length > 0 && !dashboard) {
    return 'compare the first clip with the fal dashboard, then "checked <dollars>"';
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
 * @param {{ now: Date, estimate: number }} facts
 * @returns {Entry}
 */
export function reserve(path, job, { now, estimate }) {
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
  };
  writeLedger(path, { ...ledger, entries: [...ledger.entries, entry] });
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
 * Stores what the human read on the fal dashboard, next to what the ledger had counted then.
 * @param {string} path
 * @param {number} spent
 */
export function recordDashboard(path, spent) {
  if (!isAmount(spent)) throw new Error('the amount must be a number of dollars, such as 0.16');
  const ledger = readLedger(path);
  const counted = total(ledger);
  writeLedger(path, { ...ledger, dashboard: { spent, counted } });
  return { spent, counted };
}

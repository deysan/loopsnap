// The ledger of the live check: which paid requests were sent, and whether one more may be sent.
//
// A request is written here with its highest price BEFORE it is sent, and stays counted whatever comes
// back. So a crash or a lost answer can only make the ledger too high. When something is unclear, the
// ledger refuses. The same idea as in the spike (scripts/spike/motion/ledger.mjs), with fewer rules.
import { randomUUID } from 'node:crypto';
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname } from 'node:path';

import { z } from 'zod';

import { FAL_MODEL_IDS, FAL_MODELS, type FalModelId } from '../providers/fal-models.js';

export const LEDGER_NAME = 'ledger.json';

/** Money is counted in millionths of a dollar: whole numbers, so sums are exact. */
export const micros = (dollars: number) => Math.round(dollars * 1_000_000);
export const formatUsd = (amount: number) => `$${(amount / 1_000_000).toFixed(4)}`;

/** Over all runs. Decided by the human on 2026-12-29. */
export const LIMIT = micros(0.5);

const entrySchema = z.object({
  id: z.int().positive(),
  model: z.enum(FAL_MODEL_IDS),
  /**
   * - `reserved`: written, and perhaps sent. Nobody knows if fal has it.
   * - `submitted`: fal has it; the clip is not stored yet.
   * - `done`: the clip is stored, and its bill is plausible.
   * - `failed`: finished in another way. Still counted.
   * - `refused`: fal surely did not take it. The only state that is not counted.
   */
  state: z.enum(['reserved', 'submitted', 'done', 'failed', 'refused']),
  reserved: z.int().positive(),
  reservedAt: z.iso.datetime(),
  requestId: z.string().optional(),
  finishedAt: z.iso.datetime().optional(),
  billed: z.int().nonnegative().optional(),
  file: z.string().optional(),
  problem: z.string().optional(),
});

const ledgerSchema = z
  .object({ version: z.literal(1), entries: z.array(entrySchema) })
  .refine(({ entries }) => entries.every(({ id }, index) => id === index + 1));

export type Entry = z.infer<typeof entrySchema>;
export type Ledger = z.infer<typeof ledgerSchema>;

export function readLedger(path: string): Ledger {
  if (!existsSync(path)) {
    // A missing file is not an empty ledger when something was sent before.
    const traces = existsSync(dirname(path))
      ? readdirSync(dirname(path)).filter((name) => name !== `${LEDGER_NAME}.lock`)
      : [];
    if (traces.length === 0) return { version: 1, entries: [] };
    throw new Error(`the ledger is gone, but ${dirname(path)} is not empty: find it first`);
  }
  try {
    return ledgerSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
  } catch {
    throw new Error(`the ledger ${path} is damaged: compare it with the dashboard of fal by hand`);
  }
}

/** Replaces the file in one step, so a crash leaves the old or the new ledger, never half of one. */
function writeLedger(path: string, ledger: Ledger): void {
  const next = `${path}.next`;
  const file = openSync(next, 'w', 0o600);
  try {
    writeFileSync(file, `${JSON.stringify(ledger, null, 2)}\n`);
    fsyncSync(file);
  } finally {
    closeSync(file);
  }
  renameSync(next, path);
  // Makes the rename survive a power cut. Windows cannot open a folder.
  if (process.platform === 'win32') return;
  const folder = openSync(dirname(path), 'r');
  try {
    fsyncSync(folder);
  } finally {
    closeSync(folder);
  }
}

/** What all requests may have cost, at most. */
export const counted = ({ entries }: Ledger): number =>
  entries
    .filter(({ state }) => state !== 'refused')
    .reduce((sum, { reserved, billed = 0 }) => sum + Math.max(reserved, billed), 0);

/** Why a clip of this model must not be requested now, or undefined. */
export function refusal(ledger: Ledger, model: FalModelId): string | undefined {
  const { entries } = ledger;
  const unclear = entries.find(({ state }) => state === 'reserved');
  if (unclear) {
    return `request ${unclear.id} got no answer: look for it in the dashboard of fal`;
  }
  const open = entries.find(({ state }) => state === 'submitted');
  if (open) return `request ${open.id} is not finished: "resume" asks for its result`;
  const expensive = entries.find(({ reserved, billed = 0 }) => billed > reserved);
  if (expensive) return `request ${expensive.id} cost more than its highest price`;
  // It may have cost more than was reserved, so the total could be wrong.
  const unbilled = entries.find(({ state, billed }) => state !== 'refused' && billed === undefined);
  if (unbilled) {
    return `the bill of request ${unbilled.id} is unknown: look for it in the dashboard of fal`;
  }

  const hasH3 = entries.some((entry) => entry.model === 'h3-max-turbo' && entry.state === 'done');
  if (model !== 'h3-max-turbo' && !hasH3) return 'a good clip of H3 comes first, it is cheaper';

  const after = counted(ledger) + micros(FAL_MODELS[model].maxCostUsd);
  if (after > LIMIT) {
    return `it would bring the total to ${formatUsd(after)}, over ${formatUsd(LIMIT)}`;
  }
  return undefined;
}

/** Counts a request and stores it on the disk. Only after this may it be sent. */
export function reserve(path: string, model: FalModelId, now: Date): Entry {
  const ledger = readLedger(path);
  const reason = refusal(ledger, model);
  if (reason) throw new Error(`refused: ${reason}`);
  const entry: Entry = {
    id: ledger.entries.length + 1,
    model,
    state: 'reserved',
    reserved: micros(FAL_MODELS[model].maxCostUsd),
    reservedAt: now.toISOString(),
  };
  writeLedger(path, { ...ledger, entries: [...ledger.entries, entry] });
  // The last moment before money is spent: the file must really say it.
  if (counted(readLedger(path)) !== counted(ledger) + entry.reserved) {
    throw new Error('the ledger was not stored: nothing was sent');
  }
  return entry;
}

/** Adds facts to an entry. Its price cannot be changed. */
export function update(
  path: string,
  id: number,
  facts: Partial<Omit<Entry, 'id' | 'model' | 'reserved'>>,
): void {
  const ledger = readLedger(path);
  writeLedger(path, {
    ...ledger,
    entries: ledger.entries.map((entry) => (entry.id === id ? { ...entry, ...facts } : entry)),
  });
}

/** Runs `work` while no other process uses the ledger: two at once could both see room for one clip. */
export async function withLock<T>(path: string, work: () => Promise<T>): Promise<T> {
  const lock = `${path}.lock`;
  const owner = `process ${process.pid}, ${randomUUID()}\n`;
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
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

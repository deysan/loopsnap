// The Motion spike (T-B.1): makes the same loops with several providers and counts what they cost.
//
//   node scripts/spike/motion/run.mjs                     what it would send and cost; sends nothing
//   … init                                                creates the ledger, once
//   … run portrait|<photo>:<model>|all [--repeat] --spend sends paid requests, one after the other
//   … resume                                              fetches the result of a request that was sent
//   … checked <dollars> [--final]                         what the fal dashboard shows as spent
//   … attach <request> <id>                               gives a lost answer the id from the fal dashboard
//   … acknowledge <request>                               goes on after a lost answer or two failures
//
// Everything is stored in ~/motion-spike, outside git. The limits are in models.mjs and ledger.mjs.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { refuseInDriverStep } from '../../agent/driver-step.mjs';
import { IDENTITY_DIR } from '../../agent/github-app.mjs';
import {
  checkHosts,
  download,
  estimate,
  readKey,
  RequestFailed,
  requestUrls,
  submit,
  waitForResult,
} from './fal.mjs';
import {
  billedOf,
  createLedger,
  readLedger,
  recordDashboard,
  refusal,
  reserve,
  total,
  update,
  withLock,
} from './ledger.mjs';
import { ALL_CLIPS, CAP, formatUsd, modelOf, parseJob, PHOTOS, usd } from './models.mjs';

/**
 * @typedef {{
 *   dir: string, keyDir: string, fetch: typeof globalThis.fetch, log: (line: string) => void,
 *   sleep: (ms: number) => Promise<unknown>, now: () => number,
 * }} Context
 * @typedef {import('./models.mjs').Job} Job
 */

const ledgerPath = (/** @type {Context} */ { dir }) => join(dir, 'ledger.json');

/**
 * @param {Context} context
 * @param {Job} job
 */
function inputOf({ dir }, job) {
  if (job.kind === 'portrait') return modelOf(job).input('', '');
  const path = join(dir, 'photos', `${job.photo}.jpg`);
  if (!existsSync(path)) throw new Error(`no photo at ${path}`);
  // Inside the request instead of uploaded first, so that no copy stays on the CDN of fal.
  const image = `data:image/jpeg;base64,${readFileSync(path).toString('base64')}`;
  return modelOf(job).input(PHOTOS[job.photo] ?? '', image);
}

/**
 * @param {import('./ledger.mjs').Entry} entry
 * @param {string | undefined} billableUnits
 */
function billOf(entry, billableUnits) {
  const billed = billedOf({ ...entry, billableUnits });
  return { ...(billableUnits && { billableUnits }), ...(billed !== undefined && { billed }) };
}

/**
 * @param {import('./ledger.mjs').Entry} entry
 * @param {number | undefined} billed
 */
function describeBill({ ceiling }, billed) {
  if (billed === undefined) return 'fal DID NOT SAY what it billed';
  const warning = billed > ceiling ? ', MORE THAN COUNTED' : '';
  return `billed ${formatUsd(billed)}, counted ${formatUsd(ceiling)}${warning}`;
}

/**
 * Waits for a request that fal has, and stores its file.
 * @param {Context} context
 * @param {import('./ledger.mjs').Entry} entry
 * @param {string} key
 */
async function finish(context, entry, key) {
  const { dir, fetch, log, sleep, now } = context;
  const path = ledgerPath(context);
  let { fileUrl } = entry;
  try {
    if (!fileUrl) {
      const { statusUrl = '', responseUrl = '' } = entry;
      const options = { fetch, key, statusUrl, responseUrl, sleep, now };
      const { url, billableUnits } = await waitForResult(options);
      const end = now();
      const bill = billOf(entry, billableUnits);
      fileUrl = url;
      // Stored before the download: fal forgets the result after an hour, but keeps the file for a day.
      update(path, entry.id, {
        fileUrl,
        finishedAt: new Date(end).toISOString(),
        ...(entry.submittedAt && { seconds: (end - Date.parse(entry.submittedAt)) / 1000 }),
        ...bill,
        acknowledged: false, // that was about the open request, not about its bill
      });
      log(`request ${entry.id}: ${describeBill(entry, bill.billed)}`);
    }
    const bytes = await download(fetch, fileUrl);
    const [folder, extension] = entry.kind === 'portrait' ? ['photos', 'jpg'] : ['clips', 'mp4'];
    const file = join(folder, `${entry.photo}-${entry.model}-${entry.id}.${extension}`);
    mkdirSync(join(dir, folder), { recursive: true });
    writeFileSync(join(dir, file), bytes);
    update(path, entry.id, { state: 'done', file });
    log(`request ${entry.id}: ${file}`);
  } catch (error) {
    if (!(error instanceof RequestFailed)) throw error;
    const bill = billOf(entry, error.billableUnits);
    update(path, entry.id, {
      state: 'failed',
      error: error.message,
      finishedAt: new Date(now()).toISOString(),
      ...bill,
    });
    log(`request ${entry.id}: ${error.message}, ${describeBill(entry, bill.billed)}`);
  }
}

/**
 * One paid request, from the estimate to the stored file.
 * @param {Context} context
 * @param {Job} job
 * @param {string} key
 */
async function send(context, job, key) {
  const { fetch, now } = context;
  const path = ledgerPath(context);
  const reason = refusal(readLedger(path), job);
  if (reason) throw new Error(`refused: ${reason}`);
  const model = modelOf(job);
  const input = inputOf(context, job);
  const price = await estimate({ fetch, key, model, input });
  await checkHosts(fetch);

  const entry = reserve(path, job, { now: new Date(now()), ...price });
  let request;
  const submittedAt = new Date(now()).toISOString();
  try {
    request = await submit({ fetch, key, model, input });
  } catch (error) {
    if (!(error instanceof RequestFailed)) throw error;
    update(path, entry.id, { state: 'failed', error: error.message });
    context.log(`request ${entry.id}: ${error.message}`);
    return;
  }
  update(path, entry.id, { state: 'submitted', submittedAt, ...request });
  await finish(context, { ...entry, submittedAt, ...request }, key);
}

/** @param {Context} context */
async function resume(context) {
  const open = readLedger(ledgerPath(context)).entries.filter(({ state }) => state === 'submitted');
  if (open.length === 0) return;
  const key = readKey(context.keyDir);
  // One that never ends must not keep the others from their results.
  open.sort((a, b) => Number(a.acknowledged ?? false) - Number(b.acknowledged ?? false));
  const errors = [];
  for (const entry of open) {
    try {
      await finish(context, entry, key);
    } catch (error) {
      errors.push(`request ${entry.id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (errors.length > 0) throw new Error(errors.join('; '));
}

/** @param {Context} context */
function showPlan(context) {
  let planned = 0;
  for (const name of ['portrait', ...ALL_CLIPS]) {
    const { ceiling, endpoint } = modelOf(parseJob(name));
    planned += ceiling;
    context.log(`${name.padEnd(14)} at most ${formatUsd(ceiling)}  ${endpoint}`);
  }
  context.log(`all together at most ${formatUsd(planned)}; the script stops at ${formatUsd(CAP)}`);
  if (existsSync(ledgerPath(context))) {
    const ledger = readLedger(ledgerPath(context));
    context.log(`counted so far: ${formatUsd(total(ledger))} in ${ledger.entries.length} requests`);
  }
  context.log('nothing was sent');
}

/**
 * @param {string[]} args
 * @param {Context} context
 */
export async function main(args, context) {
  const flags = args.filter((arg) => arg.startsWith('--'));
  const [command = 'plan', value, falId, ...rest] = args.filter((arg) => !arg.startsWith('--'));
  const wrong = flags.find((flag) => !['--spend', '--repeat', '--final'].includes(flag));
  const extra = wrong ?? rest[0] ?? (command === 'attach' ? undefined : falId);
  if (extra !== undefined) throw new Error(`unknown argument ${extra}`);
  const path = ledgerPath(context);

  if (command === 'plan') return showPlan(context);
  if (command === 'init') return createLedger(path);

  await withLock(path, async () => {
    if (command === 'resume') return resume(context);
    if (command === 'checked') {
      if (!/^\d+(\.\d+)?$/.test(value ?? ''))
        throw new Error('checked needs dollars, such as 0.16');
      const final = flags.includes('--final');
      const { spent, counted, overrun } = recordDashboard(path, usd(Number(value)), { final });
      context.log(`dashboard ${formatUsd(spent)}, ledger ${formatUsd(counted)}`);
      if (overrun) throw new Error('fal took more than was counted: nothing more is sent');
      return;
    }
    if (command === 'attach') {
      const { entries } = readLedger(path);
      const entry = entries.find(({ id }) => id === Number(value));
      // Also when it has an id already: that one may be a typo.
      const isOpen = entry?.state === 'reserved' || entry?.state === 'submitted';
      if (!entry || !isOpen || entry.fileUrl) {
        throw new Error(`request ${value} is not waiting for an id`);
      }
      if (entries.some(({ requestId }) => requestId === falId)) {
        throw new Error('a request in the ledger has this id already');
      }
      update(path, entry.id, { state: 'submitted', ...requestUrls(modelOf(entry), falId ?? '') });
      context.log(`request ${entry.id} has its id: "resume" fetches the result`);
      return;
    }
    if (command === 'acknowledge') {
      const id = Number(value);
      update(path, id, { acknowledged: true });
      context.log(`request ${id} is acknowledged and stays counted`);
      return;
    }
    if (command !== 'run' || !value) throw new Error(`unknown command ${command}`);

    const repeat = flags.includes('--repeat');
    const jobs =
      value === 'all'
        ? ALL_CLIPS.map((name) => parseJob(name)).filter(
            (job) =>
              !readLedger(path).entries.some(
                ({ photo, model }) => photo === job.photo && model === job.model,
              ),
          )
        : [parseJob(value, repeat)];
    if (value === 'all' && repeat) throw new Error('--repeat takes one clip, not all');
    if (!flags.includes('--spend')) {
      for (const job of jobs) {
        context.log(
          `would send ${job.photo}:${job.model}, at most ${formatUsd(modelOf(job).ceiling)}`,
        );
      }
      context.log('nothing was sent: add --spend');
      return;
    }
    refuseInDriverStep('motion/run.mjs');
    const key = readKey(context.keyDir);
    for (const job of jobs) await send(context, job, key);
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    await main(process.argv.slice(2), {
      dir: join(homedir(), 'motion-spike'),
      keyDir: IDENTITY_DIR,
      fetch: globalThis.fetch,
      log: (line) => process.stdout.write(`${line}\n`),
      sleep: delay,
      now: Date.now,
    });
  } catch (error) {
    process.stderr.write(`motion: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}

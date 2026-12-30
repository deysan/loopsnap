import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { z } from 'zod';

import { FAL_KEY_PATTERN } from '../../config/env.js';
import {
  type AnimationJob,
  AnimationProviderError,
  type AnimationResult,
} from '../providers/animation.provider.js';
import { FalAnimationProvider, type Fetch } from '../providers/fal-animation.provider.js';
import { FAL_MODELS, type FalModelId } from '../providers/fal-models.js';
import {
  counted,
  type Entry,
  formatUsd,
  LEDGER_NAME,
  LIMIT,
  micros,
  readLedger,
  refusal,
  reserve,
  update,
  withLock,
} from './ledger.js';

export interface LiveCheckContext {
  /** Holds the ledger and the clips. */
  dir: string;
  keyFile: string;
  env: NodeJS.ProcessEnv;
  fetch: Fetch;
  log: (line: string) => void;
  sleep: (ms: number) => Promise<unknown>;
  now: () => number;
}

const COMMANDS: Partial<Record<string, FalModelId>> = {
  h3: 'h3-max-turbo',
  omni: 'gemini-omni-flash-1.2',
};

const PRICES = 'https://api.fal.ai/v1/models/pricing?endpoint_id=';
const PRICES_TIMEOUT_MS = 60_000;
const ASK_EVERY_MS = 3_000;
const GIVE_UP_AFTER_MS = 15 * 60_000;

const pricesSchema = z.object({
  prices: z.tuple([
    z.object({
      endpoint_id: z.string(),
      unit_price: z.number(),
      unit: z.string(),
      currency: z.string(),
    }),
  ]),
});

const ledgerPath = ({ dir }: LiveCheckContext) => join(dir, LEDGER_NAME);

/**
 * Sends real requests through the fal adapter, under a hard limit of money (T-B.3). Only a person
 * starts it: `docs/runbooks/motion-live-check.md`.
 */
export async function runLiveCheck(args: string[], context: LiveCheckContext): Promise<void> {
  const { values, positionals } = parseArgs({
    args,
    options: { photo: { type: 'string' }, spend: { type: 'boolean', default: false } },
    allowPositionals: true,
  });
  const [command, ...rest] = positionals;
  if (rest.length > 0) throw new Error(`unknown argument ${rest.join(' ')}`);
  if (command === undefined) return showPlan(context);

  const model = Object.hasOwn(COMMANDS, command) ? COMMANDS[command] : undefined;
  if (!model && command !== 'resume') throw new Error(`unknown command ${command}`);
  refuseAutomation(context.env);

  if (!model) return withLock(ledgerPath(context), () => resume(context));
  if (!values.photo) throw new Error('--photo <file> is missing');
  // `pnpm` changes the folder, and remembers the one it was started in.
  const photo = readFileSync(resolve(context.env.INIT_CWD ?? '.', values.photo));
  if (!values.spend) {
    const price = formatUsd(micros(FAL_MODELS[model].maxCostUsd));
    context.log(`would send one request for at most ${price}. Nothing was sent: add --spend`);
    return;
  }
  return withLock(ledgerPath(context), () => send(context, model, photo));
}

function showPlan(context: LiveCheckContext): void {
  const ledger = readLedger(ledgerPath(context));
  for (const [command, model] of Object.entries(COMMANDS)) {
    if (!model) continue;
    const { maxCostUsd, endpoint } = FAL_MODELS[model];
    context.log(`${command.padEnd(5)} at most ${formatUsd(micros(maxCostUsd))}  ${endpoint}`);
  }
  context.log(`limit over all runs: ${formatUsd(LIMIT)}`);
  context.log(`counted so far: ${formatUsd(counted(ledger))}`);
  for (const { id, model, state, billed, problem } of ledger.entries) {
    const bill = billed === undefined ? 'bill unknown' : `billed ${formatUsd(billed)}`;
    context.log(`request ${id}: ${model}, ${state}, ${bill}${problem ? `, ${problem}` : ''}`);
  }
  context.log('nothing was sent');
}

/** The steps of the ticket driver and CI never spend money and never open the key. */
function refuseAutomation(env: NodeJS.ProcessEnv): void {
  // An empty value counts, too: the variable is there.
  if (env.LOOPSNAP_FACTORY_RUN !== undefined) {
    throw new Error('the live check does not run inside a step of the ticket driver');
  }
  if (env.CI !== undefined) throw new Error('the live check does not run in CI');
}

function readKey(path: string): string {
  let mode: number;
  let key: string;
  try {
    mode = statSync(path).mode;
    key = readFileSync(path, 'utf8').trim();
  } catch {
    throw new Error(`cannot read ${path}`);
  }
  // Windows has no such mode bits.
  if (process.platform !== 'win32' && (mode & 0o077) !== 0) {
    throw new Error(`${path} is readable by other users: run chmod 600 on it`);
  }
  if (!FAL_KEY_PATTERN.test(key)) throw new Error(`${path} does not hold one fal key`);
  return key;
}

/** Fails unless the price list of fal has our base price. Free. It also finds a wrong key. */
async function checkPrice(fetch: Fetch, key: string, model: FalModelId): Promise<void> {
  const { endpoint, unitPriceUsd } = FAL_MODELS[model];
  let status: number;
  let body: unknown;
  try {
    const response = await fetch(`${PRICES}${encodeURIComponent(endpoint)}`, {
      headers: { Authorization: `Key ${key}` },
      redirect: 'error',
      signal: AbortSignal.timeout(PRICES_TIMEOUT_MS),
    });
    status = response.status;
    body = await response.json().catch(() => undefined);
  } catch {
    throw new Error('no answer from the price list of fal: nothing was sent');
  }
  if (status !== 200) {
    throw new Error(`the price list of fal answers with status ${status}: nothing was sent`);
  }
  const price = pricesSchema.safeParse(body).data?.prices[0];
  const isExpected =
    price?.endpoint_id === endpoint &&
    price.unit === 'seconds' &&
    price.currency === 'USD' &&
    price.unit_price === unitPriceUsd;
  if (!isExpected) {
    throw new Error(`the price list of fal does not say $${unitPriceUsd} for ${endpoint}`);
  }
}

async function send(context: LiveCheckContext, model: FalModelId, image: Buffer): Promise<void> {
  const path = ledgerPath(context);
  // Before the key is opened. `reserve` asks again.
  const reason = refusal(readLedger(path), model);
  if (reason) throw new Error(`refused: ${reason}`);
  const key = readKey(context.keyFile);
  await checkPrice(context.fetch, key, model);

  const provider = new FalAnimationProvider(key, context.fetch);
  const entry = reserve(path, model, new Date(context.now()));
  let job: AnimationJob;
  try {
    job = await provider.submit({ image, preset: 'subtle_motion', prompt: null, model });
  } catch (error) {
    if (error instanceof AnimationProviderError && error.kind === 'refused') {
      update(path, entry.id, { state: 'refused', problem: error.reason });
      throw new Error(`fal refused the request (${error.reason}). It is not counted`, {
        cause: error,
      });
    }
    throw new Error(
      `the answer to request ${entry.id} was lost. It stays counted and is never sent again: look for it in the dashboard of fal`,
      { cause: error },
    );
  }
  // First of all: if the ledger cannot be written, this is the only trace of a paid request.
  context.log(`request ${entry.id} is at fal: ${job.id}`);
  update(path, entry.id, { state: 'submitted', requestId: job.id });
  await finish(context, provider, { ...entry, state: 'submitted', requestId: job.id });
}

async function resume(context: LiveCheckContext): Promise<void> {
  const open = readLedger(ledgerPath(context)).entries.find(({ state }) => state === 'submitted');
  if (!open) {
    context.log('no request is open');
    return;
  }
  const provider = new FalAnimationProvider(readKey(context.keyFile), context.fetch);
  await finish(context, provider, open);
}

/** Waits for a request that fal has, and stores its clip. Asking is free. */
async function finish(
  context: LiveCheckContext,
  provider: FalAnimationProvider,
  entry: Entry,
): Promise<void> {
  const path = ledgerPath(context);
  const job = { id: entry.requestId ?? '', model: entry.model };
  let result: AnimationResult;
  try {
    result = await waitForResult(context, provider, job);
  } catch (error) {
    if (!(error instanceof AnimationProviderError) || error.kind !== 'failed') throw error;
    const { reason, billedCostUsd } = error;
    update(path, entry.id, {
      state: 'failed',
      problem: reason,
      finishedAt: new Date(context.now()).toISOString(),
      ...(billedCostUsd !== null && { billed: micros(billedCostUsd) }),
    });
    throw new Error(`request ${entry.id} made no clip: ${reason}`, { cause: error });
  }

  const file = `${entry.model}-${entry.id}.mp4`;
  writeFileSync(join(dirname(path), file), result.video);
  const billed = result.billedCostUsd === null ? undefined : micros(result.billedCostUsd);
  const problem = billProblem(entry, billed);
  update(path, entry.id, {
    // A clip with a strange bill is not a passed check, so nothing may follow it.
    state: problem ? 'failed' : 'done',
    file,
    finishedAt: new Date(context.now()).toISOString(),
    ...(billed !== undefined && { billed }),
    ...(problem && { problem }),
  });
  const seconds = (context.now() - Date.parse(entry.reservedAt)) / 1000;
  const size = (result.video.length / 1024 / 1024).toFixed(1);
  const bill = billed === undefined ? 'unknown' : formatUsd(billed);
  context.log(`${join(dirname(path), file)}: ${seconds.toFixed(0)} s, ${size} MB, bill ${bill}`);
  if (problem) throw new Error(`request ${entry.id}: ${problem}. Look at the dashboard of fal`);
}

function billProblem({ reserved }: Entry, billed: number | undefined): string | undefined {
  if (billed === undefined) return 'fal did not say what it billed';
  if (billed > reserved) return `the bill is over the highest price of ${formatUsd(reserved)}`;
  return undefined;
}

async function waitForResult(
  { sleep, now }: LiveCheckContext,
  provider: FalAnimationProvider,
  job: AnimationJob,
): Promise<AnimationResult> {
  const deadline = now() + GIVE_UP_AFTER_MS;
  for (; now() < deadline; await sleep(ASK_EVERY_MS)) {
    try {
      const status = await provider.getStatus(job);
      if (status.state === 'queued' || status.state === 'processing') continue;
      if (status.state === 'completed') return await provider.fetchResult(job);
      const reason = status.state === 'failed' ? status.reason : 'canceled';
      throw new AnimationProviderError('failed', reason, {
        billedCostUsd: await billOfFailure(provider, job),
      });
    } catch (error) {
      if (!(error instanceof AnimationProviderError) || error.kind !== 'unavailable') throw error;
    }
  }
  throw new Error('no result in 15 minutes: "resume" asks again, without a new request');
}

/** A failed job can have a bill, too, and only its result has it. */
async function billOfFailure(
  provider: FalAnimationProvider,
  job: AnimationJob,
): Promise<number | null> {
  try {
    return (await provider.fetchResult(job)).billedCostUsd;
  } catch (error) {
    return error instanceof AnimationProviderError ? error.billedCostUsd : null;
  }
}

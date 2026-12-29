import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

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
  writeLedger,
} from './ledger.mjs';
import { ALL_CLIPS, CAP, modelOf, parseJob, usd } from './models.mjs';

/** @typedef {import('./ledger.mjs').Entry} Entry */

let dir = '';
let path = '';
const facts = { now: new Date('2026-12-28T12:00:00Z'), estimate: usd(0.1) };

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ledger-'));
  path = join(dir, 'ledger.json');
  createLedger(path);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/**
 * Reserves a job and finishes it.
 * @param {string} name
 * @param {{ state?: Entry['state'], repeat?: boolean, force?: boolean }} [options] `force`: as if the
 *   dashboard had been checked.
 */
function sent(name, { state = 'done', repeat = false, force = false } = {}) {
  const job = parseJob(name, repeat);
  const estimate = Math.min(facts.estimate, modelOf(job).ceiling);
  const before = readLedger(path);
  if (force) {
    const clips = before.entries.map((entry) => entry.id);
    writeLedger(path, { ...before, dashboard: { spent: 0, counted: 0, clips } });
  }
  const { id } = reserve(path, job, { ...facts, estimate });
  const units = estimate / usd(modelOf(job).unitPrice);
  update(path, id, { state, billableUnits: String(units) });
  return id;
}
const why = (/** @type {string} */ name, repeat = false) =>
  refusal(readLedger(path), parseJob(name, repeat));

describe('the budget', () => {
  it.each([
    ['portrait', 0.003, 0.003, 0.003, undefined],
    ['cat:h3', 0.16, 0.12, 0.025, 0.12],
    ['cat:omni', 0.26, 0.26, 0.0273, 0.2457],
    ['cat:kling', 0.42, 0.42, 0.14, undefined],
  ])('knows the prices of %s', (name, ceiling, maxEstimate, unitPrice, listPrice) => {
    const model = modelOf(parseJob(name));
    expect(model.unitPrice).toBe(unitPrice);
    expect(model.listPrice).toBe(listPrice && usd(listPrice));
    expect(model).toMatchObject({
      ceiling: usd(ceiling),
      maxEstimate: usd(maxEstimate),
    });
  });

  it('has room for every clip once and three portraits, at the highest prices', () => {
    const clips = ALL_CLIPS.reduce((sum, name) => sum + modelOf(parseJob(name)).ceiling, 0);
    expect(clips + 3 * modelOf(parseJob('portrait')).ceiling).toBeLessThanOrEqual(CAP);
    expect(CAP).toBeLessThan(usd(5));
  });

  it('refuses the request that would pass the cap, and stores nothing', () => {
    sent('cat:h3');
    recordDashboard(path, usd(0.12));
    const [first] = readLedger(path).entries;
    if (!first) throw new Error('no entry');
    // One clip of this price still fits exactly; with one millionth more it does not.
    const { ceiling } = modelOf(parseJob('cat:kling'));
    const fill = (/** @type {number} */ amount) =>
      writeLedger(path, { ...readLedger(path), entries: [{ ...first, ceiling: amount }] });
    fill(CAP - ceiling);
    expect(why('cat:kling')).toBeUndefined();
    fill(CAP - ceiling + 1);
    expect(why('cat:kling')).toMatch(/over \$4\.500/);
    expect(() => reserve(path, parseJob('cat:kling'), facts)).toThrow(/refused/);
    expect(readLedger(path).entries).toHaveLength(1);
  });

  it('keeps failed requests counted', () => {
    sent('cat:h3', { state: 'failed' });
    expect(total(readLedger(path))).toBe(usd(0.16));
  });

  it('does not let an update change a price', () => {
    const id = sent('cat:h3');
    update(path, id, /** @type {Partial<Entry>} */ ({ ceiling: 1 }));
    expect(total(readLedger(path))).toBe(usd(0.16));
  });
});

describe('the file', () => {
  it('is never created a second time', () => {
    sent('cat:h3');
    expect(() => createLedger(path)).toThrow(/exists already/);
  });

  it('is not replaced by an empty one when it is missing', () => {
    rmSync(path);
    expect(() => reserve(path, parseJob('cat:h3'), facts)).toThrow(/no ledger/);
  });

  it.each([
    'clips/cat-h3-1.mp4',
    'photos/person-flux-1.jpg',
    'ledger.json.lock',
    'ledger.json.next',
  ])('is not started again when %s shows that something was sent', (trace) => {
    rmSync(path);
    for (const folder of ['clips', 'photos']) mkdirSync(join(dir, folder));
    writeFileSync(join(dir, 'clips', 'cat-ffmpeg.mp4'), '');
    writeFileSync(join(dir, trace), '');
    expect(() => createLedger(path)).toThrow(/something was sent before/);
    rmSync(join(dir, trace));
    createLedger(path);
  });

  it.each([
    ['cut off', (/** @type {string} */ text) => text.slice(0, -20)],
    ['empty', () => ''],
    [
      'another version',
      (/** @type {string} */ text) => text.replace('"version": 1', '"version": 2'),
    ],
    ['a negative price', (/** @type {string} */ text) => text.replace('160000', '-160000')],
    ['a price as text', (/** @type {string} */ text) => text.replace('160000', '"160000"')],
    ['a missing entry', (/** @type {string} */ text) => text.replace('"id": 1', '"id": 2')],
  ])('refuses when it is damaged: %s', (_name, damage) => {
    sent('cat:h3');
    writeFileSync(path, damage(readFileSync(path, 'utf8')));
    expect(() => reserve(path, parseJob('lake:h3'), facts)).toThrow(/damaged/);
  });

  it('is used by one process at a time, and the lock goes away after an error', async () => {
    await withLock(path, async () => {
      await expect(withLock(path, async () => {})).rejects.toThrow(/lock exists/);
    });
    await expect(withLock(path, () => Promise.reject(new Error('x')))).rejects.toThrow('x');
    await expect(withLock(path, async () => 'free')).resolves.toBe('free');
  });

  it('leaves the lock of another run alone', async () => {
    await withLock(path, async () => writeFileSync(`${path}.lock`, 'process 1'));
    expect(existsSync(`${path}.lock`)).toBe(true);
  });
});

describe('what stops the next request', () => {
  it('a request without an answer, until the human has looked', () => {
    const { id } = reserve(path, parseJob('portrait'), facts);
    expect(why('portrait')).toMatch(/got no answer/);
    update(path, id, { acknowledged: true });
    expect(why('portrait')).toBeUndefined();
  });

  it('a request whose result was not fetched', () => {
    sent('portrait', { state: 'submitted' });
    expect(why('portrait')).toMatch(/not finished/);
  });

  it('two failures in a row, but not one', () => {
    sent('portrait', { state: 'failed' });
    expect(why('portrait')).toBeUndefined();
    const id = sent('portrait', { state: 'failed' });
    expect(why('cat:h3')).toMatch(/two failures/);
    update(path, id, { acknowledged: true });
    expect(why('cat:h3')).toBeUndefined();
  });

  it('the first clip of each model, until its cost was compared with the dashboard', () => {
    sent('portrait');
    expect(why('cat:h3')).toBeUndefined();
    sent('cat:h3');
    for (const next of ['lake:h3', 'cat:kling']) expect(why(next)).toMatch(/request 2/);
    recordDashboard(path, usd(0.11));
    expect(why('lake:h3')).toBeUndefined();
    sent('cat:kling');
    for (const next of ['lake:h3', 'lake:kling']) expect(why(next)).toMatch(/request 3/);
    recordDashboard(path, usd(0.21));
    expect(why('lake:kling')).toBeUndefined();
    sent('lake:kling');
    expect(why('city:kling')).toBeUndefined();
  });

  it('the first clip that is done, when the one before it failed', () => {
    sent('person:h3', { state: 'failed' });
    expect(() => recordDashboard(path, 0)).toThrow(/no finished clip/);
    sent('cat:h3');
    expect(why('lake:h3')).toMatch(/request 2/);
  });

  it('a clip that was not finished when the dashboard was read', () => {
    sent('cat:h3');
    const id = sent('cat:kling', { state: 'submitted', force: true });
    recordDashboard(path, usd(0.1));
    update(path, id, { state: 'done' });
    expect(why('lake:kling')).toMatch(/request 2/);
  });

  it('a dashboard that does not show the clip yet, unless the human says it is final', () => {
    expect(() => recordDashboard(path, 0)).toThrow(/no finished clip/);
    const id = sent('cat:h3', { state: 'submitted' });
    expect(() => recordDashboard(path, 0)).toThrow(/no finished clip/);
    update(path, id, { state: 'done' });
    expect(() => recordDashboard(path, usd(0.05))).toThrow(/wait until/);
    expect(why('lake:h3')).toMatch(/dashboard/);
    recordDashboard(path, usd(0.05), { final: true });
    expect(why('lake:h3')).toBeUndefined();
  });

  it('a dashboard that shows more than was counted, until a typo is corrected', () => {
    sent('cat:h3');
    recordDashboard(path, usd(0.17));
    expect(why('lake:h3')).toMatch(/prices here are wrong/);
    recordDashboard(path, usd(0.12));
    expect(why('lake:h3')).toBeUndefined();
  });

  it('one model that costs too much, although the total still has room', () => {
    sent('cat:h3');
    recordDashboard(path, usd(0.1));
    sent('cat:kling');
    // 0.53 of 0.58 counted, but Kling alone took 0.43 instead of at most 0.42.
    for (let i = 0; i < 2; i += 1) {
      recordDashboard(path, usd(0.53));
      expect(why('lake:kling')).toMatch(/prices here are wrong/);
    }
  });

  it('a clip that was billed higher than it was counted, for good', () => {
    const id = sent('cat:h3');
    recordDashboard(path, usd(0.12));
    update(path, id, { billableUnits: '6.4' });
    expect(why('lake:h3')).toBeUndefined();
    update(path, id, { billableUnits: '6.41', acknowledged: true });
    expect(why('lake:h3')).toMatch(/billed \$0.1603 for request 1, more than/);
  });

  it('a clip with a bill far under its estimate, until the human looked', () => {
    const id = sent('cat:h3');
    recordDashboard(path, usd(0.12));
    update(path, id, { billableUnits: '3.7' });
    expect(why('lake:h3')).toBeUndefined();
    update(path, id, { billableUnits: '3.5' });
    expect(why('lake:h3')).toMatch(/billed only \$0.0875 for request 1, expected \$0.1000/);
    update(path, id, { acknowledged: true });
    expect(why('lake:h3')).toBeUndefined();
  });

  it('the first clip of a model that fal made, although its file is still missing', () => {
    const id = sent('cat:h3', { state: 'submitted' });
    update(path, id, { fileUrl: 'https://v3b.fal.media/x', acknowledged: true });
    expect(why('lake:h3')).toMatch(/compare the dashboard/);
    recordDashboard(path, usd(0.1));
    expect(why('lake:h3')).toBeUndefined();
  });

  it.each(['', '0', '-1', 'x'])(
    'a clip whose billed units are "%s", until the human looked',
    (billableUnits) => {
      const id = sent('cat:h3');
      recordDashboard(path, usd(0.12));
      update(path, id, { billableUnits });
      expect(why('lake:h3')).toMatch(/did not say what it billed for request 1/);
      update(path, id, { acknowledged: true });
      expect(why('lake:h3')).toBeUndefined();
    },
  );

  it('nothing after the first Kling clip of the spike: 1.8 units of $0.14 are $0.252', () => {
    const units = { billableUnits: '1.7999999999999998' };
    expect(billedOf({ ...parseJob('cat:kling'), ...units })).toBe(usd(0.252));
  });

  it('a clip that was requested before, also when it failed', () => {
    sent('cat:h3', { state: 'failed' });
    expect(why('cat:h3')).toMatch(/--repeat/);
    expect(why('cat:h3', true)).toBeUndefined();
    expect(why('lake:h3', true)).toMatch(/nothing to repeat/);
  });

  it('a fourth repeat and a fourth portrait', () => {
    sent('cat:h3');
    recordDashboard(path, usd(0.12));
    for (let i = 0; i < 3; i += 1) sent('cat:h3', { repeat: true });
    expect(why('cat:h3', true)).toMatch(/no repeats left/);
    for (let i = 0; i < 3; i += 1) sent('portrait');
    expect(why('portrait')).toMatch(/no portraits left/);
  });
});

it('knows only the photos and models of the plan', () => {
  for (const name of ['cat', 'cat:veo', 'dog:h3', 'cat:h3:10', 'cat:constructor', '']) {
    expect(() => parseJob(name)).toThrow(/unknown job/);
  }
});

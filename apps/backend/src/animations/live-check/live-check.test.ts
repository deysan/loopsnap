import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { FAL_MODELS, type FalModelId } from '../providers/fal-models.js';
import { MOCK_CLIP } from '../providers/mock-clip.js';
import { cut, FakeFal, FILE_URL, json } from '../providers/testing/fake-fal.js';
import type { Entry, Ledger } from './ledger.js';
import { type LiveCheckContext, runLiveCheck } from './live-check.js';

const KEY = 'test-key-id:0123456789abcdef';
const H3 = 'h3-max-turbo';
const OMNI = 'gemini-omni-flash-1.2';

const photo = await sharp({
  create: { width: 60, height: 80, channels: 3, background: '#336699' },
})
  .jpeg()
  .toBuffer();

let root: string;
let ledgerFile: string;
let fal: FakeFal;
let context: LiveCheckContext;
let lines: string[];

const run = (...args: string[]) => runLiveCheck(args, context);
const send = (command: string) => run(command, '--photo', 'photo.jpg', '--spend');
const readEntries = () => (JSON.parse(readFileSync(ledgerFile, 'utf8')) as Ledger).entries;

const entry = (model: FalModelId, change: Partial<Entry> = {}): Partial<Entry> => ({
  model,
  state: 'done',
  reserved: FAL_MODELS[model].maxCostUsd * 1_000_000,
  reservedAt: '2026-12-30T10:00:00.000Z',
  billed: 120_000,
  ...change,
});

async function writeEntries(...entries: Partial<Entry>[]): Promise<void> {
  await mkdir(context.dir);
  const numbered = entries.map((item, index) => ({ id: index + 1, ...item }));
  await writeFile(ledgerFile, JSON.stringify({ version: 1, entries: numbered }));
}

const prices = (change: Record<string, unknown> = {}) =>
  fal.on('prices', (response, request) => {
    const endpoint = new URL(request.url).searchParams.get('endpoint_id');
    const model = Object.values(FAL_MODELS).find((candidate) => candidate.endpoint === endpoint);
    const price = {
      endpoint_id: endpoint,
      unit_price: model?.unitPriceUsd,
      unit: 'seconds',
      currency: 'USD',
    };
    json(200, { prices: [{ ...price, ...change }] })(response, request);
  });

const result = (units?: string) =>
  json(
    200,
    { video: { url: FILE_URL } },
    units === undefined ? {} : { 'X-Fal-Billable-Units': units },
  );

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'loopsnap-live-check-'));
  fal = await FakeFal.start();
  prices();
  fal.on('result', result('4.8'));
  lines = [];
  let time = Date.parse('2026-12-30T10:00:00Z');
  context = {
    dir: join(root, 'check'),
    keyFile: join(root, 'fal-key'),
    env: { INIT_CWD: root },
    fetch: fal.fetch,
    log: (line) => lines.push(line),
    sleep: (ms) => Promise.resolve((time += ms)),
    now: () => time,
  };
  ledgerFile = join(context.dir, 'ledger.json');
  await writeFile(context.keyFile, `${KEY}\n`, { mode: 0o600 });
  await writeFile(join(root, 'photo.jpg'), photo);
});

afterEach(async () => {
  expect(fal.strays).toEqual([]);
  await fal.close();
  await rm(root, { recursive: true, force: true });
});

describe('the live check', () => {
  it('sends H3, then Omni, and counts their highest prices', async () => {
    await send('h3');
    fal.on('result', result('9.48933'));
    await send('omni');

    expect(fal.sent('submit').map(({ url }) => new URL(url).pathname)).toEqual([
      `/${FAL_MODELS[H3].endpoint}`,
      `/${FAL_MODELS[OMNI].endpoint}`,
    ]);
    expect(readEntries()).toMatchObject([
      { id: 1, model: H3, state: 'done', reserved: 160_000, billed: 120_000 },
      { id: 2, model: OMNI, state: 'done', reserved: 270_000, billed: 259_059 },
    ]);
    expect(readFileSync(join(context.dir, `${H3}-1.mp4`))).toEqual(MOCK_CLIP);
    expect(existsSync(join(context.dir, `${OMNI}-2.mp4`))).toBe(true);
    expect(existsSync(`${ledgerFile}.lock`)).toBe(false);
    expect(lines.join('\n')).not.toContain(KEY);

    // $0.43 are counted, although less was billed: no third clip fits under $0.50.
    await expect(send('h3')).rejects.toThrow(/\$0\.5900, over \$0\.5000/);
    await expect(send('omni')).rejects.toThrow(/over \$0\.5000/);
    expect(fal.sent('submit')).toHaveLength(2);
  });

  it('has the price on the disk before the request arrives', async () => {
    let stored: Entry[] = [];
    fal.on('submit', (response, request) => {
      stored = readEntries();
      json(200, { request_id: 'request-1' })(response, request);
    });

    await send('h3');

    expect(stored).toMatchObject([{ model: H3, state: 'reserved', reserved: 160_000 }]);
  });

  it('sends the key only to fal: its queue and its price list', async () => {
    await send('h3');

    const withKey = fal.requests.filter(({ headers }) => headers.authorization !== undefined);
    expect([...new Set(withKey.map(({ url }) => new URL(url).host))].sort()).toEqual([
      'api.fal.ai',
      'queue.fal.run',
    ]);
    expect(fal.sent('file')).toHaveLength(1);
  });

  it('shows the plan and sends nothing without a command', async () => {
    await run();

    expect(lines).toContain('limit over all runs: $0.5000');
    expect(lines).toContain('counted so far: $0.0000');
    expect(lines.at(-1)).toBe('nothing was sent');
    expect(fal.requests).toEqual([]);
  });

  it('sends nothing without --spend', async () => {
    await run('h3', '--photo', 'photo.jpg');

    expect(lines.at(-1)).toMatch(/at most \$0\.1600\. Nothing was sent/);
    expect(fal.requests).toEqual([]);
    expect(existsSync(context.dir)).toBe(false);
  });

  it.each(['LOOPSNAP_FACTORY_RUN', 'CI'])('sends and asks nothing when %s is set', async (name) => {
    await writeEntries(entry(H3, { state: 'submitted', requestId: 'request-1' }));

    for (const value of ['1', '']) {
      context.env[name] = value;
      await expect(send('h3')).rejects.toThrow(/does not run in/);
      await expect(run('resume')).rejects.toThrow(/does not run in/);
    }
    expect(fal.requests).toEqual([]);
  });

  it.each([
    ['an unknown command', ['kling'], /unknown command/],
    ['a command from Object', ['toString'], /unknown command/],
    ['two commands', ['h3', 'omni'], /unknown argument/],
    ['an unknown option', ['h3', '--force'], /--force/],
    ['no photo', ['h3', '--spend'], /--photo/],
    ['a missing photo', ['h3', '--photo', 'none.jpg', '--spend'], /ENOENT/],
  ])('refuses %s', async (_name, args, message) => {
    await expect(run(...args)).rejects.toThrow(message);
    expect(fal.requests).toEqual([]);
  });

  it.each([
    ['another price', () => prices({ unit_price: 0.03 }), /does not say \$0\.025/],
    ['another unit', () => prices({ unit: 'megapixels' }), /does not say/],
    ['another currency', () => prices({ currency: 'EUR' }), /does not say/],
    ['another model', () => prices({ endpoint_id: 'fal-ai/other' }), /does not say/],
    ['a wrong key', () => fal.on('prices', json(401, {})), /status 401/],
    ['no answer', () => fal.on('prices', cut), /no answer/],
  ])('sends nothing when the price list has %s', async (_name, change, message) => {
    change();

    await expect(send('h3')).rejects.toThrow(message);
    expect(fal.sent('submit')).toEqual([]);
    expect(existsSync(ledgerFile)).toBe(false);
  });

  it.each([
    ['missing', () => rm(context.keyFile), /cannot read/],
    ['no key', () => writeFile(context.keyFile, 'two keys'), /does not hold one fal key/],
  ])('sends nothing when the file with the key is %s', async (_name, change, message) => {
    await change();

    await expect(send('h3')).rejects.toThrow(message);
    expect(fal.requests).toEqual([]);
  });

  it.skipIf(process.platform === 'win32')('wants a key that only its owner can read', async () => {
    await rm(context.keyFile);
    await writeFile(context.keyFile, KEY, { mode: 0o644 });

    await expect(send('h3')).rejects.toThrow(/chmod 600/);
    expect(fal.requests).toEqual([]);
  });
});

describe('the ledger of the live check', () => {
  it.each([
    ['Omni before H3', 'omni', [], /H3 comes first/],
    ['Omni after a failed H3', 'omni', [entry(H3, { state: 'failed' })], /H3 comes first/],
    [
      'a request without an answer',
      'h3',
      [entry(H3, { state: 'reserved', billed: undefined })],
      /got no answer/,
    ],
    ['an open request', 'h3', [entry(H3, { state: 'submitted', billed: undefined })], /"resume"/],
    ['a bill over the price', 'omni', [entry(H3, { billed: 160_001 })], /cost more/],
    [
      'H3 after a clip without a bill',
      'h3',
      [entry(H3, { state: 'failed', billed: undefined })],
      /bill of request 1 is unknown/,
    ],
    [
      'Omni after an older request without a bill',
      'omni',
      [entry(H3, { state: 'failed', billed: undefined }), entry(H3)],
      /bill of request 1 is unknown/,
    ],
    ['a full limit', 'omni', [entry(H3), entry(H3)], /over \$0\.5000/],
    [
      'failures, which stay counted',
      'h3',
      [entry(H3, { state: 'failed' }), entry(H3, { state: 'failed' }), entry(H3)],
      /over \$0\.5000/,
    ],
  ])('refuses %s', async (_name, command, entries, message) => {
    await writeEntries(...entries);
    const before = readFileSync(ledgerFile, 'utf8');

    await expect(send(command)).rejects.toThrow(message);

    expect(fal.requests).toEqual([]);
    expect(readFileSync(ledgerFile, 'utf8')).toBe(before);
  });

  it.each([
    ['broken JSON', '{"version":1,"entries":[{'],
    ['another version', '{"version":2,"entries":[]}'],
    [
      'a price of zero',
      JSON.stringify({ version: 1, entries: [{ id: 1, ...entry(H3), reserved: 0 }] }),
    ],
    ['a missing entry', JSON.stringify({ version: 1, entries: [{ id: 2, ...entry(H3) }] })],
  ])('refuses a damaged file: %s', async (_name, text) => {
    await mkdir(context.dir);
    await writeFile(ledgerFile, text);

    await expect(send('h3')).rejects.toThrow(/damaged/);
    expect(fal.requests).toEqual([]);
  });

  it('refuses when clips are there and the ledger is gone', async () => {
    await send('h3');
    await rm(ledgerFile);

    await expect(send('h3')).rejects.toThrow(/the ledger is gone/);
    expect(fal.sent('submit')).toHaveLength(1);
  });

  it('keeps out a second run at the same time', async () => {
    const other: Promise<unknown>[] = [];
    fal.on('submit', (response, request) => {
      other.push(expect(send('h3')).rejects.toThrow(/\.lock exists/));
      void other[0]?.then(() => json(200, { request_id: 'request-1' })(response, request));
    });

    await send('h3');
    await Promise.all(other);

    expect(other).toHaveLength(1);
    expect(fal.sent('submit')).toHaveLength(1);
  });

  it('shows the id of a paid request also when the ledger cannot be written', async () => {
    fal.on('submit', (response, request) => {
      writeFileSync(ledgerFile, 'damaged');
      json(200, { request_id: 'request-1' })(response, request);
    });

    await expect(send('h3')).rejects.toThrow(/damaged/);

    expect(lines).toContain('request 1 is at fal: request-1');
  });

  it('never sends again after a lost answer', async () => {
    fal.on('submit', cut);

    await expect(send('h3')).rejects.toThrow(/was lost/);
    await expect(send('h3')).rejects.toThrow(/got no answer/);
    await run('resume');

    expect(fal.sent('submit')).toHaveLength(1);
    expect(readEntries()).toMatchObject([{ state: 'reserved', reserved: 160_000 }]);
  });

  it('does not count a request that fal has refused', async () => {
    fal.on('submit', json(422, { detail: [{ type: 'image_too_small' }] }));
    await expect(send('h3')).rejects.toThrow(/image_too_small.*not counted/);
    expect(readEntries()).toMatchObject([{ state: 'refused', problem: 'image_too_small' }]);

    await run();
    expect(lines).toContain('counted so far: $0.0000');

    // It has no bill, but it does not need one.
    fal.on('submit', json(200, { request_id: 'request-2' }));
    await send('h3');
    expect(readEntries()).toMatchObject([{ state: 'refused' }, { state: 'done' }]);
  });
});

describe('the result of the live check', () => {
  it('is fetched later without a new request', async () => {
    fal.on('result', json(404, { detail: 'Request not found' }));
    await expect(send('h3')).rejects.toThrow(/no result in 15 minutes/);
    expect(readEntries()).toMatchObject([{ state: 'submitted' }]);

    fal.on('result', result('4.8'));
    await run('resume');

    expect(fal.sent('submit')).toHaveLength(1);
    expect(readEntries()).toMatchObject([{ state: 'done', billed: 120_000 }]);
    await run('resume');
    expect(lines.at(-1)).toBe('no request is open');
  });

  it.each([
    ['is missing', undefined, /did not say what it billed/],
    ['is over the highest price', '6.5', /over the highest price/],
  ])('does not pass when the bill %s', async (_name, units, message) => {
    fal.on('result', result(units));

    await expect(send('h3')).rejects.toThrow(message);

    // The clip was paid for, so it is kept.
    expect(readdirSync(context.dir)).toContain(`${H3}-1.mp4`);
    expect(readEntries()).toMatchObject([{ state: 'failed', reserved: 160_000 }]);
    await expect(send('omni')).rejects.toThrow(/refused/);
    await expect(send('h3')).rejects.toThrow(/refused/);
    expect(fal.sent('submit')).toHaveLength(1);
  });

  it('stays counted, with its bill, when the job fails', async () => {
    fal.on('status', json(200, { status: 'COMPLETED', error: 'x', error_type: 'bad_input' }));
    fal.on('result', json(422, {}, { 'X-Fal-Billable-Units': '4.8' }));

    await expect(send('h3')).rejects.toThrow(/made no clip: bad_input/);

    expect(readEntries()).toMatchObject([
      { state: 'failed', problem: 'bad_input', reserved: 160_000, billed: 120_000 },
    ]);
  });

  it('asks again for the bill of a failed job when the answer was cut', async () => {
    fal.on('status', json(200, { status: 'COMPLETED', error: 'x', error_type: 'bad_input' }));
    fal.on('result', (response, request) => {
      fal.on('result', json(422, {}, { 'X-Fal-Billable-Units': '4.8' }));
      cut(response, request);
    });

    await expect(send('h3')).rejects.toThrow(/made no clip: bad_input/);

    expect(fal.sent('result')).toHaveLength(2);
    expect(readEntries()).toMatchObject([
      { state: 'failed', problem: 'bad_input', billed: 120_000 },
    ]);
  });

  it('leaves a failed job open while its bill never comes, for "resume"', async () => {
    fal.on('status', json(200, { status: 'COMPLETED', error: 'x', error_type: 'bad_input' }));
    fal.on('result', cut);
    await expect(send('h3')).rejects.toThrow(/no result in 15 minutes/);
    expect(readEntries()).toMatchObject([{ state: 'submitted' }]);

    fal.on('result', json(422, {}, { 'X-Fal-Billable-Units': '4.8' }));
    await expect(run('resume')).rejects.toThrow(/made no clip: bad_input/);

    expect(fal.sent('submit')).toHaveLength(1);
    expect(readEntries()).toMatchObject([{ state: 'failed', billed: 120_000 }]);
  });
});

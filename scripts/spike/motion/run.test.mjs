import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { readKey } from './fal.mjs';
import { readLedger, total } from './ledger.mjs';
import { ALL_CLIPS, PHOTOS, usd } from './models.mjs';
import { main } from './run.mjs';

const KEY = ['0000-not-a-real-key', 'also-not-a-real-secret'].join(':');
const REQUEST = 'https://queue.fal.run/app/requests/r1';

let dir = '';
/** @type {string[]} */
let lines = [];
/** @type {{ url: string, init: RequestInit | undefined, counted: number }[]} */
let calls = [];
let clock = 0;

/**
 * The fake fal: each part answers like the documentation says, and a test replaces what it needs.
 * @type {Record<'estimate' | 'submit' | 'status' | 'result' | 'file' | 'queue', () => Response>}
 */
let fal;
const json = (/** @type {unknown} */ body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers });
const priced = (/** @type {string} */ cost, status = 'complete') =>
  json({ status, currency: 'USD', cost_subtotal: cost, cost_total: cost });
const lost = () => {
  throw new TypeError(`fetch failed, Authorization: Key ${KEY}`);
};

const ledger = () => readLedger(join(dir, 'ledger.json'));
const sentRequests = () => calls.filter(({ init }) => init?.method === 'POST' && isSubmit(init));
const isSubmit = (/** @type {RequestInit} */ init) =>
  new Headers(init.headers).has('X-Fal-Store-IO');

const fetch = vi.fn(
  async (/** @type {any} any: fetch has three kinds of address */ address, init) => {
    const url = String(address);
    calls.push({ url, init, counted: existsSync(join(dir, 'ledger.json')) ? total(ledger()) : 0 });
    if (url.startsWith('https://api.fal.ai/')) return fal.estimate();
    if (url === 'https://queue.fal.run/') return fal.queue();
    if (url === `${REQUEST}/status`) return fal.status();
    if (url === REQUEST) return fal.result();
    if (url.startsWith('https://queue.fal.run/')) return fal.submit();
    if (url.startsWith('https://v3b.fal.media/')) return fal.file();
    throw new Error(`unexpected address ${url}`);
  },
);

/** @param {string} command */
const run = (command) =>
  main(command.split(' ').filter(Boolean), {
    dir,
    keyDir: dir,
    fetch,
    log: (line) => void lines.push(line),
    sleep: async (ms) => void (clock += ms),
    now: () => (clock += 1),
  });

beforeEach(async () => {
  vi.stubEnv('LOOPSNAP_FACTORY_RUN', undefined);
  dir = mkdtempSync(join(tmpdir(), 'motion-'));
  mkdirSync(join(dir, 'photos'));
  for (const name of Object.keys(PHOTOS)) writeFileSync(join(dir, 'photos', `${name}.jpg`), name);
  writeFileSync(join(dir, 'fal-key'), `${KEY}\n`, { mode: 0o600 });
  lines = [];
  calls = [];
  clock = Date.parse('2026-12-28T12:00:00Z');
  fal = {
    estimate: () => priced('0.120000000'),
    queue: () => json({}, 404),
    submit: () =>
      json({ request_id: 'r1', status_url: `${REQUEST}/status`, response_url: REQUEST }),
    status: () => json({ status: 'COMPLETED' }),
    result: () =>
      json({ video: { url: 'https://v3b.fal.media/files/b/x/out.mp4' } }, 200, {
        'x-fal-billable-units': '3',
      }),
    file: () => new Response('the clip'),
  };
  await run('init');
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

describe('without --spend', () => {
  it.each(['', 'plan', 'run cat:h3', 'run all'])('"%s" sends nothing', async (command) => {
    await run(command);
    expect(calls).toEqual([]);
    expect(lines.join('\n')).toContain('nothing was sent');
    expect(ledger().entries).toEqual([]);
  });
});

describe('a paid clip', () => {
  it('is counted before it is sent, and its file is stored', async () => {
    await run('run cat:h3 --spend');
    expect(sentRequests()).toHaveLength(1);
    expect(sentRequests()[0]).toMatchObject({
      url: 'https://queue.fal.run/minimax/h3-max-turbo/image-to-video',
      counted: usd(0.16),
    });
    const [entry] = ledger().entries;
    expect(entry).toMatchObject({ state: 'done', requestId: 'r1', billableUnits: '3' });
    expect(readFileSync(join(dir, entry?.file ?? ''), 'utf8')).toBe('the clip');
  });

  it.each([
    ['cat:h3', { duration: 3, resolution: '768P', generate_audio: false }],
    ['cat:kling', { duration: '3', generate_audio: false }],
    ['cat:omni', { duration: 3, resolution: '720p', aspect_ratio: '9:16' }],
  ])('%s has a fixed length, size and sound', async (name, expected) => {
    await run(`run ${name} --spend`);
    const body = JSON.parse(String(sentRequests()[0]?.init?.body));
    expect(body).toMatchObject(expected);
    const first = body.image_url ?? body.start_image_url;
    expect(first).toMatch(/^data:image\/jpeg;base64,/);
    expect(body.end_image_url).toBe(first);
  });

  it('asks fal not to keep it, not to repeat it and not to use another model', async () => {
    await run('run cat:h3 --spend');
    const headers = new Headers(sentRequests()[0]?.init?.headers);
    expect(headers.get('X-Fal-Store-IO')).toBe('0');
    expect(headers.get('X-Fal-Object-Lifecycle-Preference')).toBe(
      '{"expiration_duration_seconds":86400}',
    );
    expect(headers.get('X-Fal-No-Retry')).toBe('1');
    expect(headers.get('x-app-fal-disable-fallback')).toBe('true');
  });

  it('is only the first one until the dashboard was checked; then "all" sends the rest', async () => {
    await expect(run('run all --spend')).rejects.toThrow(/compare the first clip/);
    expect(sentRequests()).toHaveLength(1);
    await run('checked 0.12');
    await run('run all --spend');
    expect(sentRequests()).toHaveLength(ALL_CLIPS.length);
    expect(ledger().entries.every(({ state }) => state === 'done')).toBe(true);
  });
});

describe('the price', () => {
  it.each([
    ['is higher than in the plan', () => priced('0.170000000')],
    [
      'is higher before discounts',
      () =>
        json({ status: 'complete', currency: 'USD', cost_subtotal: '0.17', cost_total: '0.01' }),
    ],
    ['is known only in part', () => priced('0.120000000', 'partial')],
    ['is unknown', () => json({ status: 'unavailable', currency: 'USD', cost_subtotal: null })],
    [
      'is in another currency',
      () => json({ status: 'complete', currency: 'EUR', cost_subtotal: '0.12' }),
    ],
    ['is zero', () => priced('0')],
    ['is not a number', () => priced('NaN')],
    ['cannot be asked', () => json({}, 500)],
    ['gets no answer', lost],
  ])('stops the request before it is counted when it %s', async (_name, answer) => {
    fal.estimate = answer;
    await expect(run('run cat:h3 --spend')).rejects.toThrow();
    expect(sentRequests()).toEqual([]);
    expect(ledger().entries).toEqual([]);
  });

  it('may be known only in part for Omni, whose input tokens nobody knows before', async () => {
    fal.estimate = () => priced('0.245700000', 'partial');
    await run('run cat:omni --spend');
    expect(ledger().entries).toHaveLength(1);
  });
});

describe('when something goes wrong', () => {
  it.each([
    ['is lost', lost],
    ['is a server error', () => json({}, 502)],
    ['has no id', () => json({})],
    [
      'points to another server',
      () => json({ request_id: 'r1', status_url: 'https://example.com/', response_url: REQUEST }),
    ],
  ])('never sends a request again whose answer %s', async (_name, answer) => {
    fal.submit = answer;
    await expect(run('run cat:h3 --spend')).rejects.toThrow();
    await expect(run('run cat:h3 --repeat --spend')).rejects.toThrow(/got no answer/);
    expect(sentRequests()).toHaveLength(1);
    expect(total(ledger())).toBe(usd(0.16));
  });

  it('asks again for the same request when a status answer is lost', async () => {
    let asked = 0;
    fal.status = () => {
      asked += 1;
      if (asked === 1) return lost();
      return json({ status: asked === 2 ? 'IN_PROGRESS' : 'COMPLETED' });
    };
    await run('run cat:h3 --spend');
    expect(asked).toBe(3);
    expect(sentRequests()).toHaveLength(1);
    expect(ledger().entries[0]?.state).toBe('done');
  });

  it('fetches the result later when it did not come in time or could not be downloaded', async () => {
    fal.status = () => json({ status: 'IN_QUEUE' });
    await expect(run('run cat:h3 --spend')).rejects.toThrow(/no result in time/);
    fal.status = () => json({ status: 'COMPLETED' });
    fal.file = () => new Response('', { status: 500 });
    await expect(run('resume')).rejects.toThrow(/cannot download/);
    await expect(run('run lake:h3 --spend')).rejects.toThrow(/not finished/);
    fal.file = () => new Response('the clip');
    await run('resume');
    expect(ledger().entries[0]?.state).toBe('done');
    expect(sentRequests()).toHaveLength(1);
  });

  it('records a refusal with its reason and keeps it counted', async () => {
    fal.result = () => json({ detail: [{ type: 'content_policy_violation' }] }, 422);
    await run('run cat:h3 --spend');
    expect(ledger().entries[0]).toMatchObject({
      state: 'failed',
      error: 'refused: content_policy_violation',
      ceiling: usd(0.16),
    });
  });

  it('stops "all" after two failures in a row', async () => {
    await run('run cat:h3 --spend');
    await run('checked 0.12');
    fal.submit = () => json({ detail: [{ type: 'value_error' }] }, 422);
    await expect(run('run all --spend')).rejects.toThrow(/two failures/);
    expect(sentRequests()).toHaveLength(3);
  });

  it('counts nothing when the sandbox blocks the queue', async () => {
    fal.queue = () => new Response('Respond with: sbx policy approval ls', { status: 403 });
    await expect(run('run cat:h3 --spend')).rejects.toThrow(/sandbox does not allow/);
    expect(ledger().entries).toEqual([]);
  });

  it('does not download from another server', async () => {
    fal.result = () => json({ video: { url: 'https://fal.media.example.com/x.mp4' } });
    await expect(run('run cat:h3 --spend')).rejects.toThrow(/not on the fal CDN/);
  });

  it('refuses an unknown option, so that a typo cannot start something else', async () => {
    await expect(run('run cat:h3 --spend --duration=15')).rejects.toThrow(/unknown argument/);
    await expect(run('run cat:h3 lake:h3 --spend')).rejects.toThrow(/unknown argument/);
    expect(calls).toEqual([]);
  });

  it('does not run in a step of the ticket driver', async () => {
    vi.stubEnv('LOOPSNAP_FACTORY_RUN', 'x');
    await expect(run('run cat:h3 --spend')).rejects.toThrow(/ticket driver/);
    expect(calls).toEqual([]);
  });
});

describe('the key', () => {
  it('goes only to the queue and the price list, and follows no redirect', async () => {
    await run('run cat:h3 --spend');
    for (const { url, init } of calls) {
      const allowed = /^https:\/\/(queue\.fal\.run\/.+|api\.fal\.ai\/.+)/.test(url);
      expect(new Headers(init?.headers).has('Authorization'), url).toBe(allowed);
      expect(init?.redirect).toBe('error');
    }
  });

  it('is in no message and not in the ledger', async () => {
    fal.submit = lost;
    /** @type {unknown} */
    const error = await run('run cat:h3 --spend').catch((reason) => reason);
    expect(error).toBeInstanceOf(Error);
    const { message, cause } = /** @type {Error} */ (error);
    expect(cause).toBeUndefined();
    const seen = [message, ...lines, readFileSync(join(dir, 'ledger.json'), 'utf8')].join('\n');
    expect(seen).not.toContain(KEY);
  });

  it('is refused when others can read the file, or when it is not one key', () => {
    const path = join(dir, 'fal-key');
    if (process.platform !== 'win32') {
      chmodSync(path, 0o644);
      expect(() => readKey(dir)).toThrow(/chmod 600/);
      chmodSync(path, 0o600);
    }
    writeFileSync(path, 'two words');
    expect(() => readKey(dir)).toThrow(/does not hold/);
  });
});

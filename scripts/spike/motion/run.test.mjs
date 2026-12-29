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
import { ALL_CLIPS, CLIP_MODELS, PHOTOS, usd } from './models.mjs';
import { main } from './run.mjs';

const KEY = ['0000-not-a-real-key', 'also-not-a-real-secret'].join(':');

let dir = '';
/** @type {string[]} */
let lines = [];
/** @type {{ url: string, init: RequestInit | undefined, counted: number }[]} */
let calls = [];
let clock = 0;

/**
 * The fake fal: each part answers like the documentation says, and a test replaces what it needs.
 * @type {Record<'estimate' | 'prices' | 'submit' | 'status' | 'result' | 'file' | 'fileHost' | 'queue', () => Response>}
 */
let fal;
const json = (/** @type {unknown} */ body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers });
const priced = (/** @type {string} */ cost, status = 'complete') =>
  json({ status, currency: 'USD', cost_subtotal: cost, cost_total: cost });
/** How fal answered for two of the models on 2026-12-29. */
const noEstimate = (/** @type {string} */ endpoint, type = 'estimate_unavailable', extra = {}) => {
  const none = { cost_subtotal: null, cost_total: null };
  const item = { endpoint_id: endpoint, status: 'unavailable', error: { type }, ...none, ...extra };
  return json({ status: 'partial', currency: 'USD', ...none, items: [item] });
};
const h3Item = {
  endpoint_id: 'minimax/h3-max-turbo/image-to-video',
  status: 'unavailable',
  error: { type: 'estimate_unavailable' },
  cost_subtotal: null,
  cost_total: null,
};
/** The answer for H3 without an estimate, with one thing that does not fit. */
const changed = (/** @type {object} */ change) =>
  json({
    status: 'partial',
    currency: 'USD',
    cost_subtotal: null,
    cost_total: null,
    items: [h3Item],
    ...change,
  });
const listed = (/** @type {string} */ endpoint, /** @type {unknown} */ price, extra = {}) =>
  json({
    prices: [
      { endpoint_id: endpoint, unit_price: price, unit: 'seconds', currency: 'USD', ...extra },
    ],
  });
const H3 = 'minimax/h3-max-turbo/image-to-video';
const OMNI = 'google/gemini-omni-flash/v1.2/image-to-video';
const KLING = 'fal-ai/kling-video/v3/standard/image-to-video';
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
    if (url.startsWith('https://api.fal.ai/v1/models/pricing?')) return fal.prices();
    if (url.startsWith('https://api.fal.ai/v1/models/pricing/estimate?')) return fal.estimate();
    if (url === 'https://queue.fal.run/') return fal.queue();
    if (/^https:\/\/queue\.fal\.run\/[\w-]+\/[\w-]+\/requests\/r1\/status$/.test(url))
      return fal.status();
    if (url.endsWith('/requests/r1')) return fal.result();
    if (url.startsWith('https://queue.fal.run/')) return fal.submit();
    if (/^https:\/\/v3b?\.fal\.media\/$/.test(url)) return fal.fileHost();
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
    estimate: () => priced('0.003000000'),
    prices: () => {
      const endpoint = new URL(calls.at(-1)?.url ?? '').searchParams.get('endpoint_id') ?? '';
      const model = Object.values(CLIP_MODELS).find((one) => one.endpoint === endpoint);
      return listed(endpoint, model?.unitPrice);
    },
    queue: () => json({}, 404),
    submit: () =>
      json({
        request_id: 'r1',
        status_url: 'https://example.com/',
        response_url: 'https://example.com/',
      }),
    status: () => json({ status: 'COMPLETED' }),
    result: () =>
      json({ video: { url: 'https://v3b.fal.media/files/b/x/out.mp4' } }, 200, {
        'x-fal-billable-units': '3',
      }),
    file: () => new Response('the clip'),
    fileHost: () => new Response('', { status: 302 }),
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

  it('is not the portrait, which is one picture of one megapixel', async () => {
    fal.estimate = () => priced('0.003000000');
    fal.result = () => json({ images: [{ url: 'https://v3b.fal.media/files/b/x/out.jpg' }] });
    await run('run portrait --spend');
    expect(JSON.parse(String(sentRequests()[0]?.init?.body))).toMatchObject({
      num_images: 1,
      image_size: { width: 720, height: 1280 },
    });
    expect(ledger().entries[0]?.file).toBe(join('photos', 'person-flux-1.jpg'));
  });

  it('uses the addresses of fal when they belong to the request, and builds them otherwise', async () => {
    const theirs = 'https://queue.fal.run/other/path/requests/r1';
    fal.submit = () =>
      json({ request_id: 'r1', status_url: `${theirs}/status`, response_url: `${theirs}x` });
    await run('run cat:h3 --spend');
    expect(ledger().entries[0]).toMatchObject({
      statusUrl: `${theirs}/status`,
      responseUrl: 'https://queue.fal.run/minimax/h3-max-turbo/requests/r1',
    });
  });

  it('asks fal not to keep it, not to repeat it and not to use another model', async () => {
    await run('run cat:h3 --spend');
    const headers = new Headers(sentRequests()[0]?.init?.headers);
    expect(headers.get('X-Fal-Store-IO')).toBe('0');
    expect(headers.get('X-Fal-Object-Lifecycle-Preference')).toBe(
      '{"expiration_duration_seconds":86400}',
    );
    expect(headers.get('X-Fal-No-Retry')).toBe('1');
    expect(headers.get('X-Fal-Request-Start-Timeout')).toBe('600');
    expect(headers.get('x-app-fal-disable-fallback')).toBe('true');
  });

  it('is the only one until the dashboard was checked, for each model', async () => {
    // H3, Omni and Kling each make one clip and wait. Then everything else goes out.
    for (const [index, amount] of ['0.12', '0.36', '0.61'].entries()) {
      await expect(run('run all --spend')).rejects.toThrow(/dashboard/);
      expect(sentRequests()).toHaveLength(index + 1);
      await run(`checked ${amount}`);
    }
    await run('run all --spend');
    expect(sentRequests()).toHaveLength(ALL_CLIPS.length);
    expect(ledger().entries.every(({ state }) => state === 'done')).toBe(true);
  });
});

describe('the price', () => {
  it.each([
    ['is higher than in the plan', () => priced('0.120001000')],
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

  it('may be known only in part for Omni, but not without the video', async () => {
    for (const cost of ['0.000100000', '0.244000000', '0.260000000']) {
      fal.estimate = () => priced(cost, 'partial');
      await expect(run('run cat:omni --spend')).rejects.toThrow(/the plan expects/);
    }
    expect(ledger().entries).toEqual([]);
    fal.estimate = () => priced('0.245700000', 'partial');
    await run('run cat:omni --spend');
    expect(ledger().entries).toHaveLength(1);
  });
});

describe('the price list, when fal has no estimate', () => {
  it.each([
    ['cat:h3', H3, 'estimate_unavailable', 0.025, 0.12],
    ['cat:omni', OMNI, 'not_supported', 0.0273, 0.2457],
  ])('lets %s go out at its page price', async (name, endpoint, type, unitPrice, price) => {
    fal.estimate = () => noEstimate(endpoint, type);
    fal.prices = () => listed(endpoint, unitPrice);
    await run(`run ${name} --spend`);
    expect(ledger().entries[0]).toMatchObject({ estimate: usd(price), estimateFrom: 'list' });
    expect(calls.map(({ url }) => url)).toContain(
      `https://api.fal.ai/v1/models/pricing?endpoint_id=${encodeURIComponent(endpoint)}`,
    );
    // So a dashboard that does not show the clip yet is still noticed.
    await expect(run('checked 0.05')).rejects.toThrow(/wait until/);
  });

  it.each([
    ['has a higher price', () => listed(H3, 0.026)],
    ['has a lower price', () => listed(H3, 0.0249)],
    ['has the price as text', () => listed(H3, '0.025')],
    ['has another unit', () => listed(H3, 0.025, { unit: 'videos' })],
    ['has another currency', () => listed(H3, 0.025, { currency: 'EUR' })],
    ['is for another model', () => listed(OMNI, 0.025)],
    ['is empty', () => json({ prices: [] })],
    [
      'has two prices',
      () => {
        const price = { endpoint_id: H3, unit_price: 0.025, unit: 'seconds', currency: 'USD' };
        return json({ prices: [price, { ...price, unit_price: 0.08 }] });
      },
    ],
    ['is an error', () => new Response(listed(H3, 0.025).body, { status: 500 })],
    ['gets no answer', lost],
  ])('stops the request when it %s', async (_name, answer) => {
    fal.estimate = () => noEstimate(H3);
    fal.prices = answer;
    await expect(run('run cat:h3 --spend')).rejects.toThrow();
    expect(sentRequests()).toEqual([]);
    expect(ledger().entries).toEqual([]);
  });

  it.each([
    ['the network fails', lost],
    ['the key is refused', () => json({ error: { type: 'authorization_error' } }, 401)],
    [
      'the refusal looks like a missing estimate',
      () => new Response(noEstimate(H3).body, { status: 403 }),
    ],
    ['the estimate is too high', () => priced('0.130000000')],
    ['the reason is another one', () => noEstimate(H3, 'invalid_input')],
    ['the answer is about another model', () => noEstimate(OMNI)],
    ['the answer has a price after all', () => noEstimate(H3, undefined, { cost_total: '0.5' })],
    ['the whole answer has a price', () => changed({ cost_total: '0.5' })],
    ['the answer calls itself complete', () => changed({ status: 'complete' })],
    ['the answer has a second item', () => changed({ items: [h3Item, { status: 'complete' }] })],
    ['the item is priced', () => noEstimate(H3, undefined, { status: 'complete' })],
    [
      'there is no item',
      () => json({ status: 'partial', currency: 'USD', cost_subtotal: null, cost_total: null }),
    ],
  ])('is not even asked when %s', async (_name, answer) => {
    fal.estimate = answer;
    fal.prices = () => listed(H3, 0.025);
    await expect(run('run cat:h3 --spend')).rejects.toThrow();
    expect(calls).toHaveLength(1);
    expect(ledger().entries).toEqual([]);
  });

  it('stops Kling, too, when its base price has changed: the bill is computed from it', async () => {
    fal.estimate = () => priced('0.400000000');
    fal.prices = () => listed(KLING, 0.2);
    await expect(run('run cat:kling --spend')).rejects.toThrow(/does not say \$0.14/);
    expect(ledger().entries).toEqual([]);
  });

  it('is not used for Kling when it has no estimate', async () => {
    fal.estimate = () => noEstimate(KLING);
    fal.prices = () => listed(KLING, 0.14);
    await expect(run('run cat:kling --spend')).rejects.toThrow(/cannot price/);
    expect(calls).toHaveLength(1);
  });
});

describe('the bill of a finished clip', () => {
  const answer = (/** @type {Record<string, string>} */ headers) => () =>
    json({ video: { url: 'https://v3b.fal.media/files/b/x/out.mp4' } }, 200, headers);

  it('is units times base price, and is stored', async () => {
    fal.result = answer({ 'x-fal-billable-units': '1.7999999999999998' });
    await run('run cat:kling --spend');
    expect(ledger().entries[0]).toMatchObject({ billed: usd(0.252), estimateFrom: 'fal' });
    expect(lines.join('\n')).toContain('billed $0.252, counted $0.420');
  });

  it('stops the next clip when it is higher than counted', async () => {
    fal.result = answer({ 'x-fal-billable-units': '3.1' });
    await run('run cat:kling --spend');
    expect(lines.join('\n')).toContain('MORE THAN COUNTED');
    await run('acknowledge 1');
    await expect(run('run cat:h3 --spend')).rejects.toThrow(/more than the \$0.4200/);
    expect(sentRequests()).toHaveLength(1);
  });

  it('stops the next clip when it is missing, also if the open request was acknowledged', async () => {
    fal.result = answer({});
    fal.status = () => json({ status: 'IN_QUEUE' });
    await expect(run('run cat:h3 --spend')).rejects.toThrow(/no result in time/);
    await run('acknowledge 1');
    fal.status = () => json({ status: 'COMPLETED' });
    await run('resume');
    expect(lines.join('\n')).toContain('DID NOT SAY');
    await run('checked 0.12');
    await expect(run('run lake:h3 --spend')).rejects.toThrow(/did not say what it billed/);
    expect(sentRequests()).toHaveLength(1);
  });

  it('stops the next clip although the download failed and the request was acknowledged', async () => {
    fal.result = answer({ 'x-fal-billable-units': '40' });
    fal.file = () => new Response('', { status: 500 });
    await expect(run('run cat:h3 --spend')).rejects.toThrow(/cannot download/);
    expect(lines.join('\n')).toContain('billed $1.000, counted $0.160, MORE THAN COUNTED');
    await run('acknowledge 1');
    await expect(run('run lake:h3 --spend')).rejects.toThrow(/more than the \$0.1600/);
    expect(sentRequests()).toHaveLength(1);
  });

  it('is shown before a request can be acknowledged whose download failed', async () => {
    fal.result = answer({});
    fal.file = () => new Response('', { status: 500 });
    fal.status = () => json({ status: 'IN_QUEUE' });
    await expect(run('run cat:h3 --spend')).rejects.toThrow(/no result in time/);
    await run('acknowledge 1');
    fal.status = () => json({ status: 'COMPLETED' });
    await expect(run('resume')).rejects.toThrow(/cannot download/);
    await expect(run('run lake:h3 --spend')).rejects.toThrow(/did not say what it billed/);
  });

  it('is kept for a refused clip, and stops the next one when it is too high', async () => {
    fal.result = () =>
      json({ detail: [{ type: 'content_policy_violation' }] }, 422, {
        'x-fal-billable-units': '40',
      });
    await run('run cat:h3 --spend');
    expect(ledger().entries[0]).toMatchObject({ state: 'failed', billed: usd(1) });
    await expect(run('run lake:h3 --spend')).rejects.toThrow(/more than the/);
  });

  it('survives a failed download', async () => {
    fal.file = () => new Response('', { status: 500 });
    await expect(run('run cat:h3 --spend')).rejects.toThrow(/cannot download/);
    fal.file = () => new Response('the clip');
    await run('resume');
    expect(ledger().entries[0]).toMatchObject({ state: 'done', billed: usd(0.075) });
  });
});

describe('when something goes wrong', () => {
  it.each([
    ['is lost', lost],
    ['is a server error', () => json({}, 502)],
    ['has no id', () => json({})],
    ['has an odd id', () => json({ request_id: '../../x' })],
    ['proves nothing', () => json({}, 408)],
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

  it.each(/** @type {const} */ (['queue', 'fileHost']))(
    'counts nothing when the sandbox blocks a host: %s',
    async (host) => {
      fal[host] = () => new Response('Respond with: sbx policy approval ls', { status: 403 });
      await expect(run('run cat:h3 --spend')).rejects.toThrow(/sandbox does not allow/);
      expect(ledger().entries).toEqual([]);
    },
  );

  it('still gets a paid file when fal has forgotten the result', async () => {
    fal.file = () => new Response('Respond with: sbx policy approval ls', { status: 403 });
    await expect(run('run cat:h3 --spend')).rejects.toThrow(/sandbox does not allow v3b/);
    fal.result = () => json({}, 404);
    fal.file = () => new Response('the clip');
    await run('resume');
    expect(ledger().entries[0]).toMatchObject({ state: 'done', billableUnits: '3' });
  });

  it('fetches a later result although an earlier request never ends', async () => {
    fal.status = () => json({ status: 'IN_QUEUE' });
    await expect(run('run portrait --spend')).rejects.toThrow(/no result in time/);
    await run('acknowledge 1');
    fal.status = () => json({ status: 'COMPLETED' });
    fal.file = () => new Response('', { status: 500 });
    await expect(run('run cat:h3 --spend')).rejects.toThrow(/cannot download/);
    fal.file = () => new Response('the clip');
    fal.status = () => json({ status: 'IN_QUEUE' });
    await run('acknowledge 2');
    await expect(run('resume')).rejects.toThrow(/request 1: no result in time/);
    expect(ledger().entries.map(({ state }) => state)).toEqual(['submitted', 'done']);
  });

  it('can get the result of a lost answer with the id from the dashboard', async () => {
    fal.submit = lost;
    await expect(run('run cat:h3 --spend')).rejects.toThrow(/no answer/);
    await expect(run('attach 1 ../../x')).rejects.toThrow(/not the id/);
    await run('attach 1 typo');
    await run('attach 1 r1');
    await expect(run('attach 1 r1')).rejects.toThrow(/has this id already/);
    await run('resume');
    expect(ledger().entries[0]?.state).toBe('done');
    await expect(run('attach 1 r1')).rejects.toThrow(/not waiting/);
  });

  it.each([
    ['is not JSON', () => new Response('<html>')],
    [
      'is a server error',
      () => json({ video: { url: 'https://v3b.fal.media/files/b/x/error.mp4' } }, 500),
    ],
    ['has no file', () => json({ video: null })],
  ])('keeps a paid request open when its result %s', async (_name, answer) => {
    fal.result = answer;
    await expect(run('run cat:h3 --spend')).rejects.toThrow();
    expect(ledger().entries[0]?.state).toBe('submitted');
  });

  it('asks again when one answer with the result cannot be read', async () => {
    let asked = 0;
    const { result } = fal;
    fal.result = () => (++asked === 1 ? new Response('<html>') : result());
    await run('run cat:h3 --spend');
    expect(ledger().entries[0]?.state).toBe('done');
  });

  it('records a request that fal says has failed', async () => {
    fal.status = () => json({ status: 'COMPLETED', error: 'x', error_type: 'runner_disconnected' });
    await run('run cat:h3 --spend');
    expect(ledger().entries[0]).toMatchObject({
      state: 'failed',
      error: 'failed: runner_disconnected',
    });
  });

  it('sends nothing while another run holds the lock', async () => {
    writeFileSync(join(dir, 'ledger.json.lock'), 'process 1');
    await expect(run('run cat:h3 --spend')).rejects.toThrow(/lock exists/);
    expect(calls).toEqual([]);
  });

  it('does not repeat everything at once', async () => {
    await expect(run('run all --repeat --spend')).rejects.toThrow(/takes one clip/);
    expect(calls).toEqual([]);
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
      if (allowed) expect(init?.redirect).toBe('error');
    }
  });

  it('does not go to an address outside the queue that stands in the ledger', async () => {
    fal.status = () => json({ status: 'IN_QUEUE' });
    await expect(run('run cat:h3 --spend')).rejects.toThrow();
    const path = join(dir, 'ledger.json');
    for (const field of ['statusUrl', 'responseUrl']) {
      const text = readFileSync(path, 'utf8');
      writeFileSync(
        path,
        text.replace(new RegExp(`("${field}": ")[^"]+`), '$1https://example.com/'),
      );
      calls = [];
      await expect(run('resume')).rejects.toThrow(/outside the queue/);
      expect(calls).toEqual([]);
      writeFileSync(path, text);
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

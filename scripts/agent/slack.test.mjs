import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inspect } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { postMessage, readWebhook } from './slack.mjs';

// Built from parts, so that secret scanners do not take it for a real webhook.
const SECRET = ['T000', 'B000', 'not-a-real-one'].join('/');
const URL = `https://hooks.slack.com/services/${SECRET}`;

let dir = '';
/** @param {string} content */
const store = (content) => writeFileSync(join(dir, 'slack-webhook'), content, { mode: 0o600 });

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'slack-'));
  store(`${URL}\n`);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/**
 * The error of a failed post, checked to not contain the webhook anywhere, `cause` included.
 * @param {typeof globalThis.fetch} fetch
 */
async function failure(fetch, message = 'hello') {
  const error = await postMessage({ dir, message, fetch }).then(
    () => undefined,
    (reason) => reason,
  );
  expect(error).toBeInstanceOf(Error);
  expect(inspect(error, { depth: null, showHidden: true })).not.toContain(SECRET);
  return error.message;
}

describe('readWebhook', () => {
  it('returns the stored URL without the line break', () => {
    expect(readWebhook(dir)).toBe(URL);
  });

  it.each([
    `http://hooks.slack.com/services/${SECRET}`,
    `https://hooks.slack.com.example.com/services/${SECRET}`,
    `https://hooks.slack.com@example.com/services/${SECRET}`,
    `https://example.com/https://hooks.slack.com/services/${SECRET}`,
    `https://hooks.slack.com/workflows/${SECRET}`,
    `https://hooks.slack.com/services/../${SECRET}`,
    `https://hooks.slack.com/services/%2e%2e/${SECRET}`,
    `${URL}\n${URL}`,
    'https://hooks.slack.com/services/',
    '',
  ])('refuses %j and sends nothing', async (content) => {
    store(content);
    const fetch = vi.fn();
    expect(await failure(fetch)).toContain('does not hold a https://hooks.slack.com/services/ URL');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('says which file is missing', () => {
    rmSync(join(dir, 'slack-webhook'));
    expect(() => readWebhook(dir)).toThrow(`cannot read ${join(dir, 'slack-webhook')}`);
  });

  it.skipIf(process.platform === 'win32')('refuses a file other users can read', () => {
    chmodSync(join(dir, 'slack-webhook'), 0o644);
    expect(() => readWebhook(dir)).toThrow('chmod 600');
  });
});

describe('postMessage', () => {
  it('posts the message as JSON, with a timeout and without redirects', async () => {
    const fetch = vi.fn(async () => new Response('ok'));
    await postMessage({ dir, message: ':eyes: "T-1.1" waits\nhttps://github.com/x\n', fetch });
    expect(fetch).toHaveBeenCalledExactlyOnceWith(URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: ':eyes: "T-1.1" waits\nhttps://github.com/x' }),
      redirect: 'error',
      signal: expect.any(AbortSignal),
    });
  });

  it('escapes control characters, so a title cannot notify the whole channel', async () => {
    /** @type {import('vitest').Mock<typeof globalThis.fetch>} */
    const fetch = vi.fn(async () => new Response('ok'));
    await postMessage({ dir, message: '<!channel> a & b', fetch });
    expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body)).text).toBe(
      '&lt;!channel&gt; a &amp; b',
    );
  });

  it('refuses an empty message', async () => {
    const fetch = vi.fn();
    expect(await failure(fetch, ' \n')).toContain('empty');
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(['no_service', 'No service'])("repeats Slack's error %j", async (body) => {
    const fetch = async () => new Response(body, { status: 404 });
    expect(await failure(fetch)).toBe(`posting failed with status 404: ${body}`);
  });

  it.each([403, 200])('does not repeat an answer that is not from Slack (%i)', async (status) => {
    const fetch = async () => new Response(`Blocked: ${URL}`, { status });
    expect(await failure(fetch)).toContain('sandbox policy');
  });

  it('hides the address when the network fails', async () => {
    const fetch = async () => {
      throw new TypeError(`fetch failed: ${URL}`, { cause: new Error(URL) });
    };
    expect(await failure(fetch)).toBe('no answer from Slack');
  });

  it('says that Slack did not answer in time', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(AbortSignal.abort());
    /** @type {typeof globalThis.fetch} */
    const fetch = async (_url, init) => {
      init?.signal?.throwIfAborted();
      return new Response('the signal was not aborted');
    };
    try {
      expect(await failure(fetch)).toBe('Slack did not answer in time');
    } finally {
      timeout.mockRestore();
    }
  });
});

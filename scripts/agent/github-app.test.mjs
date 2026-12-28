import { createVerify, generateKeyPairSync } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { answerCredential, createAppJwt, getSlug, getToken, isFresh } from './github-app.mjs';

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs1', format: 'pem' }, // the format GitHub hands out
});
const NOW = Date.parse('2026-12-22T12:00:00Z');
const IN_AN_HOUR = '2026-12-22T13:00:00Z';
const GITHUB = 'protocol=https\nhost=github.com\n\n';

let dir = '';
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'github-app-'));
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ clientId: 'Iv1.test' }));
  writeFileSync(join(dir, 'private-key.pem'), privateKey, { mode: 0o600 });
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** @returns {import('vitest').Mock<typeof globalThis.fetch>} */
function fakeGitHub(status = 200) {
  return vi.fn(async (url) =>
    Response.json(
      String(url).endsWith('/installation')
        ? { id: 42 }
        : { token: 'new-token', expires_at: IN_AN_HOUR },
      { status },
    ),
  );
}

describe('createAppJwt', () => {
  it('signs a short-lived token for the App', () => {
    const [header = '', payload = '', signature = ''] = createAppJwt({
      clientId: 'Iv1.test',
      privateKey,
      now: NOW,
    }).split('.');
    const verifier = createVerify('RSA-SHA256').update(`${header}.${payload}`);
    expect(verifier.verify(publicKey, signature, 'base64url')).toBe(true);
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
    expect(claims).toEqual({ iss: 'Iv1.test', iat: NOW / 1000 - 60, exp: NOW / 1000 + 540 });
  });
});

describe('isFresh', () => {
  it.each([
    ['an hour left', { token: 't', expiresAt: IN_AN_HOUR }, true],
    ['ten minutes left', { token: 't', expiresAt: '2026-12-22T12:10:00Z' }, false],
    ['a broken date', { token: 't', expiresAt: 'soon' }, false],
    ['no token', { expiresAt: IN_AN_HOUR }, false],
    ['no cache', undefined, false],
  ])('%s', (_name, value, expected) => {
    expect(isFresh(value, NOW)).toBe(expected);
  });
});

describe('getToken', () => {
  it('asks for a token limited to this repository and caches it for the user only', async () => {
    const fetch = fakeGitHub();
    expect((await getToken({ dir, now: NOW, fetch })).token).toBe('new-token');
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      'https://api.github.com/repos/deysan/loopsnap/installation',
      'https://api.github.com/app/installations/42/access_tokens',
    ]);
    expect(JSON.parse(String(fetch.mock.calls[1]?.[1]?.body))).toEqual({
      repositories: ['loopsnap'],
    });
    if (process.platform !== 'win32') {
      expect(statSync(join(dir, 'token.json')).mode & 0o777).toBe(0o600);
    }

    await getToken({ dir, now: NOW, fetch });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('renews a token that is about to expire', async () => {
    const old = { token: 'old', expiresAt: '2026-12-22T12:05:00Z' };
    writeFileSync(join(dir, 'token.json'), JSON.stringify(old));
    expect((await getToken({ dir, now: NOW, fetch: fakeGitHub() })).token).toBe('new-token');
  });

  it('names the failed step and caches nothing', async () => {
    await expect(getToken({ dir, now: NOW, fetch: fakeGitHub(401) })).rejects.toThrow(
      'finding the App installation failed: GitHub answered 401',
    );
    expect(existsSync(join(dir, 'token.json'))).toBe(false);
  });

  it('names the step when the network fails', async () => {
    const fetch = vi.fn().mockRejectedValue(new TypeError('fetch failed'));
    await expect(getToken({ dir, now: NOW, fetch })).rejects.toThrow(
      'finding the App installation failed: no answer from GitHub',
    );
  });

  it('refuses a config without a client id', async () => {
    writeFileSync(join(dir, 'config.json'), '{}');
    await expect(getToken({ dir, now: NOW, fetch: fakeGitHub() })).rejects.toThrow('clientId');
  });

  it.skipIf(process.platform === 'win32')('refuses a key other users can read', async () => {
    chmodSync(join(dir, 'private-key.pem'), 0o644);
    const fetch = fakeGitHub();
    await expect(getToken({ dir, now: NOW, fetch })).rejects.toThrow('chmod 600');
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('answerCredential', () => {
  it('gives git the token for github.com', async () => {
    const request = { operation: 'get', input: GITHUB, dir, now: NOW, fetch: fakeGitHub() };
    expect(await answerCredential(request)).toBe(
      `username=x-access-token\npassword=new-token\npassword_expiry_utc=${Date.parse(IN_AN_HOUR) / 1000}\n`,
    );
  });

  it.each(['protocol=https\nhost=example.com\n', 'protocol=http\nhost=github.com\n'])(
    'answers nothing for %j',
    async (input) => {
      const fetch = fakeGitHub();
      expect(await answerCredential({ operation: 'get', input, dir, now: NOW, fetch })).toBe('');
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it('drops the cached token when GitHub refuses it, and ignores store', async () => {
    const cache = join(dir, 'token.json');
    writeFileSync(cache, JSON.stringify({ token: 'revoked', expiresAt: IN_AN_HOUR }));
    await answerCredential({ operation: 'store', input: GITHUB, dir });
    expect(readFileSync(cache, 'utf8')).toContain('revoked');
    await answerCredential({ operation: 'erase', input: GITHUB, dir });
    expect(existsSync(cache)).toBe(false);
  });
});

describe('getSlug', () => {
  it('asks as the App itself and returns its name', async () => {
    const fetch = vi.fn(async () => Response.json({ slug: 'some-agent' }));
    await expect(getSlug({ dir, now: NOW, fetch })).resolves.toBe('some-agent');
    expect(fetch).toHaveBeenCalledWith('https://api.github.com/app', expect.anything());
  });

  it('refuses an answer without a name', async () => {
    const fetch = vi.fn(async () => Response.json({}));
    await expect(getSlug({ dir, now: NOW, fetch })).rejects.toThrow('no App slug');
  });
});

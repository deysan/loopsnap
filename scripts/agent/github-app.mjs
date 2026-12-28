// The agent's own GitHub identity: turns the GitHub App's private key into an installation token
// (one hour, this repository only) for `git` and `gh`. Setup: docs/runbooks/agent-identity.md.
//
//   node scripts/agent/github-app.mjs token              prints a valid token (for GH_TOKEN)
//   node scripts/agent/github-app.mjs credential <op>    git credential helper (get | store | erase)
//   node scripts/agent/github-app.mjs slug               the App's name in its address (for the commit author)
//
// Reads `config.json` ({ "clientId": "..." }) and `private-key.pem` from ~/.config/loopsnap-agent
// in the home folder, outside the repo. The token is cached there and renewed before it expires.
// Only Node built-ins: git calls it before `pnpm install` has run.
import { createSign } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const OWNER = 'deysan';
export const REPO = 'loopsnap';
export const API = 'https://api.github.com';
/** Renew this long before expiry, so that a long push or CI watch does not outlive its token. */
const RENEW_BEFORE_MS = 15 * 60 * 1000;

/** @typedef {{ token: string, expiresAt: string }} InstallationToken */

/**
 * The App's JWT (RS256). `iat` is a minute back to tolerate clock drift; GitHub's limit is 10 minutes.
 * @param {{ clientId: string, privateKey: string, now: number }} input `now` in milliseconds
 */
export function createAppJwt({ clientId, privateKey, now }) {
  const seconds = Math.floor(now / 1000);
  /** @param {object} value */
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const body = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode({
    iat: seconds - 60,
    exp: seconds + 9 * 60,
    iss: clientId,
  })}`;
  const signature = createSign('RSA-SHA256').update(body).sign(privateKey, 'base64url');
  return `${body}.${signature}`;
}

/**
 * @param {unknown} value
 * @param {number} now
 * @returns {value is InstallationToken}
 */
export function isFresh(value, now) {
  if (typeof value !== 'object' || value === null) return false;
  const { token, expiresAt } = /** @type {Record<string, unknown>} */ (value);
  if (typeof token !== 'string' || token === '' || typeof expiresAt !== 'string') return false;
  // An unparsable date gives NaN, and every comparison with NaN is false.
  return Date.parse(expiresAt) - now > RENEW_BEFORE_MS;
}

/**
 * GitHub's API as the App itself, not as its installation. Errors name the step and the status,
 * never the JWT.
 * @param {{ clientId: string, privateKey: string, now: number, fetch: typeof globalThis.fetch }} input
 */
export function createAppClient({ clientId, privateKey, now, fetch }) {
  const jwt = createAppJwt({ clientId, privateKey, now });
  /**
   * @param {string} step
   * @param {string} path
   * @param {RequestInit} [init]
   * @returns {Promise<Record<string, unknown>>}
   */
  return async (step, path, init = {}) => {
    const response = await fetch(`${API}${path}`, {
      ...init,
      signal: AbortSignal.timeout(15_000),
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${jwt}`,
        'Content-Type': 'application/json',
        'User-Agent': 'agent-github-app',
      },
    }).catch((/** @type {unknown} */ cause) => {
      throw new Error(`${step} failed: no answer from GitHub`, { cause });
    });
    if (!response.ok) throw new Error(`${step} failed: GitHub answered ${response.status}`);
    return /** @type {Record<string, unknown>} */ (await response.json());
  };
}

/**
 * The App's installation on this repository: its id and permissions.
 * @param {ReturnType<typeof createAppClient>} call
 */
export const findInstallation = (call) =>
  call('finding the App installation', `/repos/${OWNER}/${REPO}/installation`);

/**
 * Asks GitHub for a new token.
 * @param {Parameters<typeof createAppClient>[0]} input
 * @returns {Promise<InstallationToken>}
 */
export async function requestToken(input) {
  const call = createAppClient(input);
  const installation = await findInstallation(call);
  if (typeof installation.id !== 'number') throw new Error('GitHub sent no installation id');
  const created = await call(
    'creating the installation token',
    `/app/installations/${installation.id}/access_tokens`,
    { method: 'POST', body: JSON.stringify({ repositories: [REPO] }) },
  );
  if (typeof created.token !== 'string' || typeof created.expires_at !== 'string') {
    throw new Error('GitHub sent no installation token');
  }
  return { token: created.token, expiresAt: created.expires_at };
}

/** @param {string} path */
function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return undefined;
  }
}

/** @param {string} dir */
const cachePath = (dir) => join(dir, 'token.json');

/**
 * The Client ID and the private key from the config folder.
 * @param {string} dir
 */
export function readIdentity(dir) {
  const clientId = readJson(join(dir, 'config.json'))?.clientId;
  if (typeof clientId !== 'string' || clientId === '') {
    throw new Error(`no "clientId" in ${join(dir, 'config.json')}`);
  }
  const keyPath = join(dir, 'private-key.pem');
  // Windows has no such mode bits.
  if (process.platform !== 'win32' && (statSync(keyPath).mode & 0o077) !== 0) {
    throw new Error(`${keyPath} is readable by other users: run chmod 600 on it`);
  }
  return { clientId, privateKey: readFileSync(keyPath, 'utf8') };
}

/**
 * The cached token, or a new one.
 * @param {{ dir: string, now?: number, fetch?: typeof globalThis.fetch }} input
 * @returns {Promise<InstallationToken>}
 */
export async function getToken({ dir, now = Date.now(), fetch = globalThis.fetch }) {
  const cached = readJson(cachePath(dir));
  if (isFresh(cached, now)) return cached;

  const token = await requestToken({ ...readIdentity(dir), now, fetch });

  // Write, then rename: a parallel git or gh never reads half a file.
  const temporary = `${cachePath(dir)}.${process.pid}`;
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeFileSync(temporary, JSON.stringify(token), { mode: 0o600 });
  renameSync(temporary, cachePath(dir));
  return token;
}

/**
 * The git credential protocol: `key=value` lines in, `key=value` lines out. Answers only for
 * https://github.com, so no other host ever gets the token.
 * @param {{ operation: string, input: string, dir: string, now?: number, fetch?: typeof globalThis.fetch }} request
 */
export async function answerCredential({ operation, input, dir, now, fetch }) {
  const lines = input.split('\n');
  if (!lines.includes('protocol=https') || !lines.includes('host=github.com')) return '';
  // GitHub refused the token (revoked, or the App's permissions changed): ask for a new one next time.
  if (operation === 'erase') rmSync(cachePath(dir), { force: true });
  if (operation !== 'get') return '';
  const { token, expiresAt } = await getToken({ dir, now, fetch });
  const expiry = Math.floor(Date.parse(expiresAt) / 1000);
  return `username=x-access-token\npassword=${token}\npassword_expiry_utc=${expiry}\n`;
}

/**
 * The App's name in its address: the bot's login is `<slug>[bot]`.
 * @param {{ dir: string, now?: number, fetch?: typeof globalThis.fetch }} input
 */
export async function getSlug({ dir, now = Date.now(), fetch = globalThis.fetch }) {
  const client = createAppClient({ ...readIdentity(dir), now, fetch });
  const { slug } = await client('reading the App', '/app');
  if (typeof slug !== 'string' || slug === '') throw new Error('GitHub sent no App slug');
  return slug;
}

export const IDENTITY_DIR = join(homedir(), '.config', 'loopsnap-agent');

async function main() {
  const dir = IDENTITY_DIR;
  const [command, operation = ''] = process.argv.slice(2);
  if (command === 'token') {
    process.stdout.write(`${(await getToken({ dir })).token}\n`);
  } else if (command === 'credential') {
    const input = readFileSync(0, 'utf8');
    process.stdout.write(await answerCredential({ operation, input, dir }));
  } else if (command === 'slug') {
    process.stdout.write(`${await getSlug({ dir })}\n`);
  } else {
    throw new Error('usage: github-app.mjs token | credential <get|store|erase> | slug');
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((error) => {
    process.stderr.write(`github-app: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}

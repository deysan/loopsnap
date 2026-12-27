// Posts one message to the human's Slack channel as the agent's own Slack app, not as the human.
// When to post and what: docs/workflow.md. Setup: docs/runbooks/agent-identity.md.
//
//   node scripts/agent/slack.mjs <<'MSG'
//   :eyes: T-x.y waits for your merge: ...
//   MSG
//
// Inside a step of the ticket driver the command refuses: the driver posts by itself.
//
// The webhook URL is a secret: whoever has it can post to the channel. It is read from
// ~/.config/loopsnap-agent/slack-webhook and never printed, so errors carry no `cause`: the errors
// of `fetch` and `URL` can contain the address.
import { readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { refuseInDriverStep } from './driver-step.mjs';
import { IDENTITY_DIR } from './github-app.mjs';

/** No dots, `%`, `?` or `@`: nothing that could lead to another host or path. */
const WEBHOOK_URL = /^https:\/\/hooks\.slack\.com\/services\/[\w/-]+$/;
const TIMEOUT_MS = 15_000;

/**
 * The webhook URL from the config folder.
 * @param {string} dir
 */
export function readWebhook(dir) {
  const path = join(dir, 'slack-webhook');
  let mode;
  let url;
  try {
    mode = statSync(path).mode;
    url = readFileSync(path, 'utf8').trim();
  } catch {
    throw new Error(`cannot read ${path}`);
  }
  // Windows has no such mode bits.
  if (process.platform !== 'win32' && (mode & 0o077) !== 0) {
    throw new Error(`${path} is readable by other users: run chmod 600 on it`);
  }
  if (!WEBHOOK_URL.test(url)) {
    throw new Error(`${path} does not hold a https://hooks.slack.com/services/ URL`);
  }
  return url;
}

/**
 * Slack's three control characters. Escaped, a PR title cannot turn into a link or `<!channel>`;
 * bare URLs still become links.
 * @param {string} text
 */
export const escapeText = (text) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

/**
 * @param {{ dir: string, message: string, fetch?: typeof globalThis.fetch }} input
 */
export async function postMessage({ dir, message, fetch = globalThis.fetch }) {
  const text = message.trim();
  if (text === '') throw new Error('the message on stdin is empty');
  const url = readWebhook(dir);

  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let status;
  let body;
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: escapeText(text) }),
      redirect: 'error', // never send the message anywhere else
      signal,
    });
    status = response.status;
    body = (await response.text()).trim();
  } catch {
    throw new Error(signal.aborted ? 'Slack did not answer in time' : 'no answer from Slack');
  }
  if (status === 200 && body === 'ok') return;
  // Slack answers with a short code such as `no_service` or `No service`. Other text is not repeated: it may come
  // from the sandbox proxy, and it could quote the request.
  const reason = /^[a-z_ ]{1,60}$/i.test(body)
    ? body
    : 'not an answer of Slack itself, check that the sandbox policy allows hooks.slack.com';
  throw new Error(`posting failed with status ${status}: ${reason}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    refuseInDriverStep('slack.mjs');
    await postMessage({ dir: IDENTITY_DIR, message: readFileSync(0, 'utf8') });
    process.stdout.write('posted to Slack\n');
  } catch (error) {
    process.stderr.write(`slack: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}

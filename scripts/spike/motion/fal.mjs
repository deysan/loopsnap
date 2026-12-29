// A small client for the queue of fal.ai: https://fal.ai/docs/documentation/model-apis/inference/queue
// Without the SDK, because the SDK repeats requests by itself and here each one costs money.
//
// The key is read from a file and goes only to queue.fal.run and api.fal.ai. No error contains it, or
// the text of an answer: an answer can quote the request.
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { formatUsd, usd } from './models.mjs';

const QUEUE = 'https://queue.fal.run/';
const ESTIMATE = 'https://api.fal.ai/v1/models/pricing/estimate?expand=account_pricing';
const PRICES = 'https://api.fal.ai/v1/models/pricing?endpoint_id=';
/** How fal says that it has no estimate for an endpoint. */
const NO_ESTIMATE = new Set(['estimate_unavailable', 'not_supported']);
/** Where fal stores results. Both are in its documentation. */
const FILE_HOSTS = ['https://v3.fal.media/', 'https://v3b.fal.media/'];
/** With these, fal has surely not taken the request. Others, such as 408, prove nothing. */
const REFUSALS = new Set([400, 401, 402, 403, 404, 422, 429]);
const REQUEST_TIMEOUT_MS = 60_000;
const MAX_FILE_BYTES = 100 * 1024 * 1024;

/** @typedef {typeof globalThis.fetch} Fetch */

/** fal has refused or failed the request: there will be no result. */
export class RequestFailed extends Error {
  /**
   * @param {string} message
   * @param {string} [billableUnits] a refused request can have a bill, too
   */
  constructor(message, billableUnits) {
    super(message);
    this.billableUnits = billableUnits;
  }
}

/** @param {string} dir */
export function readKey(dir) {
  const path = join(dir, 'fal-key');
  let mode;
  let key;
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
  if (!/^[\w:.-]{20,300}$/.test(key)) throw new Error(`${path} does not hold one fal key`);
  return key;
}

/**
 * @param {number} status
 * @param {string} text
 * @param {string} url
 */
function checkSandbox(status, text, url) {
  if (status === 403 && /sbx policy|network policy|local rule|org policy/i.test(text)) {
    throw new Error(`the sandbox does not allow ${new URL(url).host}`);
  }
}

/**
 * @param {Fetch} fetch
 * @param {string} url
 * @param {RequestInit} init
 * @returns {Promise<{ status: number, headers: Headers, body: any }>} `any`: JSON of an answer, each
 *   caller checks the fields it uses. `undefined` when it is not JSON.
 */
async function call(fetch, url, init) {
  let response;
  let text;
  try {
    response = await fetch(url, {
      ...init,
      redirect: 'error', // never take the key anywhere else
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    text = await response.text();
  } catch {
    throw new Error(`no answer from ${new URL(url).host}`);
  }
  checkSandbox(response.status, text, url);
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = undefined;
  }
  return { status: response.status, headers: response.headers, body };
}

/** @param {string} key */
const authorization = (key) => ({ Authorization: `Key ${key}` });

/**
 * A short machine-readable reason from an answer, never its free text.
 * @param {any} body `any`: unchecked JSON
 */
function reasonOf(body) {
  const type = Array.isArray(body?.detail) ? body.detail[0]?.type : body?.error_type;
  return typeof type === 'string' && /^[\w.]{1,60}$/.test(type) ? type : 'no reason given';
}

/**
 * Fails when the sandbox blocks a host that is needed after paying. It sends no key and starts nothing.
 * @param {Fetch} fetch
 */
export async function checkHosts(fetch) {
  const check = async (/** @type {string} */ url) => {
    let response;
    let text;
    try {
      // Any answer of the host will do, a redirect too.
      const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
      response = await fetch(url, { redirect: 'manual', signal });
      text = await response.text();
    } catch {
      throw new Error(`no answer from ${new URL(url).host}`);
    }
    checkSandbox(response.status, text, url);
  };
  await Promise.all([QUEUE, ...FILE_HOSTS].map(check));
}

/**
 * Whether fal clearly says that it has no estimate for this endpoint. Anything else that is wrong with
 * an estimate must stop the request.
 * @param {any} body `any`: unchecked JSON
 * @param {string} endpoint
 */
function hasNoEstimate(body, endpoint) {
  const [item, ...others] = Array.isArray(body?.items) ? body.items : [];
  return (
    body?.status === 'partial' &&
    others.length === 0 &&
    item?.endpoint_id === endpoint &&
    item.status === 'unavailable' &&
    NO_ESTIMATE.has(item.error?.type) &&
    [body, item].every((part) => part.cost_subtotal === null && part.cost_total === null)
  );
}

/**
 * Fails unless the base price in the price list of fal is exactly the one of the plan.
 * @param {{ fetch: Fetch, key: string, model: import('./models.mjs').Model }} options
 */
async function checkUnitPrice({ fetch, key, model }) {
  const { endpoint, unitPrice, unit } = model;
  if (!unit) return;
  const url = `${PRICES}${encodeURIComponent(endpoint)}`;
  const { status, body } = await call(fetch, url, { headers: authorization(key) });
  const [price, ...others] = status === 200 && Array.isArray(body?.prices) ? body.prices : [];
  if (
    others.length > 0 ||
    price?.endpoint_id !== endpoint ||
    price.unit !== unit ||
    price.currency !== 'USD' ||
    price.unit_price !== unitPrice
  ) {
    throw new Error(`${endpoint}: the price list of fal does not say $${unitPrice} (${unit})`);
  }
}

/**
 * What fal would charge for exactly this request. Free, and it runs nothing. When fal has no estimate
 * for the endpoint, it is the price on the page of the model. The price list must agree in both cases,
 * because the bill is computed from it.
 * @param {{ fetch: Fetch, key: string, model: import('./models.mjs').Model, input: object }} options
 * @returns {Promise<{ estimate: number, estimateFrom: 'fal' | 'list' }>}
 */
export async function estimate({ fetch, key, model, input }) {
  const { status, body } = await call(fetch, ESTIMATE, {
    method: 'POST',
    headers: { ...authorization(key), 'Content-Type': 'application/json' },
    body: JSON.stringify({ items: [{ endpoint_id: model.endpoint, input }] }),
  });
  if (status !== 200) throw new Error(`no estimate for ${model.endpoint}: status ${status}`);
  if (model.listPrice !== undefined && hasNoEstimate(body, model.endpoint)) {
    await checkUnitPrice({ fetch, key, model });
    return { estimate: model.listPrice, estimateFrom: 'list' };
  }
  const range = body?.status === 'partial' ? model.partial : { min: 0, max: model.maxEstimate };
  const isPriced = body?.status === 'complete' || body?.status === 'partial';
  // The list price and the price after discounts: the higher one counts.
  const amounts = [body?.cost_subtotal, body?.cost_total]
    .filter((amount) => amount !== null && amount !== undefined)
    .map(Number);
  if (
    !isPriced ||
    !range ||
    body?.currency !== 'USD' ||
    amounts.length === 0 ||
    !amounts.every((amount) => Number.isFinite(amount) && amount > 0)
  ) {
    throw new Error(`fal cannot price ${model.endpoint}: the request is not sent`);
  }
  const price = usd(Math.max(...amounts));
  if (price < range.min || price > range.max) {
    throw new Error(
      `${model.endpoint}: fal announces ${formatUsd(price)}, the plan expects ${formatUsd(range.min)} to ${formatUsd(range.max)}`,
    );
  }
  await checkUnitPrice({ fetch, key, model });
  return { estimate: price, estimateFrom: 'fal' };
}

/** @param {string} url */
function queueUrl(url) {
  if (!url.startsWith(QUEUE)) throw new Error('this address is outside the queue of fal');
  return url;
}

/**
 * The addresses of a request. Those from the answer count only when they are in the queue and belong to
 * this request: an odd one must neither get the key nor lose the request. Otherwise they are built the
 * way the documentation says, from the owner and the app.
 * @param {import('./models.mjs').Model} model
 * @param {string} requestId
 * @param {{ status_url?: unknown, response_url?: unknown }} [answer]
 */
export function requestUrls(model, requestId, answer = {}) {
  if (!/^[\w-]{1,100}$/.test(requestId)) throw new Error('this is not the id of a request');
  const app = model.endpoint.split('/').slice(0, 2).join('/');
  const end = `/requests/${requestId}`;
  const pick = (/** @type {unknown} */ url, /** @type {string} */ ending) =>
    typeof url === 'string' && url.startsWith(QUEUE) && url.endsWith(ending)
      ? url
      : `${QUEUE}${app}${ending}`;
  return {
    requestId,
    statusUrl: pick(answer.status_url, `${end}/status`),
    responseUrl: pick(answer.response_url, end),
  };
}

/**
 * Sends the request, once. `RequestFailed` means that fal refused it. Any other error means that
 * nobody knows whether fal has it: never send it again.
 * @param {{ fetch: Fetch, key: string, model: import('./models.mjs').Model, input: object }} options
 */
export async function submit({ fetch, key, model, input }) {
  const { status, body } = await call(fetch, `${QUEUE}${model.endpoint}`, {
    method: 'POST',
    headers: {
      ...authorization(key),
      'Content-Type': 'application/json',
      'X-Fal-Store-IO': '0', // keep no copy of the request
      'X-Fal-Object-Lifecycle-Preference': JSON.stringify({ expiration_duration_seconds: 86_400 }),
      'X-Fal-No-Retry': '1',
      'x-app-fal-disable-fallback': 'true', // no other model, which could have another price
      'X-Fal-Request-Start-Timeout': '600',
    },
    body: JSON.stringify(input),
  });
  if (REFUSALS.has(status)) {
    throw new RequestFailed(`refused with status ${status}: ${reasonOf(body)}`);
  }
  if (status < 200 || status >= 300 || typeof body?.request_id !== 'string') {
    throw new Error(`unclear answer to the request: status ${status}`);
  }
  return requestUrls(model, body.request_id, body);
}

/**
 * Waits for the result of a request that fal has. Asking again is free, so lost answers are no problem.
 * @param {{
 *   fetch: Fetch, key: string, statusUrl: string, responseUrl: string,
 *   sleep: (ms: number) => Promise<unknown>, now: () => number, timeoutMs?: number,
 * }} options
 * @returns {Promise<{ url: string, billableUnits?: string }>}
 */
export async function waitForResult(options) {
  const { fetch, key, sleep, now, timeoutMs = 15 * 60_000 } = options;
  const statusUrl = queueUrl(options.statusUrl);
  const responseUrl = queueUrl(options.responseUrl);
  const deadline = now() + timeoutMs;
  const get = (/** @type {string} */ url) =>
    call(fetch, url, { headers: authorization(key) }).catch(() => undefined);

  let completed = false;
  for (; now() < deadline; await sleep(3000)) {
    if (!completed) {
      const answer = await get(statusUrl);
      if (answer?.body?.status !== 'COMPLETED') continue;
      if (answer.body.error || answer.body.error_type) {
        throw new RequestFailed(`failed: ${reasonOf(answer.body)}`);
      }
      completed = true;
    }
    const answer = await get(responseUrl);
    const billableUnits = answer?.headers.get('x-fal-billable-units') ?? undefined;
    if (answer?.status === 422) {
      throw new RequestFailed(`refused: ${reasonOf(answer.body)}`, billableUnits);
    }
    if (answer?.status !== 200 || answer.body === undefined) continue;
    const url = answer.body?.video?.url ?? answer.body?.images?.[0]?.url;
    if (typeof url !== 'string') throw new Error('the result has no file: look at the dashboard');
    return { url, ...(billableUnits && { billableUnits }) };
  }
  throw new Error('no result in time: "resume" asks again, without a new request');
}

/**
 * Downloads a result. Without the key: the file is public by its address.
 * @param {Fetch} fetch
 * @param {string} url
 */
export async function download(fetch, url) {
  const { protocol, hostname } = new URL(url);
  if (protocol !== 'https:' || !/(^|\.)fal\.media$/.test(hostname)) {
    throw new Error('the file is not on the fal CDN');
  }
  let response;
  let bytes;
  try {
    response = await fetch(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (Number(response.headers.get('content-length')) > MAX_FILE_BYTES) throw new Error();
    bytes = Buffer.from(await response.arrayBuffer());
  } catch {
    throw new Error(`cannot download the file from ${hostname}`);
  }
  checkSandbox(response.status, bytes.subarray(0, 1000).toString(), url);
  if (response.status !== 200 || bytes.length === 0) {
    throw new Error(`cannot download the file from ${hostname}: status ${response.status}`);
  }
  return bytes;
}

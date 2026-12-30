import { randomUUID } from 'node:crypto';
import {
  createServer,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';

import type { Fetch } from '../fal-animation.provider.js';
import { MOCK_CLIP } from '../mock-clip.js';

export type FalRoute = 'submit' | 'status' | 'result' | 'cancel' | 'file' | 'prices';

export interface FalRequest {
  route: FalRoute;
  method: string;
  /** The real address that the code asked for. */
  url: string;
  headers: IncomingHttpHeaders;
  body: string;
}

type Handler = (response: ServerResponse, request: FalRequest) => void;

export const FILE_URL = 'https://v3.fal.media/files/a/clip.mp4';

/** A handler that answers with JSON. */
export const json =
  (status: number, body: unknown, headers: Record<string, string> = {}): Handler =>
  (response) => {
    response.writeHead(status, { 'Content-Type': 'application/json', ...headers });
    response.end(JSON.stringify(body));
  };

/** A handler that cuts the connection without an answer. */
export const cut: Handler = (response) => {
  response.destroy();
};

const HANDLERS: Record<FalRoute, Handler> = {
  submit: (response, request) =>
    json(200, { request_id: randomUUID(), status: 'IN_QUEUE' })(response, request),
  status: json(200, { status: 'COMPLETED' }),
  result: json(200, { video: { url: FILE_URL } }, { 'X-Fal-Billable-Units': '9.48933' }),
  cancel: json(400, { status: 'ALREADY_COMPLETED' }),
  file: (response) => {
    response.writeHead(200, { 'Content-Type': 'video/mp4' });
    response.end(MOCK_CLIP);
  },
  prices: json(404, {}),
};

function routeOf(method: string, { host, pathname }: URL): FalRoute | undefined {
  if (host === 'api.fal.ai') return 'prices';
  if (host.endsWith('.fal.media')) return 'file';
  if (host !== 'queue.fal.run') return undefined;
  if (method === 'POST') return 'submit';
  if (method === 'PUT') return pathname.endsWith('/cancel') ? 'cancel' : undefined;
  return pathname.endsWith('/status') ? 'status' : 'result';
}

/**
 * fal.ai on this machine: a real HTTP server, so redirects, cut connections and streams are real, too.
 * Without a change every job is completed at once and has a clip.
 */
export class FakeFal {
  readonly requests: FalRequest[] = [];
  /** Addresses outside fal that the code asked for. They were not reached. */
  readonly strays: string[] = [];
  private readonly handlers = { ...HANDLERS };

  private constructor(private readonly server: Server) {}

  static async start(): Promise<FakeFal> {
    const server = createServer();
    const fake = new FakeFal(server);
    server.on('request', (request, response) => void fake.answer(request, response));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return fake;
  }

  /** From now on, this route answers like that. */
  on(route: FalRoute, handler: Handler): this {
    this.handlers[route] = handler;
    return this;
  }

  sent(route: FalRoute): FalRequest[] {
    return this.requests.filter((request) => request.route === route);
  }

  /** Takes the addresses of fal to this server, and nothing else anywhere. */
  readonly fetch: Fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.protocol !== 'https:' || !routeOf(init?.method ?? 'GET', url)) {
      this.strays.push(url.href);
      return Promise.reject(new TypeError('fetch failed'));
    }
    const { port } = this.server.address() as AddressInfo;
    return fetch(`http://127.0.0.1:${port}/${url.host}${url.pathname}${url.search}`, init);
  };

  async close(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
  }

  private async answer(incoming: IncomingMessage, response: ServerResponse): Promise<void> {
    const { method = 'GET', url = '', headers } = incoming;
    const chunks: Buffer[] = [];
    for await (const chunk of incoming) chunks.push(chunk as Buffer);
    const original = new URL(`https:/${url}`);
    const route = routeOf(method, original);
    if (!route) return cut(response, { route: 'file', method, url, headers, body: '' });
    const request: FalRequest = {
      route,
      method,
      url: original.href,
      headers,
      body: Buffer.concat(chunks).toString('utf8'),
    };
    this.requests.push(request);
    this.handlers[route](response, request);
  }
}

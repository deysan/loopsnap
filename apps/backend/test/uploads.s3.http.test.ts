import { createServer, type RequestListener, type Server } from 'node:http';
import { type AddressInfo, connect, type Socket } from 'node:net';
import { Readable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';

import { type INestApplication, Logger } from '@nestjs/common';
import { ExpressAdapter } from '@nestjs/platform-express';
import type { Express } from 'express';
import sharp from 'sharp';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { S3StorageProvider } from '../src/storage/s3-storage.provider.js';
import { serveS3Files } from '../src/storage/serve-s3-files.js';
import { createApp } from './support/app.js';
import { freshEmail, signUp, TRUSTED_ORIGIN } from './support/auth.js';
import { clientFor, S3Server, sameClient } from './support/storages.js';

// The files of a private bucket, at the same addresses as those of the local folder.

const VIDEO = Buffer.from('0123456789');
/** Express alone, without our app. */
const createExpress = () => new ExpressAdapter().getInstance<Express>();
const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

beforeEach(() => logged.mockClear());

describe('files in S3 over HTTP', () => {
  let server: S3Server;
  let files: Awaited<ReturnType<S3Server['createBucket']>>;
  let app: INestApplication<App>;

  const get = (path: string) => request(app.getHttpServer()).get(path);

  beforeAll(async () => {
    server = await S3Server.start();
    files = await server.createBucket();
    app = await createApp(undefined, [], files.storage);
    await files.storage.save('a.mp4', VIDEO, 'video/mp4');
  });

  afterAll(async () => {
    await app.close();
    await server.stop();
  });

  it('stores an upload in the bucket and serves it without a session, only through the app', async () => {
    const { cookie } = await signUp(app, { email: freshEmail() });
    const photo = sharp({ create: { width: 8, height: 6, channels: 3, background: '#c33' } });

    const uploaded = await request(app.getHttpServer())
      .post('/api/upload/image')
      .set({ Cookie: cookie, Origin: TRUSTED_ORIGIN })
      .attach('image', await photo.png().toBuffer(), {
        filename: 'a.png',
        contentType: 'image/png',
      });

    expect(uploaded.status).toBe(201);
    const { key, url } = uploaded.body as { key: string; url: string };
    expect(url).toBe(`/api/uploads/${key}`);
    expect(await files.names()).toContain(key);

    const response = await get(url).buffer(true);
    expect(response.status).toBe(200);
    expect(response.headers).toMatchObject({
      'content-type': 'image/webp',
      'x-content-type-options': 'nosniff',
      'cache-control': 'public, max-age=31536000, immutable',
      'accept-ranges': 'bytes',
    });
    expect((await sharp(response.body as Buffer).metadata()).format).toBe('webp');
    expect((await fetch(`${files.url}/${key}`)).status).toBe(403);
  });

  it.each([
    ['from the middle', 'bytes=2-4', 'bytes 2-4/10', '234'],
    ['to the end', 'bytes=7-', 'bytes 7-9/10', '789'],
    ['the last bytes', 'bytes=-2', 'bytes 8-9/10', '89'],
  ])('sends a part of a video: %s', async (_name, range, contentRange, text) => {
    const response = await get('/api/uploads/a.mp4').set('Range', range).buffer(true);

    expect(response.status).toBe(206);
    expect(response.headers).toMatchObject({
      'content-range': contentRange,
      'content-length': String(text.length),
      'content-type': 'video/mp4',
    });
    expect((response.body as Buffer).toString()).toBe(text);
  });

  it('answers 416 for a part outside of the file', async () => {
    const response = await get('/api/uploads/a.mp4').set('Range', 'bytes=50-');
    expect(response.status).toBe(416);
    expect(response.headers['content-range']).toBe('bytes */10');
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it.each(['bytes=0-1,4-5', 'lines=1-2', 'bytes=-'])(
    'sends the whole file for the range %s',
    async (range) => {
      const response = await get('/api/uploads/a.mp4').set('Range', range).buffer(true);
      expect(response.status).toBe(200);
      expect((response.body as Buffer).equals(VIDEO)).toBe(true);
    },
  );

  it('answers 304 when the browser has the file already', async () => {
    const etag = (await get('/api/uploads/a.mp4')).headers.etag ?? '';
    expect(etag).toMatch(/^".+"$/);

    for (const known of [etag, `W/${etag}`]) {
      const response = await get('/api/uploads/a.mp4').set('If-None-Match', known);
      expect(response.status).toBe(304);
      expect(response.headers.etag).toBe(etag);
    }
    expect((await get('/api/uploads/a.mp4').set('If-None-Match', '"other"')).status).toBe(200);
  });

  it('answers HEAD without the file', async () => {
    const response = await request(app.getHttpServer()).head('/api/uploads/a.mp4');
    expect(response.status).toBe(200);
    expect(response.headers).toMatchObject({ 'content-length': '10', 'content-type': 'video/mp4' });
    expect((await request(app.getHttpServer()).head('/api/uploads/b.mp4')).status).toBe(404);
  });

  it.each([
    'b.mp4',
    '',
    '.secret.tmp',
    '..%2F..%2Fpackage.json',
    'sub/a.mp4',
    'a%00.mp4',
    `${'a'.repeat(2000)}.webp`,
  ])('answers %j with a JSON 404', async (path) => {
    const response = await get(`/api/uploads/${path}`);
    expect(response.status).toBe(404);
    expect(response.type).toBe('application/json');
    expect(logged).not.toHaveBeenCalled();
  });

  it('answers 404 for a deleted file', async () => {
    await files.storage.save('gone.webp', Buffer.from('a'), 'image/webp');
    expect((await get('/api/uploads/gone.webp')).status).toBe(200);
    await files.storage.delete('gone.webp');
    expect((await get('/api/uploads/gone.webp')).status).toBe(404);
  });

  it('does not take a missing bucket for a missing file', async () => {
    const lost = new S3StorageProvider(sameClient(clientFor(server.endpoint)), 'no-such-bucket');
    const broken = createExpress().use('/api/uploads', serveS3Files(lost));

    const response = await request(broken).get('/api/uploads/a.mp4');

    expect(response.status).toBe(502);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.text).not.toMatch(/no-such-bucket|127\.0\.0\.1|stack/);
    expect(logged.mock.calls).toEqual([['Could not send a.mp4 from S3: NoSuchBucket (404)']]);
    expect((await request(broken).head('/api/uploads/a.mp4')).status).toBe(502);
  });
});

describe('when S3 fails', () => {
  const LIMIT_MS = 300;
  /** More than the buffers between S3 and the browser hold. */
  const LARGE = Buffer.alloc(30 * 1024 * 1024);
  const servers: Server[] = [];
  const readers: Socket[] = [];
  let storage: S3StorageProvider;

  async function listen(listener: RequestListener): Promise<number> {
    const server = createServer(listener);
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return (server.address() as AddressInfo).port;
  }

  /** Our handler in front of an S3 that behaves as the test says. Answers its port. */
  async function serveFrom(
    s3: RequestListener,
    { handler = {}, downloadMs = 10_000 }: { handler?: object; downloadMs?: number } = {},
  ): Promise<number> {
    const endpoint = `http://127.0.0.1:${await listen(s3)}`;
    const serving = clientFor(endpoint, { maxAttempts: 1, requestHandler: handler });
    storage = new S3StorageProvider({ own: clientFor(endpoint), serving }, 'any', 2_000);
    const app = createExpress();
    app.use('/api/uploads', serveS3Files(storage, { answerMs: LIMIT_MS, downloadMs }));
    return listen(app);
  }

  /** An S3 with one large file. It takes everything that it is asked to store or delete. */
  const largeFile: RequestListener = (req, res) => {
    if (req.method === 'GET') {
      res.writeHead(200, { 'Content-Length': LARGE.length }).end(LARGE);
      return;
    }
    req.resume().on('end', () => res.writeHead(req.method === 'DELETE' ? 204 : 200).end());
  };

  /** A browser that asks for the file, reads the start and then nothing more. */
  async function addPausedReader(port: number): Promise<Socket> {
    const browser = connect(port, '127.0.0.1');
    readers.push(browser);
    browser.on('error', () => undefined);
    browser.write('GET /api/uploads/a.gif HTTP/1.1\r\nHost: localhost\r\n\r\n');
    await new Promise((resolve) => browser.once('data', resolve));
    return browser.pause();
  }

  /** The browser reads on, and finds that we have cut the connection before the end. */
  async function expectCut(browser: Socket): Promise<void> {
    let bytes = 0;
    browser.on('data', (data: Buffer) => (bytes += data.length));
    browser.resume();
    await vi.waitFor(() => expect(browser.destroyed).toBe(true), { timeout: 3_000 });
    expect(bytes).toBeLessThan(LARGE.length);
  }

  afterEach(() => {
    for (const reader of readers.splice(0)) reader.destroy();
    for (const server of servers.splice(0)) {
      server.closeAllConnections();
      server.close();
    }
  });

  it.each<[string, RequestListener]>([
    ['refuses us', (_req, res) => void res.writeHead(403).end()],
    ['is broken', (_req, res) => void res.writeHead(500).end()],
    ['never answers', () => undefined],
  ])('answers 502 when it %s', async (_name, s3) => {
    const port = await serveFrom(s3);

    const response = await fetch(`http://127.0.0.1:${port}/api/uploads/a.mp4`);

    expect(response.status).toBe(502);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({
      statusCode: 502,
      message: 'The file could not be loaded',
    });
    expect(logged).toHaveBeenCalledTimes(1);
  });

  it('cuts the connection and logs it when S3 stops in the middle', async () => {
    const port = await serveFrom((_req, res) => {
      res.writeHead(200, { 'Content-Length': 100 }).write('the start');
      setTimeout(() => res.destroy(), 50);
    });

    const response = await fetch(`http://127.0.0.1:${port}/api/uploads/a.mp4`);

    await expect(response.text()).rejects.toThrow();
    await vi.waitFor(() =>
      expect(logged.mock.calls).toEqual([['S3 stopped in the middle of a.mp4']]),
    );
  });

  it('still saves and deletes while slow readers hold every connection for serving', async () => {
    const port = await serveFrom(largeFile, { handler: { httpAgent: { maxSockets: 2 } } });
    for (let index = 0; index < 2; index += 1) await addPausedReader(port);

    // Nothing is left for a third browser, so the two really hold them all.
    expect((await fetch(`http://127.0.0.1:${port}/api/uploads/b.gif`)).status).toBe(502);
    await storage.save('c.webp', Buffer.from('c'), 'image/webp');
    await storage.delete('c.webp');
  });

  it('ends a download that takes too long, without a log', async () => {
    const browser = await addPausedReader(await serveFrom(largeFile, { downloadMs: 200 }));
    await delay(400);

    await expectCut(browser);
    expect(logged).not.toHaveBeenCalled();
  });

  it('does not take a browser that stopped reading for a failure of S3', async () => {
    const port = await serveFrom(largeFile, { handler: { socketTimeout: 200 } });
    const browser = await addPausedReader(port);
    await delay(600);

    await expectCut(browser);
    expect(logged).not.toHaveBeenCalled();
  });

  it.each([
    ['logs a failure of S3', 'Error', 1],
    ['does not log that the connection was silent', 'TimeoutError', 0],
  ])('%s while the browser is behind', async (_name, name, logs) => {
    // A stream of the test instead of a real S3: only so is it sure that the answer waits just then.
    const Body = new Readable({ read: () => undefined });
    Body.push(LARGE);
    const file = { Body, ContentLength: LARGE.length + 1, $metadata: {} };
    const app = createExpress();
    app.use('/api/uploads', serveS3Files({ open: () => Promise.resolve(file as never) }));
    const browser = await addPausedReader(await listen(app));

    Body.destroy(Object.assign(new Error('the connection ended'), { name }));

    await expectCut(browser);
    expect(logged).toHaveBeenCalledTimes(logs);
  });

  it.each([
    ['in the middle of the file', true],
    ['before S3 answers', false],
  ])('ends the request to S3 when the browser leaves %s, without a log', async (_name, sends) => {
    const ended = vi.fn();
    const started = vi.fn();
    const port = await serveFrom((_req, res) => {
      res.on('close', ended);
      if (sends) res.writeHead(200, { 'Content-Length': 100 }).write('the start');
      started();
    });
    const browser = connect(port, '127.0.0.1');
    browser.write('GET /api/uploads/a.mp4 HTTP/1.1\r\nHost: localhost\r\n\r\n');
    if (sends) await new Promise((resolve) => browser.once('data', resolve));
    else await vi.waitFor(() => expect(started).toHaveBeenCalled());

    browser.destroy();

    // Sooner than the limit for the start of an answer.
    await vi.waitFor(() => expect(ended).toHaveBeenCalled(), { timeout: LIMIT_MS - 50 });
    expect(logged).not.toHaveBeenCalled();
  });
});

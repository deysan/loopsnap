import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inspect } from 'node:util';

import { HeadObjectCommand } from '@aws-sdk/client-s3';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { S3StorageProvider } from '../src/storage/s3-storage.provider.js';
import {
  clientFor,
  localFiles,
  RefusingS3,
  S3Server,
  sameClient,
  type TestFiles,
} from './support/storages.js';

// Both providers pass the same tests, so the rest of the app cannot tell them apart.

let server: S3Server;
let root: string;

beforeAll(async () => {
  server = await S3Server.start();
  root = await mkdtemp(join(tmpdir(), 'loopsnap-storage-'));
});

afterAll(async () => {
  await server.stop();
  await rm(root, { recursive: true, force: true });
});

describe.each<[string, () => Promise<TestFiles>]>([
  ['a folder', async () => localFiles(await mkdtemp(join(root, 'files-')))],
  ['an S3 bucket', () => server.createBucket()],
])('a StorageProvider with %s', (_name, create) => {
  let files: TestFiles;

  beforeEach(async () => {
    files = await create();
  });

  const save = (key: string, text: string) =>
    files.storage.save(key, Buffer.from(text), 'image/webp');

  it('stores a file under its key, and nothing else', async () => {
    await save('a.webp', 'bytes');

    expect(await files.names()).toEqual(['a.webp']);
    expect((await files.storage.read('a.webp')).toString()).toBe('bytes');
  });

  it('keeps every byte of a file of several megabytes', async () => {
    const data = Buffer.alloc(6 * 1024 * 1024, 'loop');

    await files.storage.save('a.mp4', data, 'video/mp4');

    expect((await files.storage.read('a.mp4')).equals(data)).toBe(true);
  });

  it('writes a file again under its key', async () => {
    await save('a.webp', 'the old one');
    await save('a.webp', 'new');

    expect((await files.storage.read('a.webp')).toString()).toBe('new');
    expect(await files.names()).toEqual(['a.webp']);
  });

  it('fails to read a file that is not there', async () => {
    await expect(files.storage.read('b.webp')).rejects.toThrow();
  });

  it('deletes only the file under the key, and does not mind a missing one', async () => {
    await save('a.webp', 'a');
    await save('b.webp', 'b');

    await files.storage.delete('a.webp');
    await files.storage.delete('a.webp');

    expect(await files.names()).toEqual(['b.webp']);
  });

  it.each(['', '../a.webp', 'sub/a.webp', '.hidden.webp', 'a\\b.webp'])(
    'refuses %j, which is not a bare file name',
    async (key) => {
      await expect(save(key, 'x')).rejects.toThrow(/Not a storage key/);
      await expect(files.storage.read(key)).rejects.toThrow(/Not a storage key/);
      await expect(files.storage.delete(key)).rejects.toThrow(/Not a storage key/);
    },
  );

  it('gives addresses of the app, encoded', () => {
    expect(files.storage.publicUrl('a.webp')).toBe('/api/uploads/a.webp');
    expect(files.storage.publicUrl('a b?.webp')).toBe('/api/uploads/a%20b%3F.webp');
  });
});

describe('S3StorageProvider', () => {
  it('stores the type and how long a browser may keep the file', async () => {
    const { storage, bucket } = await server.createBucket();
    await storage.save('a.mp4', Buffer.from('a'), 'video/mp4');

    const head = await clientFor(server.endpoint).send(
      new HeadObjectCommand({ Bucket: bucket, Key: 'a.mp4' }),
    );

    expect(head).toMatchObject({
      ContentType: 'video/mp4',
      CacheControl: 'public, max-age=31536000, immutable',
    });
  });

  it('keeps the bucket private: its own address answers 403', async () => {
    const { storage, url } = await server.createBucket();
    await storage.save('a.webp', Buffer.from('a'), 'image/webp');

    expect((await fetch(`${url}/a.webp`)).status).toBe(403);
    expect((await fetch(url)).status).toBe(403);
  });

  it('fails with a wrong key instead of saying that there is no file', async () => {
    const { bucket } = await server.createBucket();
    const client = clientFor(server.endpoint, {
      credentials: { accessKeyId: 'test-only-access', secretAccessKey: 'wrong' },
    });
    const stranger = new S3StorageProvider(sameClient(client), bucket);

    await expect(stranger.delete('a.webp')).rejects.toMatchObject({
      name: 'SignatureDoesNotMatch',
      status: 403,
    });
  });

  it('names an error of the network by its code', async () => {
    const storage = new S3StorageProvider(sameClient(clientFor('http://127.0.0.1:1')), 'any');

    await expect(storage.read('a.webp')).rejects.toThrow(
      /^S3 could not read a file: ECONNREFUSED \(no status\)$/,
    );
  });

  describe('when S3 refuses', () => {
    let refusing: RefusingS3;

    beforeAll(async () => {
      refusing = await RefusingS3.start();
    });

    afterAll(() => refusing.stop());

    it.each<[string, () => Promise<unknown>]>([
      ['save', () => refusing.storage.save('a.webp', Buffer.from('a'), 'image/webp')],
      ['read', () => refusing.storage.read('a.webp')],
      ['delete', () => refusing.storage.delete('a.webp')],
    ])('%s tells only the operation, the name and the status', async (operation, run) => {
      const error: unknown = await run().catch((reason: unknown) => reason);

      expect(error).toMatchObject({
        message: `S3 could not ${operation} a file: AccessDenied (403)`,
        ...{ name: 'AccessDenied', status: 403, operation },
      });
      // All that a logger could find in it, also a cause or a hidden property.
      expect(inspect(error, { depth: null, showHidden: true })).not.toMatch(refusing.secrets);
    });
  });

  describe('when S3 hangs', () => {
    const LIMIT_MS = 300;
    let hanging: Server;
    let sendsHeaders: boolean;
    let storage: S3StorageProvider;

    beforeEach(async () => {
      sendsHeaders = false;
      hanging = createServer((_req, res) => {
        if (sendsHeaders) res.writeHead(200, { 'Content-Length': 100 }).write('the start');
      });
      await new Promise<void>((resolve) => hanging.listen(0, '127.0.0.1', resolve));
      const { port } = hanging.address() as AddressInfo;
      const client = clientFor(`http://127.0.0.1:${port}`);
      storage = new S3StorageProvider(sameClient(client), 'any', LIMIT_MS);
    });

    afterEach(() => {
      hanging.closeAllConnections();
      hanging.close();
    });

    it.each<[string, () => Promise<unknown>]>([
      ['save', () => storage.save('a.webp', Buffer.from('a'), 'image/webp')],
      ['read', () => storage.read('a.webp')],
      ['delete', () => storage.delete('a.webp')],
    ])('%s ends with an error in time, with all retries', async (_name, run) => {
      const startedAt = Date.now();
      await expect(run()).rejects.toMatchObject({ name: 'TimeoutError' });
      expect(Date.now() - startedAt).toBeLessThan(LIMIT_MS + 1_000);
    });

    it('read also ends when the file stops in the middle', async () => {
      sendsHeaders = true;
      const startedAt = Date.now();
      await expect(storage.read('a.webp')).rejects.toMatchObject({ name: 'TimeoutError' });
      expect(Date.now() - startedAt).toBeLessThan(LIMIT_MS + 1_000);
    });
  });
});

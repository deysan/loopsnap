import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';

import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { imageKeySchema } from '@repo/trpc/schemas';
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import request, { type Test as SupertestRequest } from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { Env } from '../src/config/env.js';
import { DATABASE, type Database } from '../src/database/database.tokens.js';
import { upload, user } from '../src/database/schema.js';
import { createApp } from './support/app.js';
import { TRUSTED_ORIGIN, UNTRUSTED_ORIGIN, freshEmail, signUp } from './support/auth.js';

const EXIF_HEADER = Buffer.from('Exif\0\0', 'latin1');

type TestFile = { name: string; type: string; data: Buffer };

const png = (width = 8, height = 6): Promise<Buffer> =>
  sharp({ create: { width, height, channels: 3, background: '#c33' } })
    .png()
    .toBuffer();

/** A PNG over 5 MiB: random pixels do not compress. */
async function bigPng(): Promise<Buffer> {
  const width = 1400;
  const pixels = Buffer.alloc(width * width * 3);
  for (let i = 0; i < pixels.length; i += 1) pixels[i] = Math.floor(Math.random() * 256);
  return sharp(pixels, { raw: { width, height: width, channels: 3 } })
    .png({ compressionLevel: 0 })
    .toBuffer();
}

/** A few-hundred-byte PNG whose header claims 30 000 × 30 000 pixels. */
function hugeHeaderPng(): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    return Buffer.concat([length, Buffer.from(type, 'latin1'), data, Buffer.alloc(4)]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(30_000, 0);
  header.writeUInt32BE(30_000, 4);
  header.writeUInt8(8, 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.alloc(1024))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** The response carries no stack trace, file paths or other internals. */
function expectShortJsonError(response: request.Response, status: number, message: RegExp): void {
  expect(response.status).toBe(status);
  expect(response.type).toBe('application/json');
  const body = response.body as { statusCode: number; message: string };
  expect(body.statusCode).toBe(status);
  expect(body.message).toMatch(message);
  expect(response.text).not.toMatch(/node_modules|\/src\/|\.ts\b|at \w+ \(|stack/);
}

describe('image uploads over HTTP', () => {
  let app: INestApplication<App>;
  let db: Database;
  let cookie: string;
  let userId: string;
  let uploadDir: string;

  beforeAll(async () => {
    app = await createApp();
    db = app.get(DATABASE);
    uploadDir = app.get(ConfigService<Env, true>).get('UPLOAD_DIR', { infer: true });
    const signedUp = await signUp(app, { email: freshEmail() });
    cookie = signedUp.cookie;
    const [row] = await db.select({ id: user.id }).from(user).where(eq(user.email, signedUp.email));
    userId = row?.id ?? '';
  });

  afterAll(async () => {
    await app.close();
    // Only this file writes to the test folder (vitest.config.ts); leave nothing behind.
    await rm(uploadDir, { recursive: true, force: true });
  });

  function post(file: TestFile | null, options: { origin?: string | null; field?: string } = {}) {
    let req: SupertestRequest = request(app.getHttpServer())
      .post('/api/upload/image')
      .set('Cookie', cookie);
    const origin = options.origin === undefined ? TRUSTED_ORIGIN : options.origin;
    if (origin !== null) req = req.set('Origin', origin);
    if (file === null) return req.field('caption', 'no file attached');
    return req.attach(options.field ?? 'image', file.data, {
      filename: file.name,
      contentType: file.type,
    });
  }

  describe('accepted images', () => {
    it.each([
      ['PNG', 'a.png', 'image/png', () => png()],
      [
        'JPEG',
        'b.jpg',
        'image/jpeg',
        () =>
          sharp(Buffer.alloc(8 * 6 * 3, 90), { raw: { width: 8, height: 6, channels: 3 } })
            .jpeg()
            .toBuffer(),
      ],
      [
        'WebP',
        'c.webp',
        'image/webp',
        () =>
          sharp(Buffer.alloc(8 * 6 * 3, 90), { raw: { width: 8, height: 6, channels: 3 } })
            .webp()
            .toBuffer(),
      ],
      [
        'GIF',
        'd.gif',
        'image/gif',
        () =>
          sharp(Buffer.alloc(8 * 6 * 3, 90), { raw: { width: 8, height: 6, channels: 3 } })
            .gif()
            .toBuffer(),
      ],
    ])(
      'stores a %s as WebP, records its uploader and answers 201 with key and url',
      async (_n, name, type, make) => {
        const response = await post({ name, type, data: await make() });

        expect(response.status).toBe(201);
        const body = response.body as { key: string; url: string };
        expect(imageKeySchema.parse(body.key)).toMatch(/^[0-9a-f-]{36}\.webp$/);
        expect(body.url).toBe(`/api/uploads/${body.key}`);
        expect(existsSync(join(uploadDir, body.key))).toBe(true);

        const records = await db.select().from(upload).where(eq(upload.key, body.key));
        expect(records).toMatchObject([{ key: body.key, userId }]);
      },
    );
  });

  describe('refused requests', () => {
    it('needs a session: 401 before reading the file', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/upload/image')
        .set('Origin', TRUSTED_ORIGIN)
        .attach('image', await png(), { filename: 'a.png', contentType: 'image/png' });
      expect(response.status).toBe(401);
    });

    it.each([
      ['another origin', UNTRUSTED_ORIGIN],
      ['no origin', null],
    ])('refuses %s with 403', async (_n, origin) => {
      const response = await post(
        { name: 'a.png', type: 'image/png', data: await png() },
        { origin },
      );
      expectShortJsonError(response, 403, /origin/i);
    });

    it.each([
      [
        'a text file sent as a JPEG',
        'photo.jpg',
        'image/jpeg',
        Buffer.from('This is a text file, not a photo.\n'),
      ],
      [
        'an SVG drawing',
        'drawing.svg',
        'image/svg+xml',
        Buffer.from(
          '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>1</script></svg>',
        ),
      ],
      ['an empty file', 'photo.png', 'image/png', Buffer.alloc(0)],
    ])('refuses %s with 400', async (_n, name, type, data) => {
      const response = await post({ name, type, data });
      expectShortJsonError(response, 400, /not a supported image/);
    });

    it('refuses a form without a file with 400', async () => {
      expectShortJsonError(await post(null), 400, /no image file/i);
    });

    it('refuses a file in another field with 400', async () => {
      const response = await post(
        { name: 'a.png', type: 'image/png', data: await png() },
        { field: 'photo' },
      );
      expectShortJsonError(response, 400, /unexpected file field/i);
    });

    it('refuses a file over 5 MiB with 413 "too large"', async () => {
      const data = await bigPng();
      expect(data.length).toBeGreaterThan(5 * 1024 * 1024);
      expectShortJsonError(
        await post({ name: 'big.png', type: 'image/png', data }),
        413,
        /too large/i,
      );
    });

    it('refuses a small PNG that claims 30 000 × 30 000 pixels with 400, and stays up', async () => {
      const response = await post({ name: 'huge.png', type: 'image/png', data: hugeHeaderPng() });
      expectShortJsonError(response, 400, /too large/i);
      expect((await request(app.getHttpServer()).get('/api/health')).status).toBe(200);
    });
  });

  describe('serving stored images', () => {
    it('serves an upload without a session, as WebP, without EXIF, cached for good', async () => {
      const jpeg = await sharp(Buffer.alloc(20 * 10 * 3, 120), {
        raw: { width: 20, height: 10, channels: 3 },
      })
        .jpeg()
        .withExif({ IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '51/1 30/1 0/1' } })
        .toBuffer();
      expect(jpeg.includes(EXIF_HEADER)).toBe(true);
      const { body } = (await post({ name: 'gps.jpg', type: 'image/jpeg', data: jpeg })) as {
        body: { url: string };
      };

      const response = await request(app.getHttpServer()).get(body.url).buffer(true);

      expect(response.status).toBe(200);
      expect(response.headers['content-type']).toBe('image/webp');
      expect(response.headers['x-content-type-options']).toBe('nosniff');
      expect(response.headers['cache-control']).toMatch(/max-age=31536000.*immutable/);
      const bytes = response.body as Buffer;
      expect(bytes.includes(EXIF_HEADER)).toBe(false);
      expect((await sharp(bytes).metadata()).format).toBe('webp');
    });

    it('answers an unknown key with a JSON 404', async () => {
      const response = await request(app.getHttpServer()).get(`/api/uploads/${randomUUID()}.webp`);
      expect(response.status).toBe(404);
      expect(response.type).toBe('application/json');
    });

    it('never serves dot files or anything outside the folder', async () => {
      await mkdir(uploadDir, { recursive: true });
      await writeFile(join(uploadDir, '.secret.tmp'), 'temp');
      for (const path of [
        '/api/uploads/.secret.tmp',
        '/api/uploads/..%2F..%2Fpackage.json',
        '/api/uploads/../package.json',
        '/api/uploads/',
      ]) {
        const response = await request(app.getHttpServer()).get(path);
        expect(response.status, path).toBe(404);
      }
    });
  });
});

import type { Readable } from 'node:stream';

import {
  DeleteObjectCommand,
  GetObjectCommand,
  type GetObjectCommandOutput,
  HeadObjectCommand,
  type HeadObjectCommandOutput,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';

import { assertStorageKey, uploadsPath } from './storage-key.js';
import type { StorageProvider } from './storage.provider.js';

/** A key never changes its content, so browsers and CDNs may keep it for a year. */
export const CACHE_FOR_GOOD = 'public, max-age=31536000, immutable';

/**
 * How long saving, reading or deleting one file may take, with all retries. `StoriesCleanup` deletes
 * a file while it holds a lock, so this must end.
 */
const OPERATION_LIMIT_MS = 30_000;

/** How long a connection may be silent. It also ends a download that a browser has paused. */
const IDLE_LIMIT_MS = 30_000;

/**
 * No credentials here: the SDK looks for them by itself and finds the role of the ECS task. It has no
 * time limits of its own.
 */
export const createS3Client = (region: string): S3Client =>
  new S3Client({
    region,
    requestHandler: { connectionTimeout: 5_000, socketTimeout: IDLE_LIMIT_MS },
  });

/** What a browser asks for besides the key. */
export interface FileRequest {
  /** One range, as in the header `Range`. */
  range?: string | undefined;
  /** An ETag: the file is sent only when it has another one. */
  ifNoneMatch?: string | undefined;
  signal: AbortSignal;
}

/** Files in a private S3 bucket. Browsers get them from our API (`serve-s3-files.ts`, ADR 0018). */
export class S3StorageProvider implements StorageProvider {
  constructor(
    private readonly client: S3Client,
    private readonly bucket: string,
    private readonly limitMs = OPERATION_LIMIT_MS,
  ) {}

  async save(key: string, data: Buffer, contentType: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        ...this.address(key),
        Body: data,
        ContentType: contentType,
        CacheControl: CACHE_FOR_GOOD,
      }),
      this.limit(),
    );
  }

  async read(key: string): Promise<Buffer> {
    // The limit covers the body, too: the signal also ends a download that has begun.
    const { Body } = await this.client.send(new GetObjectCommand(this.address(key)), this.limit());
    if (!Body) throw new Error('S3 sent no body');
    return Buffer.from(await Body.transformToByteArray());
  }

  async delete(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand(this.address(key)), this.limit());
  }

  publicUrl(key: string): string {
    return uploadsPath(key);
  }

  /** The file as a stream. Rejects with the error of S3, also for "not changed" (304). */
  async open(
    key: string,
    { range, ifNoneMatch, signal }: FileRequest,
  ): Promise<GetObjectCommandOutput & { Body: Readable }> {
    const file = await this.client.send(
      new GetObjectCommand({ ...this.address(key), Range: range, IfNoneMatch: ifNoneMatch }),
      { abortSignal: signal },
    );
    // In Node.js the body always is such a stream.
    return file as typeof file & { Body: Readable };
  }

  /** What `open` tells about the file, without its content. */
  describe(
    key: string,
    { ifNoneMatch, signal }: Omit<FileRequest, 'range'>,
  ): Promise<HeadObjectCommandOutput> {
    return this.client.send(
      new HeadObjectCommand({ ...this.address(key), IfNoneMatch: ifNoneMatch }),
      { abortSignal: signal },
    );
  }

  private address(key: string): { Bucket: string; Key: string } {
    assertStorageKey(key);
    return { Bucket: this.bucket, Key: key };
  }

  private limit(): { abortSignal: AbortSignal } {
    return { abortSignal: AbortSignal.timeout(this.limitMs) };
  }
}

import type { Readable } from 'node:stream';

import {
  DeleteObjectCommand,
  GetObjectCommand,
  type GetObjectCommandOutput,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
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
 * Every download holds a connection for as long as the browser takes to read, and needs no session. So
 * serving has connections of its own, more than the 50 of the SDK: slow readers never stop an upload or
 * a cleanup.
 */
const SERVING_CONNECTIONS = 200;

/**
 * No credentials here: the SDK looks for them by itself and finds the role of the ECS task. It has no
 * time limits of its own.
 */
const createClient = (region: string, maxSockets?: number): S3Client => {
  // The address of a local test server is plain HTTP.
  const agents = maxSockets && { httpsAgent: { maxSockets }, httpAgent: { maxSockets } };
  return new S3Client({
    region,
    requestHandler: { connectionTimeout: 5_000, socketTimeout: IDLE_LIMIT_MS, ...agents },
  });
};

export interface S3Clients {
  /** Saves, reads and deletes. */
  own: S3Client;
  /** Sends files to browsers. Never the same one as `own`. */
  serving: S3Client;
}

export const createS3Clients = (region: string): S3Clients => ({
  own: createClient(region),
  serving: createClient(region, SERVING_CONNECTIONS),
});

type Operation = 'save' | 'read' | 'delete';

/** A name or a code, never a sentence. */
const ERROR_NAME = /^\w{1,60}$/;

/**
 * A failed operation, safe to log: what failed, the name of the error and the status. The message of the
 * SDK can name the account, the role and the bucket, so it is left out. The original is not the `cause`
 * either, because loggers can print that, too.
 */
export class S3OperationError extends Error {
  readonly status: number | undefined;

  constructor(
    readonly operation: Operation,
    error: unknown,
    isOutOfTime: boolean,
  ) {
    // When our own limit ends a request, the SDK says `AbortError`. Its own limits are a `TimeoutError`.
    const name = isOutOfTime ? 'TimeoutError' : nameOf(error);
    const status = error instanceof S3ServiceException ? error.$metadata.httpStatusCode : undefined;
    super(`S3 could not ${operation} a file: ${name} (${status ?? 'no status'})`);
    this.name = name;
    this.status = status;
  }
}

/** Errors of the network are all called `Error`; their code says which one it is, like `ECONNREFUSED`. */
function nameOf(error: unknown): string {
  if (!(error instanceof Error)) return 'UnknownError';
  const code = 'code' in error ? error.code : undefined;
  const name = error.name === 'Error' && typeof code === 'string' ? code : error.name;
  return ERROR_NAME.test(name) ? name : 'UnknownError';
}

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
    private readonly clients: S3Clients,
    private readonly bucket: string,
    private readonly limitMs = OPERATION_LIMIT_MS,
  ) {}

  async save(key: string, data: Buffer, contentType: string): Promise<void> {
    const command = new PutObjectCommand({
      ...this.address(key),
      Body: data,
      ContentType: contentType,
      CacheControl: CACHE_FOR_GOOD,
    });
    await this.run('save', (limit) => this.clients.own.send(command, limit));
  }

  async read(key: string): Promise<Buffer> {
    const command = new GetObjectCommand(this.address(key));
    const bytes = await this.run('read', async (limit) => {
      const { Body } = await this.clients.own.send(command, limit);
      // The limit covers the body, too: the signal also ends a download that has begun.
      return Body?.transformToByteArray();
    });
    if (!bytes) throw new Error('S3 sent no body');
    return Buffer.from(bytes);
  }

  async delete(key: string): Promise<void> {
    const command = new DeleteObjectCommand(this.address(key));
    await this.run('delete', (limit) => this.clients.own.send(command, limit));
  }

  publicUrl(key: string): string {
    return uploadsPath(key);
  }

  /** The file as a stream. Rejects with the error of S3, also for "not changed" (304). */
  async open(
    key: string,
    { range, ifNoneMatch, signal }: FileRequest,
  ): Promise<GetObjectCommandOutput & { Body: Readable }> {
    const file = await this.clients.serving.send(
      new GetObjectCommand({ ...this.address(key), Range: range, IfNoneMatch: ifNoneMatch }),
      { abortSignal: signal },
    );
    // In Node.js the body always is such a stream.
    return file as typeof file & { Body: Readable };
  }

  private address(key: string): { Bucket: string; Key: string } {
    assertStorageKey(key);
    return { Bucket: this.bucket, Key: key };
  }

  /** Within the time limit. A failure is always an `S3OperationError`. */
  private async run<T>(
    operation: Operation,
    send: (limit: { abortSignal: AbortSignal }) => Promise<T>,
  ): Promise<T> {
    const abortSignal = AbortSignal.timeout(this.limitMs);
    try {
      return await send({ abortSignal });
    } catch (error) {
      throw new S3OperationError(operation, error, abortSignal.aborted);
    }
  }
}

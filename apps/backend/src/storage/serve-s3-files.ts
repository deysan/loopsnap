import { pipeline } from 'node:stream/promises';

import { type GetObjectCommandOutput, NoSuchKey, S3ServiceException } from '@aws-sdk/client-s3';
import { Logger } from '@nestjs/common';
import type { Request, RequestHandler, Response } from 'express';

import { CACHE_FOR_GOOD, type S3StorageProvider } from './s3-storage.provider.js';

export interface ServingLimits {
  /** How long S3 may take until it starts to answer. */
  answerMs: number;
  /**
   * How long one download may take. Enough for our largest file (8 MB) at half a megabit a second, and
   * an end for a reader that holds its connection on purpose.
   */
  downloadMs: number;
}
const LIMITS: ServingLimits = { answerMs: 10_000, downloadMs: 180_000 };

/** Every key we make looks like this. Anything else is no file of ours, and S3 is not asked. */
const SERVED_KEY = /^[a-zA-Z0-9][\w.-]{0,127}$/;
/** One range. For anything else the whole file is a correct answer. */
const ONE_RANGE = /^bytes=(\d+-\d*|-\d+)$/;
const ONE_ETAG = /^(?:W\/)?("[^"]*")$/;

const logger = new Logger('S3Files');

/**
 * Sends the files of the private bucket to browsers, as `useStaticAssets` does for the local folder:
 * before Nest's router, so without a session, and an unknown key goes on to Nest's JSON 404. The
 * bytes flow through; a file is never in memory as a whole.
 *
 * `If-Range` is ignored: it asks whether the file is still the same, and ours never change.
 */
export function serveS3Files(
  storage: Pick<S3StorageProvider, 'open'>,
  limits = LIMITS,
): RequestHandler {
  return (req, res, next) => {
    const key = req.path.slice(1);
    if ((req.method !== 'GET' && req.method !== 'HEAD') || !SERVED_KEY.test(key)) {
      next();
      return;
    }
    void sendFile(storage, key, req, res, limits).then((isFound) => {
      if (!isFound) next();
    });
  };
}

/** Why we ended a request to S3. */
const LEFT = new Error('The browser left');
const SLOW = new Error('S3 did not answer in time');
const TOO_LONG = new Error('The download took too long');
const ONLY_HEAD = new Error('The browser asked only for the headers');

/** Answers, or returns false when there is no such file. Never rejects. */
async function sendFile(
  storage: Pick<S3StorageProvider, 'open'>,
  key: string,
  req: Request,
  res: Response,
  limits: ServingLimits,
): Promise<boolean> {
  const request = new AbortController();
  const { signal } = request;
  // When the browser leaves, S3 need not send the rest.
  const onClose = () => request.abort(LEFT);
  res.once('close', onClose);
  let timer = setTimeout(() => request.abort(SLOW), limits.answerMs);
  const ifNoneMatch = ONE_ETAG.exec(req.get('if-none-match') ?? '')?.[1];
  const range = req.method === 'GET' ? ONE_RANGE.exec(req.get('range') ?? '')?.[0] : undefined;

  try {
    const file = await storage.open(key, { range, ifNoneMatch, signal });
    clearTimeout(timer);
    timer = setTimeout(() => request.abort(TOO_LONG), limits.downloadMs);
    file.Body.once('error', (error: Error) => {
      // Not when we ended it, and not when the connection was silent because the browser had stopped
      // reading (`IDLE_LIMIT_MS`): neither is a failure of S3.
      const hasPaused = error.name === 'TimeoutError' && res.writableNeedDrain;
      if (!signal.aborted && !hasPaused) logger.error(`S3 stopped in the middle of ${key}`);
    });
    setHeaders(res, file);
    if (req.method === 'HEAD') {
      // Asked with GET all the same: the answer of S3 to HEAD cannot say that the bucket is missing.
      request.abort(ONLY_HEAD);
      res.status(200).end();
      return true;
    }
    res.status(file.ContentRange === undefined ? 200 : 206);
    // After an error the connection is cut. The browser sees that, and can ask again.
    await pipeline(file.Body, res).catch(() => undefined);
    return true;
  } catch (error) {
    // Browsers leave all the time, and then nobody waits for an answer.
    if (signal.reason === LEFT) return true;
    return answerError(error, key, ifNoneMatch, res);
  } finally {
    clearTimeout(timer);
    res.off('close', onClose);
  }
}

function setHeaders(res: Response, file: GetObjectCommandOutput): void {
  const headers = {
    'Content-Type': file.ContentType,
    'Content-Length': file.ContentLength,
    'Content-Range': file.ContentRange,
    ETag: file.ETag,
    'Last-Modified': file.LastModified?.toUTCString(),
  };
  for (const [name, value] of Object.entries(headers)) {
    if (value !== undefined) res.setHeader(name, value);
  }
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', CACHE_FOR_GOOD);
  // The type is the one we stored; never let a browser guess.
  res.setHeader('X-Content-Type-Options', 'nosniff');
}

function answerError(
  error: unknown,
  key: string,
  etag: string | undefined,
  res: Response,
): boolean {
  // By name: a missing bucket is a 404, too, but that is our mistake.
  if (error instanceof NoSuchKey) return false;

  const status = error instanceof S3ServiceException ? error.$metadata.httpStatusCode : undefined;
  if (status === 304) {
    if (etag !== undefined) res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', CACHE_FOR_GOOD);
    res.status(304).end();
    return true;
  }
  res.setHeader('Cache-Control', 'no-store');
  if (status === 416) {
    // The size of the file, which S3 adds to this error.
    const size = (error as { ActualObjectSize?: string }).ActualObjectSize;
    if (size !== undefined) res.setHeader('Content-Range', `bytes */${size}`);
    res.status(416).end();
    return true;
  }

  // Only the kind of the error: its message can name the bucket and the role.
  const name = error instanceof Error ? error.name : 'unknown error';
  logger.error(`Could not send ${key} from S3: ${name} (${status ?? 'no status'})`);
  res.status(502).json({ statusCode: 502, message: 'The file could not be loaded' });
  return true;
}

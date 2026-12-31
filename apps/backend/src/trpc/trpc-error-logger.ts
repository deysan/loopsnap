import { Injectable, Logger } from '@nestjs/common';
import type { OnErrorOptions, TRPCErrorHandler } from 'nestjs-trpc';

import { describeError } from '../database/describe-error.js';

/**
 * Logs unexpected procedure failures (HTTP 500) with their stack, so they are not lost: the
 * client only gets a generic message. A failed query is logged without its parameters, which can
 * be a user's private text. Client errors (bad input, forbidden, not found) are expected and not
 * logged.
 */
@Injectable()
export class TrpcErrorLogger implements TRPCErrorHandler {
  private readonly logger = new Logger('tRPC');

  onError({ error, path, type }: OnErrorOptions): void {
    if (error.code !== 'INTERNAL_SERVER_ERROR') return;
    const cause = describeError(error.cause ?? error);
    this.logger.error(`${type} ${path ?? '<unknown>'} failed: ${cause}`);
  }
}

import { Injectable, Logger } from '@nestjs/common';
import type { OnErrorOptions, TRPCErrorHandler } from 'nestjs-trpc';

/**
 * Logs unexpected procedure failures (HTTP 500) with their stack, so they are not lost: the
 * client only gets a generic message. Client errors (bad input, forbidden, not found) are
 * expected and not logged.
 */
@Injectable()
export class TrpcErrorLogger implements TRPCErrorHandler {
  private readonly logger = new Logger('tRPC');

  onError({ error, path, type }: OnErrorOptions): void {
    if (error.code !== 'INTERNAL_SERVER_ERROR') return;
    const cause = error.cause ?? error;
    this.logger.error(`${type} ${path ?? '<unknown>'} failed: ${cause.message}`, cause.stack);
  }
}

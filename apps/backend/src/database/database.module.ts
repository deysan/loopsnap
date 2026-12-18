import { Global, Module } from '@nestjs/common';

/**
 * Provides the shared Drizzle instance (`DATABASE`) to every module. Global, so feature
 * modules need no import; only `DATABASE` is exported, the raw pool stays private.
 *
 * TODO(human): two factory providers (`DATABASE_POOL` from `ConfigService` + `createPool`,
 * `DATABASE` from the pool + `drizzle(pool, { schema })`), export `DATABASE`, and close the
 * pool in `onApplicationShutdown`. See "For the human" in docs/tickets/T-2.3.md.
 */
@Global()
@Module({})
export class DatabaseModule {}

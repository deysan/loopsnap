import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { and, asc, eq, inArray, isNotNull } from 'drizzle-orm';

import { DATABASE, type Database } from '../database/database.tokens.js';
import { describeError } from '../database/describe-error.js';
import { STORAGE_PROVIDER, type StorageProvider } from '../storage/storage.provider.js';
import type { LoopKeys } from './animation.mapper.js';
import { animation } from './animations.schema.js';
import { closeExpired } from './loop-lifetime.js';

/**
 * Most loops in one run, the oldest first. The next run takes the others. Accepted: a loop whose files
 * cannot be deleted stays at the front, so 500 of them would stop the cleanup. Each one is logged as an
 * error in every run, and so many mean that the storage itself is broken.
 */
const MAX_LOOPS = 500;

/**
 * Deletes the files of loops that were discarded, or that nobody shared within 24 hours. The row stays,
 * because the limits and the budget are counted from it, and so does the uploaded photo.
 */
@Injectable()
export class AnimationsCleanup {
  private readonly logger = new Logger(AnimationsCleanup.name);

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
  ) {}

  /**
   * Nobody sees such a loop any more, so an hour's delay only costs disk space. Needs no lock, also with
   * several backends: a closed loop never opens again, and deleting a file twice is no error.
   */
  @Cron(CronExpression.EVERY_HOUR, { waitForCompletion: true })
  async deleteFiles(): Promise<void> {
    try {
      await closeExpired(this.db, new Date());
      for (const { id, ...keys } of await this.findClosed()) await this.deleteFilesOf(id, keys);
    } catch (error) {
      this.logger.error(`Could not look for loops to clean up: ${describeError(error)}`);
    }
  }

  private findClosed() {
    return this.db
      .select({
        id: animation.id,
        mp4Key: animation.mp4Key,
        gifKey: animation.gifKey,
        posterKey: animation.posterKey,
      })
      .from(animation)
      .where(
        and(
          inArray(animation.closedReason, ['discarded', 'expired']),
          // One key stands for all three.
          isNotNull(animation.mp4Key),
        ),
      )
      .orderBy(asc(animation.closedAt))
      .limit(MAX_LOOPS);
  }

  /** The files first: after a failure the row still has the keys, so the next run tries again. */
  private async deleteFilesOf(id: string, keys: LoopKeys): Promise<void> {
    try {
      for (const key of Object.values(keys)) if (key !== null) await this.storage.delete(key);
      await this.db
        .update(animation)
        .set({ mp4Key: null, gifKey: null, posterKey: null })
        .where(eq(animation.id, id));
    } catch (error) {
      this.logger.error(`Could not delete the files of loop ${id}: ${describeError(error)}`);
    }
  }
}

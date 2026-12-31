import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { and, eq, lte } from 'drizzle-orm';

import { animation, isOpenAnimation } from '../animations/animations.schema.js';
import { user } from '../auth/auth.schema.js';
import { DATABASE, type Database, type Transaction } from '../database/database.tokens.js';
import { describeError } from '../database/describe-error.js';
import { post } from '../posts/posts.schema.js';
import { STORAGE_PROVIDER, type StorageProvider } from '../storage/storage.provider.js';
import { upload } from '../uploads/uploads.schema.js';
import { story } from './stories.schema.js';

/** Deletes expired stories, and their photos when nothing else uses them. */
@Injectable()
export class StoriesCleanup {
  private readonly logger = new Logger(StoriesCleanup.name);

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
  ) {}

  /**
   * Readers never see an expired story, so an hour's delay only costs disk space. Safe to run in
   * several backends at once.
   */
  @Cron(CronExpression.EVERY_HOUR, { waitForCompletion: true })
  async deleteExpired(): Promise<void> {
    const now = new Date();
    try {
      for (const { image } of await this.findExpired(now)) await this.cleanUp(image, now);
    } catch (error) {
      this.logger.error(`Could not look for expired stories: ${describeError(error)}`);
    }
  }

  private findExpired(now: Date) {
    return this.db
      .selectDistinct({ image: story.image })
      .from(story)
      .where(lte(story.expiresAt, now));
  }

  private async cleanUp(image: string, now: Date): Promise<void> {
    try {
      await this.deletePhoto(image, now);
    } catch (error) {
      // The transaction rolled back, so the next run finds this photo again.
      this.logger.error(
        `Could not clean up the expired stories with the photo ${image}: ${describeError(error)}`,
      );
    }
  }

  private async deletePhoto(image: string, now: Date): Promise<void> {
    await this.db.transaction(async (tx) => {
      // First, so nobody can start to use the photo between the check and the end of the
      // transaction: `requireOwnUpload` waits for this lock, or this waits for it.
      await tx.select().from(upload).where(eq(upload.key, image)).for('update');

      await tx.delete(story).where(and(eq(story.image, image), lte(story.expiresAt, now)));
      if (await isUsed(tx, image)) return;

      await tx.delete(upload).where(eq(upload.key, image));
      // Last, before the commit: a failure here brings the rows back for the next run, while a
      // failure after the commit would leave a file that nothing points to. Accepted: if the commit
      // itself fails, the photo can be used again until the next run, without its file.
      await this.storage.delete(image);
    });
  }
}

/**
 * Does a story, a post, a profile picture or an open loop use the photo? Every new use must be
 * added here. A loop that is over does not need its photo any more.
 */
async function isUsed(tx: Transaction, image: string): Promise<boolean> {
  const stories = await tx.$count(story, eq(story.image, image));
  // Loops before posts: sharing closes the loop and creates its post in one commit, and each count
  // sees what is committed by then. The other way round, a share in between is missed by both.
  const loops = await tx.$count(
    animation,
    and(eq(animation.sourceImage, image), isOpenAnimation(animation)),
  );
  const posts = await tx.$count(post, eq(post.image, image));
  const pictures = await tx.$count(user, eq(user.image, image));
  return stories + loops + posts + pictures > 0;
}

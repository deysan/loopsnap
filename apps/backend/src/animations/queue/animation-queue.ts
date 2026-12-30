import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { type ConstructorOptions, fromDrizzle, PgBoss, type QueueOptions } from 'pg-boss';
import { z } from 'zod';

import { MAX_TIME_LIMIT_SECONDS } from '../../config/env.js';
import type { Database, Transaction } from '../../database/database.tokens.js';
import type { Animation } from '../animations.schema.js';

/** Loops of fal and the mock: the worker mostly waits. */
export const LOOPS = 'animation';
/** Loops of ffmpeg, which takes all cores of the machine. */
export const FFMPEG_LOOPS = 'animation-ffmpeg';
/** Jobs whose retries ran out. */
export const DEAD_LOOPS = 'animation-dead';

const COMMON = {
  retryDelay: 5,
  retryBackoff: true,
  retryDelayMax: 60,
  // Finds a worker that is gone.
  heartbeatSeconds: 30,
  // The last resort, for a job that hangs while its worker lives: longer than the longest loop.
  expireInSeconds: MAX_TIME_LIMIT_SECONDS + 5 * 60,
} satisfies QueueOptions;

/** The queues are created by a migration (ADR 0012), so a new one needs a migration, too. */
export const QUEUES = {
  [LOOPS]: { ...COMMON, retryLimit: 5, deadLetter: DEAD_LOOPS },
  [FFMPEG_LOOPS]: { ...COMMON, retryLimit: 5, deadLetter: DEAD_LOOPS },
  // Nothing comes after it, so it tries longer.
  [DEAD_LOOPS]: { ...COMMON, retryLimit: 20 },
};

export type QueueName = keyof typeof QUEUES;

/** Only the id: the prompt and the photo stay in our own tables. */
export const loopJobSchema = z.strictObject({ animationId: z.uuid() });

/**
 * pg-boss on our own pool, or inside one transaction. It never creates or changes its tables: our
 * migrations do.
 */
export function createBoss(
  db: Database | Transaction,
  options: Partial<ConstructorOptions> = {},
): PgBoss {
  return new PgBoss({
    ...options,
    db: fromDrizzle(db, sql),
    schema: 'pgboss',
    migrate: false,
    createSchema: false,
    schedule: false,
  });
}

/** Hands loops to the worker. Runs in the API, which never works on a job itself. */
@Injectable()
export class AnimationQueue {
  /**
   * In the transaction that stores the loop, so that neither exists without the other. The job has the
   * id of the loop: a loop never has two jobs.
   *
   * With a pg-boss of its own on this transaction, never started. A shared one would look up the queue
   * on another connection of the pool, and many new loops at once would then wait for each other.
   */
  async add(tx: Transaction, loop: Pick<Animation, 'id' | 'provider'>): Promise<void> {
    const name = loop.provider === 'ffmpeg' ? FFMPEG_LOOPS : LOOPS;
    // With the options, because a queue has them only after its first worker has started.
    await createBoss(tx).send(name, loopJobSchema.parse({ animationId: loop.id }), {
      ...QUEUES[name],
      id: loop.id,
    });
  }
}

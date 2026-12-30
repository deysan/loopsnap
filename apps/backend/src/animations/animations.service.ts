import { Inject, Injectable } from '@nestjs/common';

import type { Transaction } from '../database/database.tokens.js';
import { animation, isOpenAnimation, type NewAnimation } from './animations.schema.js';
import { AnimationProviders } from './providers/animation-providers.js';
import { AnimationQueue } from './queue/animation-queue.js';

export type NewLoop = Pick<NewAnimation, 'userId' | 'sourceImage' | 'preset'> & {
  prompt: string | null;
};

@Injectable()
export class AnimationsService {
  constructor(
    @Inject(AnimationProviders) private readonly providers: AnimationProviders,
    @Inject(AnimationQueue) private readonly queue: AnimationQueue,
  ) {}

  /**
   * Stores a loop and its job, both or neither, in the caller's transaction. Returns its id, or
   * undefined when the user has an open loop.
   *
   * It checks nothing else: whose photo it is, limits, budget and consent are up to the caller (T-B.6).
   */
  async create(tx: Transaction, loop: NewLoop): Promise<string | undefined> {
    const { provider, model, maxCostUsd } = this.providers.choose(loop.preset);
    const [created] = await tx
      .insert(animation)
      .values({
        ...loop,
        provider,
        model,
        reservedCostUsd: maxCostUsd,
        createdAt: new Date(),
      })
      .onConflictDoNothing({ target: animation.userId, where: isOpenAnimation(animation) })
      .returning({ id: animation.id, provider: animation.provider });
    if (!created) return undefined;

    await this.queue.add(tx, created);
    return created.id;
  }
}

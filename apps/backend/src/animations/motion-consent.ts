import { ConflictException } from '@nestjs/common';
import { MOTION_CONSENT, type MotionConsentOutput } from '@repo/trpc/schemas';
import { and, eq } from 'drizzle-orm';

import type { Database, Transaction } from '../database/database.tokens.js';
import { motionConsent } from './animations.schema.js';

export const OLD_CONSENT = 'This text is out of date. Load the page again and read the new one';

/** Whether users agreed that their photos go to the companies in `MOTION_CONSENT`. */
export class MotionConsents {
  /** @param version the current version of the text. A parameter, so that a test can change it. */
  constructor(
    private readonly db: Database,
    private readonly version: number = MOTION_CONSENT.version,
  ) {}

  /**
   * Stores that the user agreed. A second time changes nothing, so the first date stays.
   *
   * @throws ConflictException (409) when the user has read another version than the current one.
   */
  async give(userId: string, version: number): Promise<MotionConsentOutput> {
    if (version !== this.version) throw new ConflictException(OLD_CONSENT);
    await this.db
      .insert(motionConsent)
      .values({ userId, version, agreedAt: new Date() })
      .onConflictDoNothing({ target: [motionConsent.userId, motionConsent.version] });
    return { version };
  }

  /**
   * Takes the consent back, to every version of the text: we keep no history of it. A second time
   * changes nothing.
   */
  async withdraw(tx: Transaction, userId: string): Promise<void> {
    await tx.delete(motionConsent).where(eq(motionConsent.userId, userId));
  }

  /** Only the current version counts: an older one names other companies. */
  async isGiven(db: Database | Transaction, userId: string): Promise<boolean> {
    const given = await db.$count(
      motionConsent,
      and(eq(motionConsent.userId, userId), eq(motionConsent.version, this.version)),
    );
    return given > 0;
  }
}

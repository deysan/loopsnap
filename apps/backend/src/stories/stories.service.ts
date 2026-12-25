import { Inject, Injectable, InternalServerErrorException } from '@nestjs/common';
import type { CreateStoryInput, Story, StoryGroup } from '@repo/trpc/schemas';
import { and, desc, eq, gt, inArray, max } from 'drizzle-orm';

import { user } from '../auth/auth.schema.js';
import { avatarUrl } from '../auth/avatar.js';
import { DATABASE, type Database } from '../database/database.tokens.js';
import { STORAGE_PROVIDER, type StorageProvider } from '../storage/storage.provider.js';
import { requireOwnUpload } from '../uploads/upload-ownership.js';
import { followedAndSelf } from '../users/followed-users.js';
import { story, type Story as StoryRow } from './stories.schema.js';

/** How long a story can be seen. */
export const STORY_LIFETIME_MS = 24 * 60 * 60 * 1000;

/** Most users with stories in one answer. */
export const STORY_GROUPS_LIMIT = 30;

@Injectable()
export class StoriesService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
  ) {}

  /**
   * Stores a story of the user and returns it as the API shows it.
   *
   * @throws BadRequestException (400) when the user did not upload `image`.
   */
  async create(userId: string, { image }: CreateStoryInput): Promise<Story> {
    const [row] = await this.db.transaction(async (tx) => {
      await requireOwnUpload(tx, userId, image);
      // Both times from one clock, so the lifetime is exact.
      const createdAt = new Date();
      const expiresAt = new Date(createdAt.getTime() + STORY_LIFETIME_MS);
      return tx.insert(story).values({ userId, image, createdAt, expiresAt }).returning();
    });

    if (!row) throw new InternalServerErrorException('The story was not stored');

    return this.toStory(row);
  }

  /**
   * The active stories of the users whom the reader follows and the reader's own, one group per
   * user. The user with the newest story comes first; inside a group the oldest story comes first,
   * because the viewer tells the day from its beginning.
   *
   * When there are many, only the `STORY_GROUPS_LIMIT` users with the newest stories are in it, and
   * always the reader.
   */
  async getStories(readerId: string): Promise<StoryGroup[]> {
    const isActive = gt(story.expiresAt, new Date());
    const newest = max(story.createdAt);
    const authors = this.db
      .select({ id: story.userId })
      .from(story)
      .where(and(isActive, inArray(story.userId, followedAndSelf(this.db, readerId))))
      .groupBy(story.userId)
      // True sorts after false, so descending puts the reader first.
      .orderBy(desc(eq(story.userId, readerId)), desc(newest), desc(story.userId))
      .limit(STORY_GROUPS_LIMIT);

    const rows = await this.db
      .select({ story, author: { id: user.id, name: user.name, image: user.image } })
      .from(story)
      .innerJoin(user, eq(user.id, story.userId))
      .where(and(isActive, inArray(story.userId, authors)))
      .orderBy(desc(story.createdAt), desc(story.id));

    // Newest first, so a user's group is added at their newest story.
    const groups = new Map<string, StoryGroup>();
    for (const { story: row, author } of rows) {
      let group = groups.get(author.id);
      if (!group) {
        const avatar = avatarUrl(author.image, this.storage);
        group = { userId: author.id, username: author.name, avatar, stories: [] };
        groups.set(author.id, group);
      }
      group.stories.push(this.toStory(row));
    }

    return [...groups.values()].map((group) => ({
      ...group,
      stories: group.stories.toReversed(),
    }));
  }

  private toStory(row: StoryRow): Story {
    return {
      id: row.id,
      image: this.storage.publicUrl(row.image),
      createdAt: row.createdAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
    };
  }
}

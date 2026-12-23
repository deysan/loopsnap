import { Inject, Injectable, InternalServerErrorException } from '@nestjs/common';
import type { CreateStoryInput, Story, StoryGroup } from '@repo/trpc/schemas';
import { desc, gt } from 'drizzle-orm';

import { avatarUrl } from '../auth/avatar.js';
import { DATABASE, type Database } from '../database/database.tokens.js';
import { STORAGE_PROVIDER, type StorageProvider } from '../storage/storage.provider.js';
import { requireOwnUpload } from '../uploads/upload-ownership.js';
import { story, type Story as StoryRow } from './stories.schema.js';

/** How long a story can be seen. */
export const STORY_LIFETIME_MS = 24 * 60 * 60 * 1000;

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
   * The active stories, one group per user. The user with the newest story comes first; inside a
   * group the oldest story comes first, because the viewer tells the day from its beginning.
   */
  async getStories(): Promise<StoryGroup[]> {
    const rows = await this.db.query.story.findMany({
      where: gt(story.expiresAt, new Date()),
      orderBy: [desc(story.createdAt), desc(story.id)],
      with: { user: { columns: { id: true, name: true, image: true } } },
    });

    // Newest first, so a user's group is added at their newest story.
    const groups = new Map<string, StoryGroup>();
    for (const { user, ...row } of rows) {
      let group = groups.get(user.id);
      if (!group) {
        const avatar = avatarUrl(user.image, this.storage);
        group = { userId: user.id, username: user.name, avatar, stories: [] };
        groups.set(user.id, group);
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

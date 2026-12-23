import type { Story, StoryGroup } from '@repo/trpc/schemas';

/** A story as the API returns it, with an id and a photo of its own. */
export function makeStory(createdAt = '2026-12-23T10:00:00.000Z'): Story {
  return {
    id: crypto.randomUUID(),
    image: `/api/uploads/${crypto.randomUUID()}.webp`,
    createdAt,
    expiresAt: new Date(Date.parse(createdAt) + 24 * 60 * 60 * 1000).toISOString(),
  };
}

/** The active stories of one user as the API returns them. */
export function makeStoryGroup(
  username: string,
  { userId = username, avatar = null, stories = [makeStory()] }: Partial<StoryGroup> = {},
): StoryGroup {
  return { userId, username, avatar, stories };
}

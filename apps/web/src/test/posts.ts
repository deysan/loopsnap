import type { Post } from '@repo/trpc/schemas';

type PostOptions = { author?: string; caption?: string; createdAt?: string };

/** A post as the API returns it, with an id of its own. */
export function makePost({
  author = 'Ada Lovelace',
  caption = 'Sunset',
  createdAt = '2026-12-20T10:00:00.000Z',
}: PostOptions = {}): Post {
  return {
    id: crypto.randomUUID(),
    user: { id: author.toLowerCase().replace(' ', '-'), name: author, image: null },
    image: `/api/uploads/${crypto.randomUUID()}.webp`,
    animation: null,
    caption,
    likes: 0,
    isLiked: false,
    isSaved: false,
    comments: 0,
    createdAt,
  };
}

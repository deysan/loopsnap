import type { Post, Story, SuggestedUser, UserSummary } from './types';

// Placeholder data for the dashboard until the posts (Epic 6), stories (Epic 10) and follows
// (Epic 11) APIs exist.
// The pictures are local files in `public/mock/`, so no page view or test depends on another site.

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

function user(id: string, name: string): UserSummary {
  return { id, name, image: `/mock/avatar-${id}.svg` };
}

const users = {
  maya: user('maya-chen', 'Maya Chen'),
  leo: user('leo-novak', 'Leo Novak'),
  priya: user('priya-patel', 'Priya Patel'),
  sam: user('sam-okafor', 'Sam Okafor'),
  elena: user('elena-rossi', 'Elena Rossi'),
  jonas: user('jonas-berg', 'Jonas Berg'),
  aiko: user('aiko-tanaka', 'Aiko Tanaka'),
  omar: user('omar-haddad', 'Omar Haddad'),
} as const;

export const mockStories: readonly Story[] = Object.values(users).map((storyUser, index) => ({
  id: index + 1,
  user: storyUser,
}));

/** People to follow in the side column; some are followed by someone the viewer follows. */
export const mockSuggestions: readonly SuggestedUser[] = [
  { ...users.elena, followedBy: users.maya.name },
  { ...users.jonas, followedBy: null },
  { ...users.aiko, followedBy: users.leo.name },
  { ...users.omar, followedBy: users.priya.name },
  { ...users.sam, followedBy: null },
];

/** Posts newest first, created at fixed offsets before `now`, so their ages read naturally. */
export function getMockPosts(now: Date): Post[] {
  const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();
  return [
    {
      id: '0193b6a0-7c1e-7000-8000-000000000004',
      user: users.maya,
      image: '/mock/photo-mountains.svg',
      caption: 'Last light over the ridge. Worth every step of the climb.',
      likes: 142,
      comments: 12,
      createdAt: ago(2 * HOUR),
    },
    {
      id: '0193b6a0-7c1e-7000-8000-000000000003',
      user: users.leo,
      image: '/mock/photo-sea.svg',
      caption: 'Morning swim, then coffee by the water.',
      likes: 1,
      comments: 0,
      createdAt: ago(5 * HOUR),
    },
    {
      id: '0193b6a0-7c1e-7000-8000-000000000002',
      user: users.priya,
      image: '/mock/photo-city.svg',
      caption: 'The city never really sleeps.',
      likes: 1284,
      comments: 1,
      createdAt: ago(DAY + 3 * HOUR),
    },
    {
      id: '0193b6a0-7c1e-7000-8000-000000000001',
      user: users.sam,
      image: '/mock/photo-forest.svg',
      caption: 'Weekend in the woods, no signal and no complaints.',
      likes: 37,
      comments: 4,
      createdAt: ago(3 * DAY),
    },
  ];
}

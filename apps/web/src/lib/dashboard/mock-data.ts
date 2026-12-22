import type { Story, SuggestedUser, UserSummary } from './types';

// Placeholder data for the dashboard until the stories (Epic 10) and follows (Epic 11) APIs exist.
// The pictures are local files in `public/mock/`, so no page view or test depends on another site.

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

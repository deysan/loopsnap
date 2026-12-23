import type { SuggestedUser, UserSummary } from './types';

// Placeholder data for the dashboard until the follows API exists (Epic 11).
// The pictures are local files in `public/mock/`, so no page view or test depends on another site.

function user(id: string, name: string): UserSummary {
  return { id, name, image: `/mock/avatar-${id}.svg` };
}

const users = {
  sam: user('sam-okafor', 'Sam Okafor'),
  elena: user('elena-rossi', 'Elena Rossi'),
  jonas: user('jonas-berg', 'Jonas Berg'),
  aiko: user('aiko-tanaka', 'Aiko Tanaka'),
  omar: user('omar-haddad', 'Omar Haddad'),
} as const;

/** People to follow in the side column; some are followed by someone the viewer follows. */
export const mockSuggestions: readonly SuggestedUser[] = [
  { ...users.elena, followedBy: 'Maya Chen' },
  { ...users.jonas, followedBy: null },
  { ...users.aiko, followedBy: 'Leo Novak' },
  { ...users.omar, followedBy: 'Priya Patel' },
  { ...users.sam, followedBy: null },
];

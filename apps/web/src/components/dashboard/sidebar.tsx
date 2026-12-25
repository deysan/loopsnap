import type { Me } from '@repo/trpc/schemas';

import { ProfileCard } from './profile-card';
import { SuggestionsCard } from './suggestions-card';

/** Content of the dashboard's side column: the signed-in user's card, then people to follow. */
export function Sidebar({ user }: { user: Me }) {
  return (
    <div className="space-y-6">
      <ProfileCard user={user} />
      <SuggestionsCard />
    </div>
  );
}

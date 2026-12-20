import type { SessionUser } from '@/lib/auth/session';
import type { SuggestedUser } from '@/lib/dashboard/types';

import { ProfileCard } from './profile-card';
import { SuggestionsCard } from './suggestions-card';

type SidebarProps = {
  user: SessionUser;
  suggestions: readonly SuggestedUser[];
};

/** Content of the dashboard's side column: the signed-in user's card, then people to follow. */
export function Sidebar({ user, suggestions }: SidebarProps) {
  return (
    <div className="space-y-6">
      <ProfileCard user={user} />
      <SuggestionsCard users={suggestions} />
    </div>
  );
}

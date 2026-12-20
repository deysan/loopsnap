import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import type { SuggestedUser } from '@/lib/dashboard/types';

import { UserAvatar } from './user-avatar';

/**
 * "Suggestions for you": people to follow, each with a Follow button. Following arrives with the
 * follows API (Epic 11); until then the buttons do nothing. Every button is named "Follow" and
 * described by the user's name, so a screen reader announces whom it follows.
 */
export function SuggestionsCard({ users }: { users: readonly SuggestedUser[] }) {
  if (users.length === 0) return null;

  return (
    <Card>
      <CardContent className="space-y-4">
        <h2 className="text-sm font-semibold text-muted-foreground">Suggestions for you</h2>
        <ul className="space-y-3">
          {users.map((user) => {
            // The card appears once per page, so user ids make unique element ids.
            const nameId = `suggestion-${user.id}-name`;
            return (
              <li key={user.id} className="flex items-center gap-3">
                <UserAvatar user={user} size={32} />
                <div className="min-w-0 flex-1">
                  <p id={nameId} className="truncate text-sm font-semibold" title={user.name}>
                    {user.name}
                  </p>
                  {user.followedBy && (
                    <p className="truncate text-xs text-muted-foreground">
                      Followed by {user.followedBy}
                    </p>
                  )}
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="shrink-0 text-xs text-primary hover:text-primary/90"
                  aria-describedby={nameId}
                >
                  Follow
                </Button>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}

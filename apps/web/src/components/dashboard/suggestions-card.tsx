'use client';

import type { ListedUser } from '@repo/trpc/schemas';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useRef } from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { FollowButton, FollowError } from '@/components/users/follow-button';
import { useFollow } from '@/components/users/use-follow';
import { UserLink } from '@/components/users/user-link';
import { isUnauthorized } from '@/lib/api-errors';
import { useTRPC } from '@/lib/trpc/client';

import { UserAvatar } from './user-avatar';

const AVATAR_SIZE = 32;

/**
 * "Suggestions for you": people to follow. A user who was followed leaves the list, and the next
 * suggestion comes in.
 */
export function SuggestionsCard() {
  const trpc = useTRPC();
  const { data, error, isFetching, refetch } = useQuery(
    trpc.users.getSuggestedUsers.queryOptions(),
  );
  const heading = useRef<HTMLHeadingElement>(null);
  const headingId = useId();
  /** The user whose button was used last. */
  const chosen = useRef<string>(undefined);

  // The button leaves with its entry. A focus that was on it stays nearby.
  useEffect(() => {
    if (!data || !chosen.current || data.some(({ id }) => id === chosen.current)) return;
    chosen.current = undefined;
    if (document.activeElement === document.body) heading.current?.focus();
  }, [data]);

  // After a 401 the provider is already on its way to the sign-in page.
  const hasFailed = !data && error !== null && !isUnauthorized(error);

  return (
    <Card>
      <CardContent className="space-y-4">
        <h2
          ref={heading}
          id={headingId}
          tabIndex={-1}
          className="rounded-sm text-sm font-semibold text-muted-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          Suggestions for you
        </h2>
        {data && data.length > 0 ? (
          <ul aria-labelledby={headingId} className="space-y-3">
            {data.map((user) => (
              <Suggestion key={user.id} user={user} onUse={() => (chosen.current = user.id)} />
            ))}
          </ul>
        ) : null}
        {data?.length === 0 ? (
          <p className="text-sm text-muted-foreground">No suggestions right now.</p>
        ) : null}
        {!data && !hasFailed ? (
          <p role="status" className="text-sm text-muted-foreground">
            Loading suggestions…
          </p>
        ) : null}
        {hasFailed ? (
          <div role="alert" className="flex items-center justify-between gap-3 text-sm">
            <p>Could not load the suggestions.</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isFetching}
              onClick={() => {
                // The button goes away with the error; keep the focus nearby.
                heading.current?.focus();
                void refetch();
              }}
            >
              Try again
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

/** One user to follow. `onUse` is called when the reader clicks "Follow". */
function Suggestion({ user, onUse }: { user: ListedUser; onUse: () => void }) {
  const { setFollowing, isPending, error } = useFollow(user.id);
  const nameId = useId();

  return (
    <li className="space-y-2">
      <div className="flex items-center gap-3">
        {/* For the mouse only: the name beside it is the same link. */}
        <UserLink user={user} tabIndex={-1} className="rounded-full">
          <UserAvatar user={user} size={AVATAR_SIZE} />
        </UserLink>
        <div className="min-w-0 flex-1">
          <UserLink
            id={nameId}
            user={user}
            title={user.name}
            className="block w-fit max-w-full truncate text-sm font-semibold"
          />
          {user.bio && <p className="truncate text-xs text-muted-foreground">{user.bio}</p>}
        </div>
        <FollowButton
          isFollowing={false}
          isPending={isPending}
          onToggle={() => {
            onUse();
            setFollowing(true);
          }}
          describedBy={nameId}
        />
      </div>
      <FollowError error={error} />
    </li>
  );
}

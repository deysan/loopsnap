'use client';

import type { ListedUser } from '@repo/trpc/schemas';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useId, useRef, useState } from 'react';

import { UserAvatar } from '@/components/dashboard/user-avatar';
import { LoadError } from '@/components/load-error';
import { LoadMore } from '@/components/load-more';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { isUnauthorized } from '@/lib/api-errors';
import { formatCount } from '@/lib/format';
import { useTRPC } from '@/lib/trpc/client';
import { byCursor, itemsOf } from '@/lib/trpc/pages';

import { FollowButton, FollowError } from './follow-button';
import { useFollow } from './use-follow';
import { UserLink } from './user-link';

const AVATAR_SIZE = 40;

const TEXTS = {
  followers: { title: 'Followers', one: 'follower', many: 'followers', empty: 'No followers yet' },
  following: {
    title: 'Following',
    one: 'following',
    many: 'following',
    empty: 'Not following anyone yet',
  },
} as const;

type FollowListProps = {
  /** Whose list it is. */
  userId: string;
  kind: keyof typeof TEXTS;
  /** The signed-in user, who cannot follow themselves. */
  viewerId: string;
};

/** A number of a profile, "2 followers", as a button that opens the list behind it. */
export function FollowListDialog({ count, ...list }: FollowListProps & { count: number }) {
  const [open, setOpen] = useState(false);
  const { title, one, many } = TEXTS[list.kind];

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="cursor-pointer rounded-sm outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50">
        {formatCount(count, one, many)}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <FollowList {...list} onNavigate={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

type FollowListContentProps = FollowListProps & {
  /** The reader goes to a profile. It may be the one behind the dialog, so the page may stay. */
  onNavigate: () => void;
};

/** Loads the list when the dialog opens, and shows it or why there is nothing to see. */
function FollowList({ userId, kind, viewerId, onNavigate }: FollowListContentProps) {
  const trpc = useTRPC();
  const procedure = kind === 'followers' ? trpc.users.getFollowers : trpc.users.getFollowing;
  const query = useInfiniteQuery({
    ...procedure.infiniteQueryOptions({ userId }, byCursor),
    // Read when it opens, not while it is open: a user who was just unfollowed would vanish.
    // Always then: loading a further page makes a list that was marked stale count as fresh.
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const { data, error, isFetching, refetch } = query;
  const users = data && itemsOf(data);
  const content = useRef<HTMLDivElement>(null);

  return (
    // Takes the focus when "Try again" goes away with the error.
    <div
      ref={content}
      tabIndex={-1}
      className="-mx-4 max-h-[60dvh] overflow-y-auto px-4 outline-none"
    >
      {users ? (
        users.length > 0 ? (
          <>
            <ul className="space-y-4 py-1">
              {users.map((user) => (
                <FollowEntry
                  key={user.id}
                  user={user}
                  isOwn={user.id === viewerId}
                  onNavigate={onNavigate}
                />
              ))}
            </ul>
            <LoadMore query={query} errorMessage="Could not load more users." scroller={content} />
          </>
        ) : (
          <p className="py-8 text-center text-muted-foreground">{TEXTS[kind].empty}</p>
        )
      ) : // After a 401 the provider is already on its way to the sign-in page.
      !error || isUnauthorized(error) ? (
        <p role="status" className="py-8 text-center text-muted-foreground">
          Loading…
        </p>
      ) : (
        <LoadError
          message="Could not load this list."
          isRetrying={isFetching}
          onRetry={() => {
            content.current?.focus();
            void refetch();
          }}
        />
      )}
    </div>
  );
}

type FollowEntryProps = {
  user: ListedUser;
  isOwn: boolean;
  onNavigate: () => void;
};

/** One user of a list, with a follow button of their own. */
function FollowEntry({ user, isOwn, onNavigate }: FollowEntryProps) {
  const { setFollowing, isPending, error } = useFollow(user.id);
  const nameId = useId();

  return (
    <li className="space-y-2">
      <div className="flex items-center gap-3">
        {/* For the mouse only: the name beside it is the same link. */}
        <UserLink user={user} tabIndex={-1} onNavigate={onNavigate} className="rounded-full">
          <UserAvatar user={user} size={AVATAR_SIZE} />
        </UserLink>
        <div className="min-w-0 flex-1">
          <UserLink
            id={nameId}
            user={user}
            onNavigate={onNavigate}
            className="block w-fit max-w-full truncate font-semibold"
          />
          {user.bio && <p className="truncate text-xs text-muted-foreground">{user.bio}</p>}
        </div>
        {!isOwn && (
          <FollowButton
            isFollowing={user.isFollowing}
            isPending={isPending}
            onToggle={() => setFollowing(!user.isFollowing)}
            describedBy={nameId}
          />
        )}
      </div>
      <FollowError error={error} />
    </li>
  );
}

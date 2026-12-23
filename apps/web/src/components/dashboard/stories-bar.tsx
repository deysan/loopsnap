'use client';

import type { Me } from '@repo/trpc/schemas';
import { useQuery } from '@tanstack/react-query';
import { useRef, type ReactNode } from 'react';

import { MyAvatar } from '@/components/avatar/my-avatar';
import { AddStory } from '@/components/stories/add-story';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { isUnauthorized } from '@/lib/api-errors';
import { useTRPC } from '@/lib/trpc/client';
import { cn } from '@/lib/utils';

import { UserAvatar } from './user-avatar';

const AVATAR_SIZE = 60;
const PLACEHOLDERS = 4;

/**
 * The row of stories above the feed: "Your story" with its add button, then every other user with
 * active stories, in the server's order. "Your story" does not wait for the list, so adding works
 * while it loads and after it failed.
 *
 * The row scrolls sideways when it does not fit; the list itself takes keyboard focus, so it can be
 * scrolled with the arrow keys too. Opening a story comes with the story viewer (T-10.3).
 */
export function StoriesBar({ user }: { user: Me }) {
  const trpc = useTRPC();
  const { data, error, refetch } = useQuery(trpc.stories.getStories.queryOptions());
  const row = useRef<HTMLUListElement>(null);

  const hasOwnStories = data?.some(({ userId }) => userId === user.id) ?? false;
  const others = data?.filter(({ userId }) => userId !== user.id) ?? [];
  // After a 401 the provider is already on its way to the sign-in page.
  const hasFailed = !data && error !== null && !isUnauthorized(error);
  const isLoading = !data && !hasFailed;

  return (
    <Card className="gap-0 py-0">
      <ul
        ref={row}
        aria-label="Stories"
        // A scrollable region must be reachable by keyboard (WCAG 2.1.1), and the entries of other
        // users have no controls of their own yet.
        tabIndex={0}
        className="flex gap-4 overflow-x-auto px-4 pt-4 pb-3 outline-none [scrollbar-width:thin] focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
      >
        <Entry label="Your story">
          <div className="relative">
            <Ring active={hasOwnStories}>
              <MyAvatar user={user} size={AVATAR_SIZE} className="border-2 border-card" />
            </Ring>
            <AddStory user={user} />
          </div>
        </Entry>
        {others.map(({ userId, username, avatar }) => (
          <Entry key={userId} label={username}>
            <Ring active>
              <UserAvatar
                user={{ name: username, image: avatar }}
                size={AVATAR_SIZE}
                className="border-2 border-card"
              />
            </Ring>
          </Entry>
        ))}
        {isLoading ? <Placeholders /> : null}
      </ul>
      {isLoading ? (
        <p role="status" className="sr-only">
          Loading stories…
        </p>
      ) : null}
      {hasFailed ? (
        <div role="alert" className="flex items-center justify-between gap-3 px-4 pb-3 text-sm">
          <p>Could not load the stories.</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              // The button goes away with the error; keep the focus nearby.
              row.current?.focus();
              void refetch();
            }}
          >
            Try again
          </Button>
        </div>
      ) : null}
    </Card>
  );
}

/** One user in the row: the picture and, cut off when it is long, the name. */
function Entry({ label, children }: { label: string; children: ReactNode }) {
  return (
    <li className="flex w-16 shrink-0 flex-col items-center gap-1">
      {children}
      <span className="w-full truncate text-center text-xs" title={label}>
        {label}
      </span>
    </li>
  );
}

/** The ring around a picture; coloured when there is a story to watch. */
function Ring({ active, children }: { active: boolean; children: ReactNode }) {
  return (
    <span
      data-active={active || undefined}
      className={cn(
        'block rounded-full p-0.5',
        active ? 'bg-linear-to-tr from-yellow-400 to-fuchsia-600' : 'bg-border',
      )}
    >
      {children}
    </span>
  );
}

/** Holds the place of other users' entries while the list loads. */
function Placeholders() {
  return Array.from({ length: PLACEHOLDERS }, (_, index) => (
    <li
      key={index}
      aria-hidden
      className="flex w-16 shrink-0 flex-col items-center gap-2 motion-safe:animate-pulse"
    >
      <span className="size-16 rounded-full bg-muted" />
      <span className="h-3 w-12 rounded bg-muted" />
    </li>
  ));
}

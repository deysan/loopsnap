import type { Me } from '@repo/trpc/schemas';

import { MyAvatar } from '@/components/avatar/my-avatar';
import { Card } from '@/components/ui/card';
import type { Story } from '@/lib/dashboard/types';

import { UserAvatar } from './user-avatar';

type StoriesBarProps = {
  /** The signed-in user, whose own entry comes first. */
  user: Me;
  stories: readonly Story[];
};

/**
 * The row of stories above the feed, starting with "Your story". It scrolls sideways when it does
 * not fit; the list itself takes keyboard focus, so it can be scrolled with the arrow keys too.
 * Opening a story comes with the story viewer (T-10.3). The row sits at the top of the page, so its
 * pictures load at once.
 */
export function StoriesBar({ user, stories }: StoriesBarProps) {
  return (
    <Card className="py-0">
      <ul
        aria-label="Stories"
        // A scrollable region must be reachable by keyboard (WCAG 2.1.1); the stories have no
        // controls of their own yet.
        tabIndex={0}
        className="flex gap-4 overflow-x-auto px-4 pt-4 pb-3 outline-none [scrollbar-width:thin] focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
      >
        <li className="flex w-16 shrink-0 flex-col items-center gap-1">
          {/* No coloured ring: it marks a story to watch, and the user has none yet (T-10.2). */}
          <span className="rounded-full bg-border p-0.5">
            <MyAvatar user={user} size={60} className="border-2 border-card" />
          </span>
          <span className="w-full truncate text-center text-xs">Your story</span>
        </li>
        {stories.map((story) => (
          <li key={story.id} className="flex w-16 shrink-0 flex-col items-center gap-1">
            <span className="rounded-full bg-linear-to-tr from-yellow-400 to-fuchsia-600 p-0.5">
              <UserAvatar user={story.user} size={60} eager className="border-2 border-card" />
            </span>
            <span className="w-full truncate text-center text-xs" title={story.user.name}>
              {story.user.name}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

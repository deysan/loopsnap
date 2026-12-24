'use client';

import { Button } from '@/components/ui/button';

type FollowButtonProps = {
  isFollowing: boolean;
  /** A change is on its way. */
  isPending: boolean;
  /** Asks for the other state. */
  onToggle: () => void;
};

/**
 * "Follow", or "Following" once the user does. The text is the state, so there is no
 * `aria-pressed` on top. It is never disabled, because that would drop the focus.
 */
export function FollowButton({ isFollowing, isPending, onToggle }: FollowButtonProps) {
  return (
    <Button
      type="button"
      variant={isFollowing ? 'outline' : 'default'}
      aria-busy={isPending}
      className="aria-busy:opacity-60"
      onClick={onToggle}
    >
      {isFollowing ? 'Following' : 'Follow'}
    </Button>
  );
}

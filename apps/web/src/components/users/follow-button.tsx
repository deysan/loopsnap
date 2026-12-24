'use client';

import { Button } from '@/components/ui/button';

type FollowButtonProps = {
  isFollowing: boolean;
  /** Asks for the other state. */
  onToggle: () => void;
};

/**
 * "Follow", or "Following" once the user does. The text is the state, so there is no
 * `aria-pressed` on top. It is never disabled, because that would drop the focus.
 */
export function FollowButton({ isFollowing, onToggle }: FollowButtonProps) {
  return (
    <Button type="button" variant={isFollowing ? 'outline' : 'default'} onClick={onToggle}>
      {isFollowing ? 'Following' : 'Follow'}
    </Button>
  );
}

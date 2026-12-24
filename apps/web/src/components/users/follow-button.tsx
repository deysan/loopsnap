'use client';

import { Button } from '@/components/ui/button';
import { requestErrorMessage } from '@/lib/api-errors';

export const FOLLOW_FAILED_MESSAGE = 'Could not change whom you follow. Please try again.';

type FollowButtonProps = {
  isFollowing: boolean;
  /** A change is on its way. */
  isPending: boolean;
  /** Asks for the other state. */
  onToggle: () => void;
  /** Id of the element that says whom, where there are several buttons. */
  describedBy?: string;
};

/**
 * "Follow", or "Following" once the user does. The text is the state, so there is no
 * `aria-pressed` on top. It is never disabled, because that would drop the focus.
 */
export function FollowButton({ isFollowing, isPending, onToggle, describedBy }: FollowButtonProps) {
  return (
    <Button
      type="button"
      variant={isFollowing ? 'outline' : 'default'}
      aria-busy={isPending}
      aria-describedby={describedBy}
      className="aria-busy:opacity-60"
      onClick={onToggle}
    >
      {isFollowing ? 'Following' : 'Follow'}
    </Button>
  );
}

/** Says that the last follow or unfollow failed. */
export function FollowError({ error }: { error: unknown }) {
  return error ? (
    <p role="alert" className="text-sm text-destructive">
      {requestErrorMessage(error, FOLLOW_FAILED_MESSAGE)}
    </p>
  ) : null;
}

import { cn } from 'cn';
import Image from 'next/image';

import type { UserSummary } from '@/lib/dashboard/types';

/** Shown for users who have not uploaded a picture yet (every new Better Auth user). */
export const DEFAULT_AVATAR_SRC = '/avatars/default.svg';

/** Size of the author's picture on a post. */
export const POST_AVATAR_SIZE = 32;

type UserAvatarProps = {
  user: Pick<UserSummary, 'name' | 'image'>;
  /** Rendered width and height in pixels. */
  size: number;
  /** Load at once instead of lazily: for pictures that are on screen when the page opens. */
  eager?: boolean;
  className?: string;
};

/**
 * A user's round profile picture, or the default picture when they have none. Both are real
 * images with the same accessible name, so the page looks and reads the same either way.
 */
export function UserAvatar({ user, size, eager = false, className }: UserAvatarProps) {
  return (
    <Image
      src={user.image ?? DEFAULT_AVATAR_SRC}
      alt={`${user.name}'s profile picture`}
      width={size}
      height={size}
      loading={eager ? 'eager' : 'lazy'}
      className={cn('shrink-0 rounded-full bg-muted object-cover', className)}
      style={{ width: size, height: size }}
    />
  );
}

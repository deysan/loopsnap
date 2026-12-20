import { UserIcon } from 'lucide-react';
import { cn } from 'cn';
import Image from 'next/image';

import type { UserSummary } from '@/lib/dashboard/types';

type UserAvatarProps = {
  user: Pick<UserSummary, 'name' | 'image'>;
  /** Rendered width and height in pixels. */
  size: number;
  /** Load at once instead of lazily: for pictures that are on screen when the page opens. */
  eager?: boolean;
  className?: string;
};

/**
 * A user's round profile picture, or a placeholder icon when they have none. Both carry the same
 * accessible name, so assistive technology announces the picture the same way.
 */
export function UserAvatar({ user, size, eager = false, className }: UserAvatarProps) {
  const label = `${user.name}'s profile picture`;
  const classes = cn('shrink-0 rounded-full bg-muted', className);

  if (!user.image) {
    return (
      <span
        role="img"
        aria-label={label}
        className={cn(classes, 'flex items-center justify-center text-muted-foreground')}
        style={{ width: size, height: size }}
      >
        <UserIcon aria-hidden="true" className="size-1/2" />
      </span>
    );
  }

  return (
    <Image
      src={user.image}
      alt={label}
      width={size}
      height={size}
      loading={eager ? 'eager' : 'lazy'}
      className={cn(classes, 'object-cover')}
      style={{ width: size, height: size }}
    />
  );
}

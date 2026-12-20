import { UserIcon } from 'lucide-react';
import { cn } from 'cn';
import Image from 'next/image';

import type { UserSummary } from '@/lib/dashboard/types';

type UserAvatarProps = {
  user: Pick<UserSummary, 'name' | 'image'>;
  /** Rendered width and height in pixels. */
  size: number;
  className?: string;
};

/**
 * A user's round profile picture, or a placeholder icon when they have none. Both carry the same
 * accessible name, so assistive technology announces the picture the same way.
 */
export function UserAvatar({ user, size, className }: UserAvatarProps) {
  const label = `${user.name}'s profile picture`;
  const classes = cn('shrink-0 rounded-full bg-muted object-cover', className);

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
      className={classes}
      style={{ width: size, height: size }}
    />
  );
}

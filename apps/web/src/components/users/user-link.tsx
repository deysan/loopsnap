import Link from 'next/link';
import type { ComponentProps } from 'react';

import { profilePath } from '@/lib/auth/routes';
import { cn } from '@/lib/utils';

type UserLinkProps = Omit<ComponentProps<typeof Link>, 'href' | 'aria-label'> & {
  user: { id: string; name: string };
};

/**
 * Leads to a user's profile; shows their name unless it gets something else, such as a picture. It
 * is always called by the name, so a picture inside is not read out as well.
 */
export function UserLink({ user, className, children, ...props }: UserLinkProps) {
  return (
    <Link
      {...props}
      href={profilePath(user.id)}
      aria-label={user.name}
      className={cn(
        'rounded-sm outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50',
        className,
      )}
    >
      {children ?? user.name}
    </Link>
  );
}

'use client';

import type { Me } from '@repo/trpc/schemas';

import { UserAvatar } from '@/components/dashboard/user-avatar';

import { useMe } from './use-me';

type MyAvatarProps = {
  /** The signed-in user as the server rendered them. */
  user: Me;
  size: number;
  className?: string;
};

/** The signed-in user's own picture, which follows a change without a page load. */
export function MyAvatar({ user, size, className }: MyAvatarProps) {
  return <UserAvatar user={useMe(user)} size={size} eager className={className} />;
}

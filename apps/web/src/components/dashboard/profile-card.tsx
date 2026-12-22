'use client';

import type { Me } from '@repo/trpc/schemas';

import { ChangeAvatar } from '@/components/avatar/change-avatar';
import { useMe } from '@/components/avatar/use-me';
import { SignOutButton } from '@/components/auth/sign-out-button';
import { ThemeToggle } from '@/components/theme/theme-toggle';
import { Card, CardContent } from '@/components/ui/card';

import { UserAvatar } from './user-avatar';

const AVATAR_SIZE = 56;

/**
 * The signed-in user's card: picture (with a button to change it), name and email, the theme
 * switcher and sign-out.
 * Long names and emails are cut off with an ellipsis (the full text stays in `title`), so the card
 * never grows wider than the side column.
 */
export function ProfileCard({ user }: { user: Me }) {
  // Everything on the card comes from one source, so it never mixes two users' data.
  const me = useMe(user);
  return (
    <Card>
      <CardContent className="flex items-center gap-3">
        <h2 className="sr-only">Your account</h2>
        <div className="relative shrink-0">
          <UserAvatar user={me} size={AVATAR_SIZE} eager />
          <ChangeAvatar user={user} size={AVATAR_SIZE} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold" title={me.name}>
            {me.name}
          </p>
          <p className="truncate text-sm text-muted-foreground" title={me.email}>
            {me.email}
          </p>
        </div>
        <div className="flex shrink-0 items-start gap-1">
          <ThemeToggle />
          <SignOutButton />
        </div>
      </CardContent>
    </Card>
  );
}

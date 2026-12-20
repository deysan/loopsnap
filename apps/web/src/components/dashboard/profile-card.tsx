import { SignOutButton } from '@/components/auth/sign-out-button';
import { ThemeToggle } from '@/components/theme/theme-toggle';
import { Card, CardContent } from '@/components/ui/card';
import type { SessionUser } from '@/lib/auth/session';

import { UserAvatar } from './user-avatar';

/**
 * The signed-in user's card: picture, name and email, with the theme switcher and sign-out.
 * Long names and emails are cut off with an ellipsis (the full text stays in `title`), so the card
 * never grows wider than the side column.
 */
export function ProfileCard({ user }: { user: SessionUser }) {
  return (
    <Card>
      <CardContent className="flex items-center gap-3">
        <h2 className="sr-only">Your account</h2>
        <UserAvatar user={user} size={56} eager />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold" title={user.name}>
            {user.name}
          </p>
          <p className="truncate text-sm text-muted-foreground" title={user.email}>
            {user.email}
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

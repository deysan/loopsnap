import { SignOutButton } from '@/components/auth/sign-out-button';
import { ThemeToggle } from '@/components/theme/theme-toggle';
import { Card, CardContent } from '@/components/ui/card';

/**
 * Content of the dashboard's side column: the account card with the theme switcher and sign-out.
 * The signed-in user's picture, name and email (T-5.3) and suggested users (T-5.3) join it later.
 */
export function Sidebar() {
  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="flex items-start justify-between gap-3">
          <p className="pt-1.5 text-sm font-medium">Your account</p>
          <div className="flex shrink-0 items-start gap-1 sm:gap-2">
            <ThemeToggle />
            <SignOutButton />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

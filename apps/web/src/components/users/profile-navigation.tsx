import { HomeIcon } from 'lucide-react';
import Link from 'next/link';

import { HOME_PATH } from '@/lib/auth/routes';

/** The bar on top of a profile: the way back to the feed. */
export function ProfileNavigation() {
  return (
    <nav aria-label="Main" className="sticky top-0 z-10 border-b bg-background">
      <div className="mx-auto max-w-4xl px-4 py-3">
        <Link
          href={HOME_PATH}
          className="inline-flex items-center gap-2 rounded-sm text-sm font-semibold outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <HomeIcon aria-hidden="true" className="size-5" />
          Home
        </Link>
      </div>
    </nav>
  );
}

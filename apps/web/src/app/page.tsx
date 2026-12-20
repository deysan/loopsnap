import type { Metadata } from 'next';

import { Sidebar } from '@/components/dashboard/sidebar';
import { Card, CardContent } from '@/components/ui/card';

export const metadata: Metadata = { title: 'Home' };

/**
 * The dashboard: a centred frame with the main column (stories and feed) and, on large screens,
 * a sticky side column on the right. On small screens the side column follows the main one.
 */
export default function HomePage() {
  return (
    <div className="min-h-dvh bg-background">
      <div className="mx-auto grid max-w-6xl grid-cols-1 gap-8 px-4 py-8 lg:grid-cols-3">
        <main className="min-w-0 space-y-6 lg:col-span-2">
          <h1 className="sr-only">Loopsnap</h1>
          {/* Stories and the feed (T-5.2) replace this placeholder. */}
          <Card>
            <CardContent>
              <p className="text-muted-foreground">Posts from people you follow appear here.</p>
            </CardContent>
          </Card>
        </main>
        <aside aria-label="Sidebar" className="min-w-0 lg:sticky lg:top-8 lg:h-fit">
          <Sidebar />
        </aside>
      </div>
    </div>
  );
}

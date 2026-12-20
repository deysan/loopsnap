import type { Metadata } from 'next';
import { connection } from 'next/server';

import { Feed } from '@/components/dashboard/feed';
import { Sidebar } from '@/components/dashboard/sidebar';
import { StoriesBar } from '@/components/dashboard/stories-bar';
import { getMockPosts, mockStories } from '@/lib/dashboard/mock-data';

export const metadata: Metadata = { title: 'Home' };

/**
 * The dashboard: a centred frame with the main column (stories and feed) and, on large screens,
 * a sticky side column on the right. On small screens the side column follows the main one.
 *
 * This page is the only place that knows where the dashboard's data comes from: placeholder data
 * for now, the posts and stories APIs from Epic 6 and Epic 10.
 */
export default async function HomePage() {
  // Render per request, not at build time: post ages ("2 hours ago") are measured from now.
  await connection();
  const now = new Date();

  return (
    <div className="min-h-dvh">
      <div className="mx-auto grid max-w-6xl grid-cols-1 gap-8 px-4 py-8 lg:grid-cols-3">
        <main className="min-w-0 space-y-6 lg:col-span-2">
          <h1 className="sr-only">Loopsnap</h1>
          <StoriesBar stories={mockStories} />
          <Feed posts={getMockPosts(now)} now={now} />
        </main>
        <aside aria-label="Sidebar" className="min-w-0 lg:sticky lg:top-8 lg:h-fit">
          <Sidebar />
        </aside>
      </div>
    </div>
  );
}

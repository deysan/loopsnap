import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { Feed } from '@/components/dashboard/feed';
import { Sidebar } from '@/components/dashboard/sidebar';
import { StoriesBar } from '@/components/dashboard/stories-bar';
import { CreatePost } from '@/components/posts/create-post';
import { LOGIN_PATH } from '@/lib/auth/routes';
import { getSessionUser } from '@/lib/auth/session';
import { getMockPosts, mockStories, mockSuggestions } from '@/lib/dashboard/mock-data';

export const metadata: Metadata = { title: 'Home' };

/**
 * The dashboard: a centred frame with the main column (stories and feed) and, on large screens,
 * a sticky side column on the right. On small screens the side column follows the main one.
 *
 * This page is the only place that knows where the dashboard's data comes from: the signed-in user
 * from the backend's session check, placeholder posts, stories and suggestions until their APIs
 * exist (Epic 6, 10 and 11).
 */
export default async function HomePage() {
  // The proxy only saw a cookie; here the backend validates it. Reading the request's cookies
  // also renders the page per request, so post ages ("2 hours ago") are measured from now.
  const user = await getSessionUser();
  if (!user) redirect(LOGIN_PATH);
  const now = new Date();

  return (
    <div className="min-h-dvh">
      {/* Bottom padding: the fixed "Create post" button never covers the end of the page. */}
      <div className="mx-auto grid max-w-6xl grid-cols-1 gap-8 px-4 pt-8 pb-24 lg:grid-cols-3">
        <main className="min-w-0 space-y-6 lg:col-span-2">
          <h1 className="sr-only">Loopsnap</h1>
          <StoriesBar stories={mockStories} />
          <Feed posts={getMockPosts(now)} now={now} />
        </main>
        <aside aria-label="Sidebar" className="min-w-0 lg:sticky lg:top-8 lg:h-fit">
          <Sidebar user={user} suggestions={mockSuggestions} />
        </aside>
      </div>
      <CreatePost />
    </div>
  );
}

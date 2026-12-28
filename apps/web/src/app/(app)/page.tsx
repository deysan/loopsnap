import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { Sidebar } from '@/components/dashboard/sidebar';
import { StoriesBar } from '@/components/dashboard/stories-bar';
import { CreatePost } from '@/components/posts/create-post';
import { PostFeed } from '@/components/posts/post-feed';
import { LOGIN_PATH } from '@/lib/auth/routes';
import { getSessionUser } from '@/lib/auth/session';

export const metadata: Metadata = { title: 'Home' };

/**
 * The dashboard: a centred frame with the main column (stories and feed) and, on large screens,
 * a sticky side column on the right. On small screens the side column follows the main one.
 *
 * The signed-in user comes from the backend's session check; the stories, the posts and the
 * suggestions from the tRPC API in the browser.
 */
export default async function HomePage() {
  // The proxy only saw a cookie; here the backend validates it.
  const user = await getSessionUser();
  if (!user) redirect(LOGIN_PATH);

  return (
    <div className="flex min-h-dvh flex-col">
      {/* Bottom padding on large screens: the fixed "Create post" button never covers the end. */}
      <div className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-8 px-4 py-8 lg:grid-cols-3 lg:pb-24">
        <main className="min-w-0 space-y-6 lg:col-span-2">
          <h1 className="sr-only">Loopsnap</h1>
          <StoriesBar user={user} />
          <PostFeed viewerId={user.id} />
        </main>
        <aside aria-label="Sidebar" className="min-w-0 lg:sticky lg:top-8 lg:h-fit">
          <Sidebar user={user} />
        </aside>
      </div>
      {/*
        A bar on top of small screens, where a button floating over the page would cover its
        controls. Large screens have no bar (`contents`): the button is fixed in the corner.
      */}
      <div className="sticky top-0 z-10 order-first flex items-center justify-between border-b bg-background px-4 py-2 lg:contents">
        <span aria-hidden="true" className="font-semibold lg:hidden">
          Loopsnap
        </span>
        <CreatePost />
      </div>
    </div>
  );
}

'use client';

import Link from 'next/link';

import { Button, buttonVariants } from '@/components/ui/button';
import { LOGIN_PATH } from '@/lib/auth/routes';

/**
 * Shown when a page fails to render, for example when the backend is down and the dashboard
 * cannot check the session. In production Next.js passes only a generic message and a `digest`
 * that matches the server log, so nothing internal reaches the visitor. `retry` renders the page
 * again; the sign-in link is the way out when the session itself is the problem.
 */
export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="flex min-h-dvh items-center justify-center px-4">
      <div role="alert" className="max-w-sm space-y-4 text-center">
        <h1 className="text-xl font-semibold">Something went wrong</h1>
        <p className="text-sm text-muted-foreground">
          We could not load this page. Please try again in a moment.
        </p>
        <div className="flex justify-center gap-2">
          <Button type="button" onClick={() => retry()}>
            Try again
          </Button>
          <Link href={LOGIN_PATH} className={buttonVariants({ variant: 'outline' })}>
            Go to sign in
          </Link>
        </div>
      </div>
    </main>
  );
}

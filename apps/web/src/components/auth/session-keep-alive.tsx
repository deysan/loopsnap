'use client';

import { authClient } from '@/lib/auth/client';

/**
 * Keeps an active user signed in. Sessions last seven days and are extended once they are a day
 * old, but only by `POST /api/auth/get-session` from the browser, the one request that can store
 * the new cookie (`deferSessionRefresh` in the backend's auth config). Better Auth's `useSession`
 * checks the session on mount and when the window gets focus, and sends that request when it is
 * due. Renders nothing.
 */
export function SessionKeepAlive() {
  authClient.useSession();
  return null;
}

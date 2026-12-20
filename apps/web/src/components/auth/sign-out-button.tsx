'use client';

import { Loader2Icon, LogOutIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { LOGIN_PATH } from '@/lib/auth/routes';
import { signOut } from '@/lib/auth/submit';

export const SIGN_OUT_FAILED_MESSAGE = 'Could not sign out. Please try again.';

type SignOutState = 'idle' | 'pending' | 'done' | 'failed';

/**
 * Ends the session, then goes to the sign-in page. The user counts as signed out only when the
 * backend confirmed: on a failure the button shows an error and stays where it is. After success
 * it stays disabled while the page changes, and `refresh` drops pages the client router cached
 * while the user was signed in, so Back or a link never shows them without the proxy's check.
 * It is an icon button; its accessible name ("Sign out", then "Signing out…") says what it does.
 */
export function SignOutButton() {
  const router = useRouter();
  const [state, setState] = useState<SignOutState>('idle');
  const button = useRef<HTMLButtonElement>(null);

  // The disabled button lost focus to the page; give it back so a keyboard user can retry.
  useEffect(() => {
    if (state === 'failed') button.current?.focus();
  }, [state]);

  async function handleClick() {
    setState('pending');
    try {
      await signOut();
    } catch {
      setState('failed');
      return;
    }
    setState('done');
    router.replace(LOGIN_PATH);
    router.refresh();
  }

  const busy = state === 'pending' || state === 'done';
  const label = busy ? 'Signing out…' : 'Sign out';

  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        ref={button}
        type="button"
        variant="ghost"
        size="icon"
        className="text-muted-foreground"
        aria-label={label}
        title={label}
        disabled={busy}
        onClick={() => void handleClick()}
      >
        {busy ? <Loader2Icon aria-hidden className="animate-spin" /> : <LogOutIcon aria-hidden />}
      </Button>
      {state === 'failed' && (
        <p role="alert" className="max-w-48 text-right text-sm text-destructive">
          {SIGN_OUT_FAILED_MESSAGE}
        </p>
      )}
    </div>
  );
}

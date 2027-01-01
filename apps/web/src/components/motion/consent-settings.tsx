'use client';

import { MOTION_CONSENT } from '@repo/trpc/schemas';
import { useMutation } from '@tanstack/react-query';
import { useId, useRef, useState } from 'react';

import { ConfirmDialog } from '@/components/confirm-dialog';
import { LoadError } from '@/components/load-error';
import { Button } from '@/components/ui/button';
import { isUnauthorized, requestErrorMessage } from '@/lib/api-errors';
import { LIMITS_FAILED, WITHDRAW_FAILED } from '@/lib/motion/messages';
import { useTRPC } from '@/lib/trpc/client';

import { useLimitsCache, useMotionLimits } from './use-motion-limits';

type ConsentSettingsProps = {
  /** The dialog around this part is about to close, and would take the question with it. */
  isDisabled: boolean;
};

/** The part "Motion" in the settings of one's own profile: whether photos may go to other companies. */
export function ConsentSettings({ isDisabled }: ConsentSettingsProps) {
  const { data: limits, error, isFetching, refetch } = useMotionLimits();
  const cache = useLimitsCache();
  const [isAsking, setIsAsking] = useState(false);
  const headingId = useId();
  const section = useRef<HTMLElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const isWithdrawn = useRef(false);
  const withdraw = useMutation(
    useTRPC().animations.withdrawConsent.mutationOptions({ onSuccess: cache.reset }),
  );
  const names = new Intl.ListFormat('en').format(MOTION_CONSENT.companies);

  const confirm = () =>
    withdraw.mutate(undefined, {
      onSuccess: () => {
        isWithdrawn.current = true;
        setIsAsking(false);
      },
    });

  const ask = () => {
    isWithdrawn.current = false;
    withdraw.reset();
    setIsAsking(true);
  };

  return (
    <section
      ref={section}
      tabIndex={-1}
      aria-labelledby={headingId}
      className="grid justify-items-start gap-2 border-t pt-4 outline-none focus-visible:rounded-sm focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <h3 id={headingId} className="font-medium">
        Motion
      </h3>
      {!limits && !error ? <p className="text-muted-foreground">Loading…</p> : null}
      {/* After a 401 the provider is already on its way to the sign-in page. */}
      {!limits && error && !isUnauthorized(error) ? (
        <LoadError message={LIMITS_FAILED} isRetrying={isFetching} onRetry={() => void refetch()} />
      ) : null}
      {limits?.hasConsent ? (
        <>
          <p className="text-muted-foreground">
            {`You have agreed that your photos and prompts are sent to ${names} when you make a loop with “Subtle motion”, “Water and sky” or “Custom prompt”.`}
          </p>
          <Button
            ref={button}
            type="button"
            variant="outline"
            size="sm"
            disabled={isDisabled}
            onClick={ask}
          >
            Take back consent
          </Button>
        </>
      ) : null}
      {limits && !limits.hasConsent ? (
        <p className="text-muted-foreground">
          You have not agreed that your photos are sent to other companies. We ask before the first
          loop that needs it.
        </p>
      ) : null}

      {/* Not beside its button: the limits can be read again while the dialog is open. */}
      <ConfirmDialog
        open={isAsking}
        onClose={() => setIsAsking(false)}
        onConfirm={confirm}
        isBusy={withdraw.isPending}
        error={withdraw.error ? requestErrorMessage(withdraw.error, WITHDRAW_FAILED) : undefined}
        // The button goes away with the consent.
        returnFocus={() => (isWithdrawn.current ? null : button.current) ?? section.current}
        title="Take back your consent?"
        description="Photos that were already sent cannot be called back. Loops that you have or that are being made stay."
        confirmLabel="Take back"
        cancelLabel="Keep consent"
      />
    </section>
  );
}

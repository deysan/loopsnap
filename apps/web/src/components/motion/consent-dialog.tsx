'use client';

import { MOTION_CONSENT } from '@repo/trpc/schemas';
import { useMutation } from '@tanstack/react-query';
import { LoaderCircle } from 'lucide-react';
import { useId, useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { FieldError } from '@/components/ui/field';
import { refusalMessage } from '@/lib/api-errors';
import { CONSENT_FAILED, RIGHTS } from '@/lib/motion/messages';
import { useTRPC } from '@/lib/trpc/client';

type ConsentDialogProps = {
  open: boolean;
  onClose: () => void;
  /** The server has stored that the user agrees. */
  onAgreed: () => void;
  /** The element that gets the focus when the dialog closes. */
  returnFocus: () => HTMLElement | null;
};

/** Asks before the first photo goes to the companies behind some of the styles. */
export function ConsentDialog({ open, onClose, onAgreed, returnFocus }: ConsentDialogProps) {
  const [isBusy, setIsBusy] = useState(false);

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !isBusy && onClose()}>
      <DialogContent
        showCloseButton={false}
        finalFocus={returnFocus}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
      >
        {/* Lives only while the dialog is open, so the checkbox is never ticked for the user. */}
        <ConsentQuestion onAgreed={onAgreed} onBusyChange={setIsBusy} />
      </DialogContent>
    </Dialog>
  );
}

function ConsentQuestion({
  onAgreed,
  onBusyChange,
}: Pick<ConsentDialogProps, 'onAgreed'> & { onBusyChange: (isBusy: boolean) => void }) {
  const [isAdult, setIsAdult] = useState(false);
  const rightsId = useId();
  const { version, companies, checkedBy, madeBy, keepsUnknownTime } = MOTION_CONSENT;
  const list = new Intl.ListFormat('en');
  const consent = useMutation(
    useTRPC().animations.consent.mutationOptions({
      onMutate: () => onBusyChange(true),
      onSettled: () => onBusyChange(false),
      onSuccess: onAgreed,
    }),
  );

  // Not a form: the events of a dialog also reach the form behind it.
  return (
    <>
      <DialogHeader>
        <DialogTitle>Send your photo to other companies?</DialogTitle>
        <DialogDescription>
          {`This style is made by AI of other companies. Your photo and your prompt are sent to ${list.format(companies)}: first ${checkedBy} checks them, then ${list.format(madeBy)} make the loop. We do not know how long ${keepsUnknownTime} keeps your photo. “Slow zoom” and “Parallax” are made by us, and your photo is not sent to anybody.`}
        </DialogDescription>
      </DialogHeader>
      <label className="flex w-fit cursor-pointer items-center gap-2 font-medium">
        <input
          type="checkbox"
          checked={isAdult}
          onChange={(event) => setIsAdult(event.target.checked)}
          className="size-4 accent-primary"
        />
        I am 18 or older
      </label>
      <div id={rightsId} className="space-y-1">
        <p>By choosing “Agree” you also say:</p>
        <p className="font-medium">{RIGHTS}</p>
      </div>
      <FieldError>
        {consent.error ? refusalMessage(consent.error, CONSENT_FAILED) : null}
      </FieldError>
      <DialogFooter>
        <DialogClose disabled={consent.isPending} render={<Button variant="outline" />}>
          Not now
        </DialogClose>
        <Button
          disabled={!isAdult || consent.isPending}
          focusableWhenDisabled={consent.isPending}
          aria-describedby={rightsId}
          className="data-disabled:opacity-50"
          onClick={() => consent.mutate({ version, isAdult: true })}
        >
          {consent.isPending ? (
            <LoaderCircle aria-hidden className="animate-spin motion-reduce:animate-none" />
          ) : null}
          Agree
        </Button>
      </DialogFooter>
    </>
  );
}

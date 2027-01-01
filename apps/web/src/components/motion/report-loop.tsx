'use client';

import type { ReportReason } from '@repo/trpc/schemas';
import { useMutation } from '@tanstack/react-query';
import { FlagIcon, LoaderCircle } from 'lucide-react';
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
  DialogTrigger,
} from '@/components/ui/dialog';
import { FieldError } from '@/components/ui/field';
import { isNotFound, requestErrorMessage } from '@/lib/api-errors';
import { REPORT_FAILED, REPORT_GONE, REPORT_SENT, REPORTED_BEFORE } from '@/lib/motion/messages';
import { useTRPC } from '@/lib/trpc/client';

const REASONS: readonly { reason: ReportReason; label: string }[] = [
  { reason: 'sexual', label: 'Sexual content' },
  { reason: 'violence', label: 'Violence' },
  { reason: 'hate', label: 'Hate' },
  { reason: 'person_without_consent', label: 'Shows a person who did not agree' },
  { reason: 'other', label: 'Something else' },
];

type ReportLoopProps = {
  postId: string;
  /** What to tell the user beside the loop, when the dialog has closed. Null when a new one begins. */
  onChange: (notice: string | null) => void;
};

/** "Report" on somebody else's loop, and its dialog. */
export function ReportLoop({ postId, onChange }: ReportLoopProps) {
  const [open, setOpen] = useState(false);
  const [isBusy, setIsBusy] = useState(false);

  const handleOpenChange = (next: boolean) => {
    // Closing now would hide the result of the report that is on its way.
    if (!next && isBusy) return;
    if (next) onChange(null);
    setOpen(next);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger render={<Button type="button" variant="outline" size="sm" />}>
        <FlagIcon aria-hidden />
        Report
      </DialogTrigger>
      <DialogContent showCloseButton={false} className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        {/* Lives only while the dialog is open, so every report starts without a reason. */}
        <ReportQuestion
          postId={postId}
          isBusy={isBusy}
          onBusyChange={setIsBusy}
          onSent={(wasReported) => {
            setOpen(false);
            onChange(wasReported ? REPORTED_BEFORE : REPORT_SENT);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

type ReportQuestionProps = {
  postId: string;
  isBusy: boolean;
  onBusyChange: (isBusy: boolean) => void;
  onSent: (wasReported: boolean) => void;
};

function ReportQuestion({ postId, isBusy, onBusyChange, onSent }: ReportQuestionProps) {
  const id = useId();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const report = useMutation(
    useTRPC().posts.reportPost.mutationOptions({
      onSettled: () => onBusyChange(false),
      onSuccess: ({ wasReported }) => onSent(wasReported),
    }),
  );

  const send = () => {
    if (reason === null) return;
    // Set by the click itself, so the button is disabled before a second click can come.
    onBusyChange(true);
    report.mutate({ postId, reason });
  };

  // Not a form: the events of a dialog also reach a form behind it.
  return (
    <>
      <DialogHeader>
        <DialogTitle>Report this loop?</DialogTitle>
        <DialogDescription>
          Tell us what is wrong with it. The author is not told that it was you. The post stays in
          the feed.
        </DialogDescription>
      </DialogHeader>
      <fieldset disabled={isBusy} className="grid gap-1.5">
        <legend className="mb-1.5 font-medium">Reason</legend>
        {REASONS.map(({ reason: value, label }) => (
          <label
            key={value}
            className="flex cursor-pointer items-center gap-2.5 rounded-lg border px-2.5 py-2 has-checked:border-primary has-focus-visible:ring-3 has-focus-visible:ring-ring/50 has-disabled:cursor-not-allowed has-disabled:opacity-60"
          >
            <input
              type="radio"
              name={id}
              value={value}
              checked={value === reason}
              onChange={() => setReason(value)}
              className="size-4 shrink-0 accent-primary outline-none"
            />
            {label}
          </label>
        ))}
      </fieldset>
      <FieldError>
        {report.error
          ? requestErrorMessage(
              report.error,
              isNotFound(report.error) ? REPORT_GONE : REPORT_FAILED,
            )
          : null}
      </FieldError>
      <DialogFooter>
        <DialogClose disabled={isBusy} render={<Button variant="outline" />}>
          Cancel
        </DialogClose>
        {/* Keeps the focus while it sends, so a keyboard user can try again after a failure. */}
        <Button
          disabled={reason === null || isBusy}
          focusableWhenDisabled={isBusy}
          className="data-disabled:opacity-50"
          onClick={send}
        >
          {isBusy ? (
            <LoaderCircle aria-hidden className="animate-spin motion-reduce:animate-none" />
          ) : null}
          Send report
        </Button>
      </DialogFooter>
    </>
  );
}

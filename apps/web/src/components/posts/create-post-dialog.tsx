'use client';

import { Plus } from 'lucide-react';
import { useEffect, useRef } from 'react';

import { ConfirmDialog } from '@/components/confirm-dialog';
import { ConsentDialog } from '@/components/motion/consent-dialog';
import { LoopPreview } from '@/components/motion/loop-preview';
import { LoopStatus } from '@/components/motion/loop-status';
import { MakingView } from '@/components/motion/making-view';
import { MotionView } from '@/components/motion/motion-view';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { refusalMessage } from '@/lib/api-errors';
import { CANCEL_FAILED, DISCARD_FAILED } from '@/lib/motion/messages';
import type { CreatePostFormData } from '@/lib/posts/schemas';

import { PhotoForm } from './photo-form';
import { useCreatePost } from './use-create-post';

type CreatePostDialogProps = {
  /** Shares an ordinary photo. A rejection's message is shown in the dialog, which stays open. */
  onShare: (data: CreatePostFormData) => Promise<void>;
};

/**
 * The "Create post" button (fixed at the bottom right of large screens, in the flow on smaller ones)
 * and its "Create new post" dialog. It has four views: the photo with its caption, the Motion step, the
 * wait for a loop, and the finished loop. `useCreatePost` says which one is on screen.
 *
 * What the user enters survives closing the dialog with Escape; "Back" clears it. While sharing, the
 * form is disabled and the dialog cannot be closed.
 */
export function CreatePostDialog({ onShare }: CreatePostDialogProps) {
  const post = useCreatePost(onShare);
  const { view, place, draft, loop, cancel, discard } = post;
  const content = useRef<HTMLDivElement>(null);
  const createButton = useRef<HTMLButtonElement>(null);
  const discardButton = useRef<HTMLButtonElement>(null);
  const { isBusy } = draft;

  // The button that was used goes away with its view, or is disabled while a post is shared.
  useEffect(() => {
    const active = document.activeElement;
    if (active === null || active === document.body) content.current?.focus();
  }, [view, place, isBusy]);

  // "Create loop" when it is still there, for example after "Not now".
  const returnFocus = () => createButton.current ?? content.current;
  const state = post.isMaking ? 'making' : view === 'preview' || post.otherLoop ? 'ready' : null;

  return (
    <Dialog open={post.open} onOpenChange={post.onOpenChange}>
      <DialogTrigger
        render={
          <Button
            aria-label="Create post"
            className="size-11 rounded-full lg:fixed lg:right-6 lg:bottom-6 lg:z-40 lg:size-14 lg:shadow-lg lg:hover:shadow-xl"
          />
        }
      >
        <Plus aria-hidden className="size-6" />
      </DialogTrigger>
      <DialogContent
        // While sharing the dialog cannot close, so its close button is not offered.
        showCloseButton={!isBusy}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle>Create new post</DialogTitle>
        </DialogHeader>
        <div ref={content} tabIndex={-1} className="grid min-w-0 gap-4 outline-none">
          <LoopStatus
            state={state}
            otherLoop={post.otherLoop ?? post.endedElsewhere}
            onShow={post.show}
            onShowOtherPhoto={post.hasOtherDraft ? post.showOtherDraft : undefined}
            isDisabled={isBusy}
          />
          {view === 'photo' ? (
            <PhotoForm draft={draft} onBack={post.back} onAnimate={post.animate} />
          ) : null}
          {view === 'motion' ? (
            <MotionView
              photoUrl={draft.photoUrl}
              preset={draft.preset}
              prompt={draft.prompt}
              onChange={post.change}
              hasOtherLoop={post.otherLoop !== undefined}
              failedLoop={post.failedLoop}
              refusal={post.refusal}
              onSkip={post.skipMotion}
              onCreate={post.createLoop}
              createButton={createButton}
            />
          ) : null}
          {view === 'making' ? (
            <MakingView
              photoUrl={draft.photoUrl}
              isStarting={post.isStarting}
              isCanceling={cancel.isPending}
              error={cancel.error ? refusalMessage(cancel.error, CANCEL_FAILED) : undefined}
              onCancel={() => loop && cancel.mutate(loop.id)}
              onNewPhoto={post.newPhoto}
            />
          ) : null}
          {view === 'preview' && loop ? (
            <LoopPreview
              loop={loop}
              draft={draft}
              onDiscard={post.askDiscard}
              onNewPhoto={post.newPhoto}
              discardButton={discardButton}
            />
          ) : null}
        </div>

        {/* Here and not in their views, which can go away before they are closed. */}
        <ConsentDialog
          open={post.question === 'consent'}
          onClose={post.closeQuestion}
          onAgreed={post.onAgreed}
          returnFocus={returnFocus}
        />
        <ConfirmDialog
          open={post.question === 'discard'}
          onClose={post.closeQuestion}
          onConfirm={post.confirmDiscard}
          isBusy={discard.isPending}
          error={discard.error ? refusalMessage(discard.error, DISCARD_FAILED) : undefined}
          returnFocus={() => discardButton.current ?? content.current}
          title="Discard this loop?"
          description="This cannot be undone. The loop still counts for today."
          confirmLabel="Discard"
          cancelLabel="Keep loop"
        />
        <ConfirmDialog
          open={post.question === 'replace'}
          onClose={post.closeQuestion}
          onConfirm={post.confirmReplace}
          isBusy={false}
          error={undefined}
          returnFocus={() => content.current}
          title="Drop your other photo?"
          description="You have two photos that are not shared yet. To show the loop, the one that is not on screen has to go, with its caption and prompt."
          confirmLabel="Drop photo"
          cancelLabel="Keep photo"
        />
      </DialogContent>
    </Dialog>
  );
}

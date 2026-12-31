'use client';

import type { Animation } from '@repo/trpc/schemas';
import { LoaderCircle } from 'lucide-react';
import type { RefObject } from 'react';

import { FormRootError } from '@/components/form/form-root-error';
import { CaptionField } from '@/components/posts/caption-field';
import type { PostDraft } from '@/components/posts/use-post-draft';
import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import { keptText } from '@/lib/motion/messages';

import { AiLabel } from './ai-label';
import { LoopPlayer } from './loop-player';

type LoopPreviewProps = {
  loop: Animation;
  draft: PostDraft;
  onDiscard: () => void;
  onNewPhoto: () => void;
  discardButton: RefObject<HTMLButtonElement | null>;
};

/** The finished loop, before anybody else can see it: watch it, then share or discard it. */
export function LoopPreview({
  loop,
  draft,
  onDiscard,
  onNewPhoto,
  discardButton,
}: LoopPreviewProps) {
  const { form, submit, isBusy, canShare } = draft;

  return (
    <form onSubmit={submit} noValidate aria-busy={isBusy}>
      <fieldset disabled={isBusy} className="grid gap-4">
        <div className="relative aspect-square w-full overflow-hidden rounded-lg bg-black">
          {loop.files ? <LoopPlayer files={loop.files} label="Your loop" fit="contain" /> : null}
        </div>
        <div className="space-y-1">
          <AiLabel />
          {loop.expiresAt ? (
            <p className="text-xs text-muted-foreground">{keptText(loop.expiresAt)}</p>
          ) : null}
        </div>

        <CaptionField registration={form.register('caption')} />
        <FormRootError error={form.formState.errors.root} />

        <DialogFooter>
          <Button ref={discardButton} type="button" variant="outline" onClick={onDiscard}>
            Discard
          </Button>
          <Button type="button" variant="outline" onClick={onNewPhoto}>
            New photo
          </Button>
          <Button type="submit" disabled={!canShare || isBusy}>
            {isBusy ? (
              <LoaderCircle aria-hidden className="animate-spin motion-reduce:animate-none" />
            ) : null}
            Share
          </Button>
        </DialogFooter>
      </fieldset>
    </form>
  );
}

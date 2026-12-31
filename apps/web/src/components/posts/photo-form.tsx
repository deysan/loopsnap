'use client';

import { LoaderCircle, SparklesIcon } from 'lucide-react';

import { FormRootError } from '@/components/form/form-root-error';
import { PhotoDropZone } from '@/components/photo/photo-drop-zone';
import { PhotoPreview } from '@/components/photo/photo-preview';
import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import { FieldError } from '@/components/ui/field';

import { CaptionField } from './caption-field';
import type { PostDraft } from './use-post-draft';

type PhotoFormProps = {
  draft: PostDraft;
  onBack: () => void;
  onAnimate: () => void;
};

/** A photo picked or dropped, its preview, a caption, "Animate" for Motion, and "Share". */
export function PhotoForm({ draft, onBack, onAnimate }: PhotoFormProps) {
  const { form, picker, photoUrl, submit, isBusy, canShare } = draft;

  return (
    <form onSubmit={submit} noValidate aria-busy={isBusy}>
      <fieldset disabled={isBusy} className="grid gap-4">
        {photoUrl ? (
          <PhotoPreview src={photoUrl} onRemove={picker.clear} />
        ) : (
          <PhotoDropZone onSelect={picker.select} />
        )}
        {picker.error ? <FieldError>{picker.error}</FieldError> : null}
        {photoUrl ? (
          <Button type="button" variant="outline" onClick={onAnimate}>
            <SparklesIcon aria-hidden />
            Animate
          </Button>
        ) : null}

        <CaptionField registration={form.register('caption')} />
        <FormRootError error={form.formState.errors.root} />

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onBack}>
            Back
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

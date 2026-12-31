'use client';

import {
  ANIMATION_PROMPT_MAX_LENGTH,
  animationPromptSchema,
  type Animation,
  type AnimationPreset,
} from '@repo/trpc/schemas';
import Image from 'next/image';
import { useId, type RefObject } from 'react';

import { LoadError } from '@/components/load-error';
import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { isUnauthorized } from '@/lib/api-errors';
import {
  canStartLoop,
  failureMessage,
  isStyleAvailable,
  LIMITS_FAILED,
  loopsLeftText,
  mayWorkAgain,
  motionNotice,
} from '@/lib/motion/messages';
import { isFalStyle } from '@/lib/motion/styles';

import { StylePicker } from './style-picker';
import { useMotionLimits } from './use-motion-limits';

type MotionViewProps = {
  photoUrl: string | null;
  preset: AnimationPreset;
  prompt: string;
  onChange: (field: 'preset' | 'prompt', value: string) => void;
  /** Another loop is being made or waits. */
  hasOtherLoop: boolean;
  /** The last loop from this draft, when it failed and nothing has been changed since. */
  failedLoop: Animation | undefined;
  /** Why the last try to start a loop was refused. */
  refusal: string | null;
  onSkip: () => void;
  onCreate: (needsConsent: boolean) => void;
  createButton: RefObject<HTMLButtonElement | null>;
};

/** Where the user chooses how the photo moves, and reads what they can do today. */
export function MotionView({
  photoUrl,
  preset,
  prompt,
  onChange,
  hasOtherLoop,
  failedLoop,
  refusal,
  onSkip,
  onCreate,
  createButton,
}: MotionViewProps) {
  const promptId = useId();
  const { data: limits, error, isFetching, refetch } = useMotionLimits();
  const isCustom = preset === 'custom_prompt';
  const problem = refusal ?? (failedLoop ? failureMessage(failedLoop.failure) : null);
  // A refusal says the same as the notice, so only one of them is there.
  const notice = limits && refusal === null ? motionNotice(limits, hasOtherLoop) : null;
  const isRefused = failedLoop !== undefined && !mayWorkAgain(failedLoop.failure);
  const canCreate =
    limits !== undefined &&
    !isRefused &&
    canStartLoop(limits, hasOtherLoop, preset) &&
    (!isCustom || animationPromptSchema.safeParse(prompt).success);

  return (
    <div className="grid gap-4">
      <div className="flex items-center gap-3">
        {photoUrl ? (
          <Image
            src={photoUrl}
            alt="Preview of the selected photo"
            width={64}
            height={64}
            unoptimized
            className="size-16 rounded-lg bg-muted object-cover"
          />
        ) : null}
        <div className="min-w-0 space-y-1">
          <p className="font-medium">Turn your photo into a short loop</p>
          {limits?.isAvailable ? (
            <p className="text-muted-foreground">{loopsLeftText(limits)}</p>
          ) : null}
        </div>
      </div>

      {/* After a 401 the provider is already on its way to the sign-in page. */}
      {!limits && error && !isUnauthorized(error) ? (
        <LoadError message={LIMITS_FAILED} isRetrying={isFetching} onRetry={() => void refetch()} />
      ) : null}
      {notice ? <p className="rounded-lg bg-muted p-2.5">{notice}</p> : null}

      <StylePicker
        value={preset}
        onChange={(next) => onChange('preset', next)}
        isAvailable={(style) => !limits || isStyleAvailable(limits, style)}
      />

      {isCustom ? (
        <Field>
          <FieldLabel htmlFor={promptId}>Prompt</FieldLabel>
          <Textarea
            id={promptId}
            aria-describedby={`${promptId}-hint`}
            placeholder="The leaves move in the wind"
            rows={2}
            maxLength={ANIMATION_PROMPT_MAX_LENGTH}
            className="field-sizing-fixed resize-none"
            value={prompt}
            onChange={(event) => onChange('prompt', event.target.value)}
          />
          <FieldDescription id={`${promptId}-hint`}>
            {`Up to ${ANIMATION_PROMPT_MAX_LENGTH} characters`}
          </FieldDescription>
        </Field>
      ) : null}

      <FieldError>{problem}</FieldError>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onSkip}>
          Use photo without motion
        </Button>
        <Button
          ref={createButton}
          type="button"
          disabled={!canCreate}
          onClick={() => onCreate(isFalStyle(preset) && !limits?.hasConsent)}
        >
          {failedLoop && !isRefused && limits ? 'Try again' : 'Create loop'}
        </Button>
      </DialogFooter>
    </div>
  );
}

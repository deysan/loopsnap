'use client';

import type { Animation } from '@repo/trpc/schemas';
import { useRef, useState } from 'react';

import { LoopGoneError, useLoop } from '@/components/motion/use-loop';
import { isConsentMissing, refusalMessage } from '@/lib/api-errors';
import { isBeingMade, isOpenLoop, isReady } from '@/lib/motion/loops';
import { LOOP_GONE, SHARE_LOOP_FAILED } from '@/lib/motion/messages';
import type { CreatePostFormData } from '@/lib/posts/schemas';

import { usePostDraft } from './use-post-draft';

type Place = 0 | 1;
const otherPlace = (place: Place): Place => (place === 0 ? 1 : 0);

/**
 * The state of the "Create new post" dialog. It outlives the popup, so closing the dialog loses
 * nothing.
 *
 * There are two drafts: while a loop is being made or waits, an ordinary photo can be shared beside it.
 * A loop stays with the draft it was made from (`own`), so when it is canceled, fails or is discarded,
 * that draft is simply on screen again, with everything the user typed. Which view is shown follows
 * from the state of the loop; `step` only counts when the current draft has no open loop.
 */
export function useCreatePost(onSharePhoto: (data: CreatePostFormData) => Promise<void>) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<'photo' | 'motion'>('photo');
  const [current, setCurrent] = useState<Place>(0);
  const [own, setOwn] = useState<{ id: string; place: Place } | null>(null);
  const [isStarting, setIsStarting] = useState(false);
  /** The loop that is being shared. Its preview stays until the dialog is closed. */
  const [shared, setShared] = useState<Animation | null>(null);
  /** Why the last try to start a loop was refused. */
  const [refusal, setRefusal] = useState<string | null>(null);
  /** The failed loop after which the user has changed the style or the prompt. */
  const [changedAfter, setChangedAfter] = useState<string | null>(null);
  const [question, setQuestion] = useState<'consent' | 'discard' | null>(null);
  // A second click can come before React has rendered the first one.
  const isRunning = useRef(false);
  /** Whether an answer may still switch the view to the open loop: once in each opening. */
  const maySwitch = useRef(false);

  const loops = useLoop(open);
  if (own && loops.goneId === own.id) {
    setOwn(null);
    setStep('photo');
  }
  const ownLoop = own && loops.latest?.id === own.id ? loops.latest : undefined;
  const isAtOwn = own?.place === current;
  const loop = shared ?? (isAtOwn && ownLoop && isOpenLoop(ownLoop) ? ownLoop : undefined);
  const isReadyLoop = loop !== undefined && isReady(loop);
  const view = isStarting ? 'making' : !loop ? step : isReadyLoop ? 'preview' : 'making';

  async function share(data: CreatePostFormData): Promise<void> {
    if (view !== 'preview' || !loop) return onSharePhoto(data);
    setShared(loop);
    try {
      await loops.share.mutateAsync({ loop, caption: data.caption });
    } catch (error) {
      setShared(null);
      const isGone = error instanceof LoopGoneError;
      if (isGone) setStep('photo');
      const message = isGone ? LOOP_GONE : refusalMessage(error, SHARE_LOOP_FAILED);
      throw new Error(message, { cause: error });
    }
  }
  const options = { onShare: share, onShared: () => setOpen(false) };
  const drafts = [usePostDraft(options), usePostDraft(options)] as const;
  const draft = drafts[current];

  const failed = ownLoop?.status === 'failed' && ownLoop.id !== changedAfter ? ownLoop : undefined;
  const isSamePhoto =
    draft.photo !== null && 'key' in draft.photo && draft.photo.key === failed?.imageKey;

  /** Shows the loop with the draft it belongs to. */
  const show = (target: Animation) => {
    if (own?.id === target.id) {
      setCurrent(own.place);
    } else {
      const place = otherPlace(current);
      drafts[place].fillFrom(target);
      setOwn({ id: target.id, place });
      setCurrent(place);
    }
    setStep('motion');
    setRefusal(null);
  };

  const switchTo = (target: Animation | undefined) => {
    if (!target || !isOpenLoop(target) || !maySwitch.current || !draft.isEmpty()) return;
    maySwitch.current = false;
    show(target);
  };

  /** Asks the server for the open loop, whenever the dialog opens. */
  const refresh = async () => {
    const newest = await loops.read();
    if (!newest) return;
    const wasOpen = ownLoop && isOpenLoop(ownLoop) && ownLoop.id === newest.id;
    if (!own || !wasOpen || newest.closedReason === null) return switchTo(newest);
    // The loop was closed while the page did not look: in another tab, or after its 24 hours.
    if (newest.closedReason === 'shared') {
      drafts[own.place].clear();
      setOwn(null);
    } else {
      drafts[own.place].form.setError('root', { message: LOOP_GONE });
    }
    if (isAtOwn) setStep('photo');
  };

  const onOpenChange = (next: boolean) => {
    // Closing now would hide the result of the share that is running.
    if (!next && draft.isSharing) return;
    if (next) {
      // After a successful share, the next opening starts empty. Resetting here and not on success
      // keeps the form disabled until the dialog has closed.
      if (draft.isBusy) {
        draft.clear();
        setShared(null);
        setStep('photo');
        if (isAtOwn) setOwn(null);
      }
      maySwitch.current = !isStarting;
      if (!isStarting) {
        // The loop that the page knows already is shown at once.
        if (!shared) switchTo(loops.latest);
        void refresh();
      }
    }
    setOpen(next);
  };

  /** Makes a loop from the current draft. */
  const start = async () => {
    const { photo, preset, prompt } = draft.form.getValues();
    if (isRunning.current || photo === null) return;
    isRunning.current = true;
    maySwitch.current = false;
    setRefusal(null);
    setIsStarting(true);
    const request = { photo, preset, prompt, onUploaded: draft.setUploaded };
    loops.cancel.reset();
    try {
      const started = await loops.start.mutateAsync(request);
      setOwn({ id: started.id, place: current });
    } catch (error) {
      // The page did not know that the consent is missing, or for other companies.
      if (isConsentMissing(error)) setQuestion('consent');
      else setRefusal(await loops.explain(error));
    }
    setStep('motion');
    setIsStarting(false);
    isRunning.current = false;
  };

  /** After another style or prompt, the last message is no longer about what is on screen. */
  const change = (field: 'preset' | 'prompt', value: string) => {
    draft.form.setValue(field, value, { shouldDirty: true });
    setRefusal(null);
    if (failed) setChangedAfter(failed.id);
  };

  // The user looks at a draft, while the loop belongs to the other one.
  const elsewhere = view === 'photo' || view === 'motion' ? loops.latest : undefined;

  return {
    open,
    onOpenChange,
    view,
    draft,
    /** The loop of the current draft. Undefined while it is being started. */
    loop,
    isStarting,
    question,
    closeQuestion: () => setQuestion(null),
    /** An open loop that is not on screen. No other one can be started. */
    otherLoop: elsewhere && isOpenLoop(elsewhere) ? elsewhere : undefined,
    isMaking: view === 'making' || (elsewhere !== undefined && isBeingMade(elsewhere)),
    /** The loop failed while the user was looking at the other draft. */
    failedElsewhere: failed && !isAtOwn ? failed : undefined,
    /** The loop of this draft failed, and nothing has been changed since. */
    hasFailed: failed !== undefined && isAtOwn && isSamePhoto,
    refusal,
    animate: () => {
      draft.form.clearErrors('root');
      setStep('motion');
    },
    skipMotion: () => {
      setStep('photo');
      setRefusal(null);
    },
    back: () => {
      draft.clear();
      if (isAtOwn) setOwn(null);
    },
    show,
    /** An empty form for an ordinary photo, beside the loop. */
    newPhoto: () => {
      const place = otherPlace(current);
      maySwitch.current = false;
      drafts[place].clear();
      setCurrent(place);
      setStep('photo');
      setRefusal(null);
    },
    change,
    createLoop: (needsConsent: boolean) => {
      if (needsConsent) setQuestion('consent');
      else void start();
    },
    /** The user has agreed: goes on by itself. */
    onAgreed: () => {
      setQuestion(null);
      void start();
    },
    cancel: loops.cancel,
    discard: loops.discard,
    askDiscard: () => {
      loops.discard.reset();
      setQuestion('discard');
    },
    confirmDiscard: () => {
      if (loop) loops.discard.mutate(loop.id, { onSuccess: () => setQuestion(null) });
    },
  };
}

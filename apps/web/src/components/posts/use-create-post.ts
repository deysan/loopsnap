'use client';

import type { Animation } from '@repo/trpc/schemas';
import { useEffect, useRef, useState } from 'react';

import { LoopGoneError, useLoop } from '@/components/motion/use-loop';
import { isConsentMissing, refusalMessage } from '@/lib/api-errors';
import { isBeingMade, isDropped, isOpenLoop, isReady } from '@/lib/motion/loops';
import { LOOP_GONE, SHARE_LOOP_FAILED } from '@/lib/motion/messages';
import type { CreatePostFormData } from '@/lib/posts/schemas';

import { usePostDraft } from './use-post-draft';

type Place = 0 | 1;
type Step = 'photo' | 'motion';
const otherPlace = (place: Place): Place => (place === 0 ? 1 : 0);

/**
 * The state of the "Create new post" dialog. It outlives the popup, so closing the dialog loses
 * nothing.
 *
 * There are two drafts: while a loop is being made or waits, an ordinary photo can be shared beside it.
 * A loop stays with the draft it was made from (`own`), so when it is canceled, fails or is discarded,
 * that draft is simply on screen again, with everything the user typed. As long as the draft that is
 * not on screen holds something, a button leads to it. Which view is shown follows
 * from the state of the loop; the step of a draft only counts when that draft has no open loop.
 */
export function useCreatePost(onSharePhoto: (data: CreatePostFormData) => Promise<void>) {
  const [open, setOpen] = useState(false);
  const [steps, setSteps] = useState<Record<Place, Step>>({ 0: 'photo', 1: 'photo' });
  const [current, setCurrent] = useState<Place>(0);
  const [own, setOwn] = useState<{ id: string; place: Place } | null>(null);
  const [isStarting, setIsStarting] = useState(false);
  /** The loop that is being shared. Its preview stays until the dialog is closed. */
  const [shared, setShared] = useState<Animation | null>(null);
  /** Why the last try to start a loop was refused. */
  const [refusal, setRefusal] = useState<string | null>(null);
  /** The failed loop after which the user has changed the style or the prompt. */
  const [changedAfter, setChangedAfter] = useState<string | null>(null);
  const [question, setQuestion] = useState<'consent' | 'discard' | 'replace' | null>(null);
  /** The last loop that was closed. `reason` is null when the user did it here, and so knows about it. */
  const [lastClosed, setLastClosed] = useState<{
    id: string;
    place: Place;
    reason: Animation['closedReason'];
  } | null>(null);
  const toldClosed = useRef<typeof lastClosed>(null);
  // A second click can come before React has rendered the first one.
  const isRunning = useRef(false);
  /** Whether an answer may still switch the view to the open loop: once in each opening. */
  const maySwitch = useRef(false);

  // Each draft has its own step, so a late answer about a loop never moves the other draft.
  const setStep = (place: Place, step: Step) => setSteps((all) => ({ ...all, [place]: step }));

  const loops = useLoop(open);
  if (own && loops.goneId === own.id) {
    setOwn(null);
    setStep(own.place, 'photo');
  }
  const ownLoop = own && loops.latest?.id === own.id ? loops.latest : undefined;
  const isAtOwn = own?.place === current;

  // The loop was closed in another tab, or after its 24 hours. However the page learns about it: at the
  // next opening, or while the loop is on screen.
  const closedReason = ownLoop?.closedReason ?? null;
  if (own && closedReason && lastClosed?.id !== own.id) {
    const { variables: discardedId, isError } = loops.discard;
    // Also when only the answer to that was lost.
    const isDiscardedHere =
      discardedId === own.id &&
      (closedReason === 'discarded' || (closedReason === 'expired' && !isError));
    // `share` handles its own errors.
    const isOwnDoing = shared?.id === own.id || isDiscardedHere;
    setLastClosed({ ...own, reason: isOwnDoing ? null : closedReason });
    if (!isOwnDoing) {
      setStep(own.place, 'photo');
      if (closedReason === 'shared') setOwn(null);
      // There is nothing left to discard.
      if (isAtOwn && question === 'discard') setQuestion(null);
    }
  }
  const loop = shared ?? (isAtOwn && ownLoop && isOpenLoop(ownLoop) ? ownLoop : undefined);
  const isReadyLoop = loop !== undefined && isReady(loop);
  const view = isStarting ? 'making' : !loop ? steps[current] : isReadyLoop ? 'preview' : 'making';

  async function share(data: CreatePostFormData): Promise<void> {
    if (view !== 'preview' || !loop) return onSharePhoto(data);
    setShared(loop);
    try {
      await loops.share.mutateAsync({ loop, caption: data.caption });
    } catch (error) {
      setShared(null);
      const isGone = error instanceof LoopGoneError;
      if (isGone) setStep(current, 'photo');
      const message = isGone ? LOOP_GONE : refusalMessage(error, SHARE_LOOP_FAILED);
      throw new Error(message, { cause: error });
    }
  }
  const options = { onShare: share, onShared: () => setOpen(false) };
  const drafts = [usePostDraft(options), usePostDraft(options)] as const;
  const draft = drafts[current];
  const other = drafts[otherPlace(current)];

  // The form is not a state of React, so it follows after the render. Once for each closed loop.
  useEffect(() => {
    if (!lastClosed?.reason || toldClosed.current === lastClosed) return;
    toldClosed.current = lastClosed;
    const closed = drafts[lastClosed.place];
    if (lastClosed.reason === 'shared') closed.clear();
    else closed.form.setError('root', { message: LOOP_GONE });
  });

  const failed = ownLoop?.status === 'failed' && ownLoop.id !== changedAfter ? ownLoop : undefined;
  const isSamePhoto =
    draft.photo !== null && 'key' in draft.photo && draft.photo.key === failed?.imageKey;

  const showAt = (place: Place, target: Animation) => {
    setCurrent(place);
    setStep(place, isDropped(target) ? 'photo' : 'motion');
    setRefusal(null);
  };

  /** Shows a loop that the page did not know, with a draft made from it. */
  const adopt = (place: Place, target: Animation) => {
    drafts[place].fillFrom(target);
    setOwn({ id: target.id, place });
    showAt(place, target);
  };

  /** Shows the loop with the draft it belongs to. `from` is the draft on screen. */
  const show = (target: Animation, from: Place = current) => {
    if (own?.id === target.id) return showAt(own.place, target);
    const places: Place[] = [otherPlace(from), from];
    const free = places.find((place) => drafts[place].isEmpty());
    // Both drafts hold something: the user decides whether one of them goes.
    if (free === undefined) setQuestion('replace');
    else adopt(free, target);
  };

  const switchTo = (target: Animation | undefined, from: Place) => {
    if (!target || !isOpenLoop(target) || !maySwitch.current || !drafts[from].isEmpty()) return;
    maySwitch.current = false;
    show(target, from);
  };

  /** Asks the server for the open loop, whenever the dialog opens. `from` is the draft on screen. */
  const refresh = async (from: Place) => {
    switchTo(await loops.read(), from);
  };

  const onOpenChange = (next: boolean) => {
    // Closing now would hide the result of the share that is running.
    if (!next && draft.isSharing) return;
    if (next) {
      let from = current;
      // After a successful share, the next opening starts empty, or with the other draft if that one
      // holds something. Resetting here and not on success keeps the form disabled until the dialog
      // has closed.
      if (draft.isBusy) {
        draft.clear();
        setShared(null);
        setStep(current, 'photo');
        if (isAtOwn) setOwn(null);
        if (other.hasInput) {
          from = otherPlace(current);
          setCurrent(from);
        }
      }
      maySwitch.current = !isStarting;
      if (!isStarting) {
        // The loop that the page knows already is shown at once.
        if (!shared) switchTo(loops.latest, from);
        void refresh(from);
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
    setStep(current, 'motion');
    setIsStarting(false);
    isRunning.current = false;
  };

  /** After another style or prompt, the last message is no longer about what is on screen. */
  const change = (field: 'preset' | 'prompt', value: string) => {
    draft.form.setValue(field, value, { shouldDirty: true });
    setRefusal(null);
    // The failure of the other draft's loop stays: the user has not seen that draft since.
    if (failed && isAtOwn) setChangedAfter(failed.id);
  };

  // The user looks at a draft, while the loop belongs to the other one.
  const elsewhere = view === 'photo' || view === 'motion' ? loops.latest : undefined;
  const otherLoop = elsewhere && isOpenLoop(elsewhere) ? elsewhere : undefined;
  const hasEnded = failed !== undefined || (ownLoop !== undefined && isDropped(ownLoop));
  /** The loop failed or was closed while the user was looking at the other draft. */
  const endedElsewhere = elsewhere && hasEnded && !isAtOwn ? ownLoop : undefined;
  /** The button for the open loop leads to the draft that is not on screen. */
  const isLoopOfOther = otherLoop !== undefined && otherLoop.id === own?.id && !isAtOwn;

  return {
    open,
    onOpenChange,
    view,
    /** Which of the two drafts is on screen. */
    place: current,
    draft,
    /** The loop of the current draft. Undefined while it is being started. */
    loop,
    isStarting,
    question,
    closeQuestion: () => setQuestion(null),
    /** An open loop that is not on screen. No other one can be started. */
    otherLoop,
    isMaking: view === 'making' || (elsewhere !== undefined && isBeingMade(elsewhere)),
    endedElsewhere,
    /** The other draft holds something, and no button for a loop leads to it. */
    hasOtherDraft: other.hasInput && !isStarting && !isLoopOfOther && !endedElsewhere,
    /** The loop of this draft, when it failed and nothing has been changed since. */
    failedLoop: isAtOwn && isSamePhoto ? failed : undefined,
    refusal,
    animate: () => {
      draft.form.clearErrors('root');
      setStep(current, 'motion');
    },
    skipMotion: () => {
      setStep(current, 'photo');
      setRefusal(null);
    },
    back: () => {
      draft.clear();
      if (isAtOwn) setOwn(null);
    },
    show: (target: Animation) => show(target),
    /** The user gives up the draft that is not on screen for a loop that the page did not know. */
    confirmReplace: () => {
      setQuestion(null);
      if (otherLoop) adopt(otherPlace(current), otherLoop);
    },
    /** To the draft that is not on screen, as the user has left it. */
    showOtherDraft: () => {
      maySwitch.current = false;
      // The user has seen how the loop of this draft ended: the other draft does not announce it.
      if (isAtOwn && hasEnded) setOwn(null);
      setCurrent(otherPlace(current));
      setRefusal(null);
    },
    /** An empty form for an ordinary photo, beside the loop. */
    newPhoto: () => {
      const place = otherPlace(current);
      maySwitch.current = false;
      drafts[place].clear();
      setCurrent(place);
      setStep(place, 'photo');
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

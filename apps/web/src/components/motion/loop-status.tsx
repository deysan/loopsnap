import type { Animation } from '@repo/trpc/schemas';

import { Button } from '@/components/ui/button';
import { FieldError } from '@/components/ui/field';
import { isDropped } from '@/lib/motion/loops';
import { failureMessage, LOOP_GONE, LOOP_MAKING, LOOP_READY } from '@/lib/motion/messages';

type LoopStatusProps = {
  /** What happens to the loop on screen, or to the open one that is not. Null without a loop. */
  state: 'making' | 'ready' | null;
  /** A loop that is not on screen: it is open, or it failed or was closed meanwhile. */
  otherLoop: Animation | undefined;
  onShow: (loop: Animation) => void;
  /** Leads to the other photo that the user has not shared. Undefined when there is none. */
  onShowOtherPhoto: (() => void) | undefined;
  /** While a post is shared, its draft has to stay on screen. */
  isDisabled: boolean;
};

const TEXTS = { making: LOOP_MAKING, ready: LOOP_READY };

/**
 * One line about the loop, in every view of the dialog. The status element always stays and only its
 * text changes, so a screen reader says each state once. The button leads to a loop that is not on
 * screen, to the photo that is left of it, or to the other photo that was not shared.
 */
export function LoopStatus({
  state,
  otherLoop,
  onShow,
  onShowOtherPhoto,
  isDisabled,
}: LoopStatusProps) {
  const isLost = otherLoop !== undefined && isDropped(otherLoop);
  const isFailed = otherLoop?.status === 'failed';
  const problem = isFailed ? failureMessage(otherLoop.failure) : isLost ? LOOP_GONE : null;

  return (
    // Without a text it takes no room: the margin is the gap below it.
    <div className="flex flex-wrap items-center justify-between gap-2 has-[>:only-child:empty]:-mb-4">
      <p role="status" className="font-medium">
        {state ? TEXTS[state] : null}
      </p>
      {problem ? <FieldError>{problem}</FieldError> : null}
      {otherLoop ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isDisabled}
          onClick={() => onShow(otherLoop)}
        >
          {isLost ? 'Show photo' : 'Show loop'}
        </Button>
      ) : null}
      {onShowOtherPhoto ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isDisabled}
          onClick={onShowOtherPhoto}
        >
          Show other photo
        </Button>
      ) : null}
    </div>
  );
}

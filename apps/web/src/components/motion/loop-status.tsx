import type { Animation } from '@repo/trpc/schemas';

import { Button } from '@/components/ui/button';
import { FieldError } from '@/components/ui/field';
import { isDropped } from '@/lib/motion/loops';
import { LOOP_FAILED, LOOP_GONE, LOOP_MAKING, LOOP_READY } from '@/lib/motion/messages';

type LoopStatusProps = {
  /** What happens to the loop on screen, or to the open one that is not. Null without a loop. */
  state: 'making' | 'ready' | null;
  /** A loop that is not on screen: it is open, or it failed or was closed meanwhile. */
  otherLoop: Animation | undefined;
  onShow: (loop: Animation) => void;
};

const TEXTS = { making: LOOP_MAKING, ready: LOOP_READY };

/**
 * One line about the loop, in every view of the dialog. The status element always stays and only its
 * text changes, so a screen reader says each state once. The button leads to a loop that is not on
 * screen, or to the photo that is left of it.
 */
export function LoopStatus({ state, otherLoop, onShow }: LoopStatusProps) {
  const isLost = otherLoop !== undefined && isDropped(otherLoop);
  const problem = otherLoop?.status === 'failed' ? LOOP_FAILED : isLost ? LOOP_GONE : null;

  return (
    // Without a text it takes no room: the margin is the gap below it.
    <div className="flex flex-wrap items-center justify-between gap-2 has-[>:only-child:empty]:-mb-4">
      <p role="status" className="font-medium">
        {state ? TEXTS[state] : null}
      </p>
      {problem ? <FieldError>{problem}</FieldError> : null}
      {otherLoop ? (
        <Button type="button" variant="outline" size="sm" onClick={() => onShow(otherLoop)}>
          {isLost ? 'Show photo' : 'Show loop'}
        </Button>
      ) : null}
    </div>
  );
}

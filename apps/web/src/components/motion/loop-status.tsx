import type { Animation } from '@repo/trpc/schemas';

import { Button } from '@/components/ui/button';
import { FieldError } from '@/components/ui/field';
import { LOOP_FAILED, LOOP_MAKING, LOOP_READY } from '@/lib/motion/messages';

type LoopStatusProps = {
  /** What happens to the loop on screen, or to the open one that is not. Null without a loop. */
  state: 'making' | 'ready' | null;
  /** A loop that is not on screen: it is open, or it failed meanwhile. */
  otherLoop: Animation | undefined;
  onShow: (loop: Animation) => void;
};

const TEXTS = { making: LOOP_MAKING, ready: LOOP_READY };

/**
 * One line about the loop, in every view of the dialog. The status element always stays and only its
 * text changes, so a screen reader says each state once. "Show loop" leads to a loop that is not on
 * screen.
 */
export function LoopStatus({ state, otherLoop, onShow }: LoopStatusProps) {
  return (
    // Without a text it takes no room: the margin is the gap below it.
    <div className="flex flex-wrap items-center justify-between gap-2 has-[>:only-child:empty]:-mb-4">
      <p role="status" className="font-medium">
        {state ? TEXTS[state] : null}
      </p>
      {otherLoop?.status === 'failed' ? <FieldError>{LOOP_FAILED}</FieldError> : null}
      {otherLoop ? (
        <Button type="button" variant="outline" size="sm" onClick={() => onShow(otherLoop)}>
          Show loop
        </Button>
      ) : null}
    </div>
  );
}

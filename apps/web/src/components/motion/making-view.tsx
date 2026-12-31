import { LoaderCircle } from 'lucide-react';
import Image from 'next/image';

import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import { FieldError } from '@/components/ui/field';

type MakingViewProps = {
  photoUrl: string | null;
  /** The server has not said yet that it makes the loop, so nothing can be canceled. */
  isStarting: boolean;
  isCanceling: boolean;
  /** Why the last try to cancel failed. */
  error: string | undefined;
  onCancel: () => void;
  onNewPhoto: () => void;
};

/**
 * The wait for a loop. The second click of a double click on "Create loop" lands here, so the buttons
 * stay disabled until the loop has started, and "Cancel" is not where that button was. With reduced
 * motion they do not fade when they are enabled: nothing moves here.
 */
export function MakingView({
  photoUrl,
  isStarting,
  isCanceling,
  error,
  onCancel,
  onNewPhoto,
}: MakingViewProps) {
  return (
    <div className="grid gap-4">
      <div className="relative aspect-square w-full overflow-hidden rounded-lg bg-muted">
        {photoUrl ? (
          <Image
            src={photoUrl}
            alt="The photo of your loop"
            fill
            unoptimized
            className="object-cover"
          />
        ) : null}
        <div className="absolute inset-0 grid place-items-center bg-black/40 text-white">
          <LoaderCircle aria-hidden className="size-10 animate-spin motion-reduce:animate-none" />
        </div>
      </div>
      <p className="text-muted-foreground">
        This can take about a minute. You can close this window meanwhile.
      </p>
      <FieldError>{error}</FieldError>
      <Button
        type="button"
        variant="outline"
        className="justify-self-start motion-reduce:transition-none"
        disabled={isStarting || isCanceling}
        onClick={onCancel}
      >
        Cancel
      </Button>
      <DialogFooter className="sm:justify-start">
        <Button
          type="button"
          variant="outline"
          className="motion-reduce:transition-none"
          disabled={isStarting}
          onClick={onNewPhoto}
        >
          New photo
        </Button>
      </DialogFooter>
    </div>
  );
}

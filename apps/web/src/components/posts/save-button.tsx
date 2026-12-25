import { BookmarkIcon } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

type SaveButtonProps = {
  isSaved: boolean;
  onToggle: () => void;
};

/** The bookmark under a post. As with `LikeButton`, `aria-pressed` tells the state, not the name. */
export function SaveButton({ isSaved, onToggle }: SaveButtonProps) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label="Save"
      aria-pressed={isSaved}
      onClick={onToggle}
    >
      {/* On a layer of its own for the same reason as the heart. */}
      <BookmarkIcon
        aria-hidden="true"
        className={cn('size-6 will-change-transform', isSaved && 'fill-current')}
      />
    </Button>
  );
}

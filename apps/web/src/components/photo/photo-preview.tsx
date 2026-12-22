'use client';

import { cn } from 'cn';
import { X } from 'lucide-react';
import Image from 'next/image';

import { Button } from '@/components/ui/button';

type PhotoPreviewProps = {
  /** A `blob:` address of the chosen photo (`useObjectUrl`). */
  src: string;
  onRemove: () => void;
  /** Cropped as it will be shown: `square` for a post, `circle` for a profile picture. */
  shape?: 'square' | 'circle';
};

/** The chosen photo, cropped as the app will show it, with a button to remove it. */
export function PhotoPreview({ src, onRemove, shape = 'square' }: PhotoPreviewProps) {
  const isCircle = shape === 'circle';
  return (
    <div className={cn('relative aspect-square', isCircle ? 'mx-auto w-32' : 'w-full')}>
      {/* A blob: address cannot go through the image optimiser. */}
      <Image
        src={src}
        alt="Preview of the selected photo"
        fill
        unoptimized
        className={cn('bg-muted object-cover', isCircle ? 'rounded-full' : 'rounded-lg')}
      />
      <Button
        type="button"
        variant="secondary"
        size="icon-sm"
        className={cn(
          'absolute bg-black/60 text-white hover:bg-black/80',
          isCircle ? 'top-0 right-0 rounded-full' : 'top-2 right-2',
        )}
        onClick={onRemove}
        aria-label="Remove photo"
      >
        <X aria-hidden />
      </Button>
    </div>
  );
}

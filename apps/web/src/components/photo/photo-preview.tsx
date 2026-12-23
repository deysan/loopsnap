'use client';

import { cn } from 'cn';
import { X } from 'lucide-react';
import Image from 'next/image';

import { Button } from '@/components/ui/button';

type PhotoPreviewProps = {
  /** A `blob:` address of the chosen photo (`useObjectUrl`). */
  src: string;
  onRemove: () => void;
  /** As it will be shown: `square` for a post, `circle` for a profile picture, `whole` for a story. */
  shape?: keyof typeof SHAPES;
};

const SHAPES = {
  square: {
    frame: 'aspect-square w-full',
    image: 'rounded-lg object-cover',
    button: 'top-2 right-2',
  },
  circle: {
    frame: 'mx-auto aspect-square w-32',
    image: 'rounded-full object-cover',
    button: 'top-0 right-0 rounded-full',
  },
  whole: { frame: 'h-96 w-full', image: 'rounded-lg object-contain', button: 'top-2 right-2' },
};

/** The chosen photo, cropped only as the app will crop it, with a button to remove it. */
export function PhotoPreview({ src, onRemove, shape = 'square' }: PhotoPreviewProps) {
  const { frame, image, button } = SHAPES[shape];
  return (
    <div className={cn('relative', frame)}>
      {/* A blob: address cannot go through the image optimiser. */}
      <Image
        src={src}
        alt="Preview of the selected photo"
        fill
        unoptimized
        className={cn('bg-muted', image)}
      />
      <Button
        type="button"
        variant="secondary"
        size="icon-sm"
        className={cn('absolute bg-black/60 text-white hover:bg-black/80', button)}
        onClick={onRemove}
        aria-label="Remove photo"
      >
        <X aria-hidden />
      </Button>
    </div>
  );
}

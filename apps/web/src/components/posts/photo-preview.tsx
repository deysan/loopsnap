'use client';

import { X } from 'lucide-react';
import Image from 'next/image';

import { Button } from '@/components/ui/button';

type PhotoPreviewProps = {
  /** A `blob:` address of the chosen photo (`useObjectUrl`). */
  src: string;
  onRemove: () => void;
};

/** The chosen photo, cropped to a square as the feed shows it, with a button to remove it. */
export function PhotoPreview({ src, onRemove }: PhotoPreviewProps) {
  return (
    <div className="relative aspect-square w-full overflow-hidden rounded-lg bg-muted">
      {/* A blob: address cannot go through the image optimiser. */}
      <Image
        src={src}
        alt="Preview of the selected photo"
        fill
        unoptimized
        className="object-cover"
      />
      <Button
        type="button"
        variant="secondary"
        size="icon-sm"
        className="absolute top-2 right-2 bg-black/60 text-white hover:bg-black/80"
        onClick={onRemove}
        aria-label="Remove photo"
      >
        <X aria-hidden />
      </Button>
    </div>
  );
}

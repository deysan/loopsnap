'use client';

import { cn } from 'cn';
import { ImageIcon, Upload } from 'lucide-react';
import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';

import { Button } from '@/components/ui/button';
import { PHOTO_ACCEPT } from '@/lib/posts/schemas';

type PhotoDropZoneProps = {
  /** Receives the first file the user picked or dropped, whatever its type: the caller checks it. */
  onSelect: (file: File) => void;
};

/**
 * Where a photo comes in: drag one from the computer onto the zone, or use "Select from computer",
 * which opens the browser's file chooser. The button is the keyboard path; the zone only takes
 * drops, and is highlighted while a file is dragged over it.
 */
export function PhotoDropZone({ onSelect }: PhotoDropZoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  // Without preventDefault on dragover the browser does not allow a drop and opens the file instead.
  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    // Moving onto a child of the zone also fires dragleave on the zone: ignore it.
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) {
      return;
    }
    setIsDragging(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files[0];
    if (file) onSelect(file);
  };

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Clear the input, so picking the same file again (after removing it) still fires change.
    event.target.value = '';
    if (file) onSelect(file);
  };

  return (
    <div
      data-dragging={isDragging || undefined}
      onDragEnter={handleDragOver}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={cn(
        'flex flex-col items-center gap-2 rounded-lg border-2 border-dashed border-muted-foreground/25 px-4 py-8 text-center transition-colors',
        'data-dragging:border-primary data-dragging:bg-muted/50',
      )}
    >
      <Upload className="size-10 text-muted-foreground" aria-hidden />
      <p className="text-base font-medium">Drag a photo here</p>
      <p className="text-muted-foreground">or</p>
      <Button type="button" variant="outline" onClick={() => inputRef.current?.click()}>
        <ImageIcon aria-hidden />
        Select from computer
      </Button>
      <p className="text-xs text-muted-foreground">JPEG, PNG, WebP or GIF, up to 5 MB</p>
      <input
        ref={inputRef}
        type="file"
        accept={PHOTO_ACCEPT}
        onChange={handleChange}
        hidden
        tabIndex={-1}
        aria-label="Photo file"
      />
    </div>
  );
}

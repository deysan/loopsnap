'use client';

import { DownloadIcon, LoaderCircle } from 'lucide-react';
import { useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { FieldError } from '@/components/ui/field';

export const GIF_FAILED_MESSAGE = 'The GIF could not be downloaded. Please try again.';

/** Time for the browser to start the download before the file is let go. */
const RELEASE_AFTER_MS = 10_000;

type DownloadGifButtonProps = {
  /** Address of the GIF. */
  src: string;
  postId: string;
};

/** The name says that the file is AI-generated, because the label of the post does not go along. */
export const gifName = (postId: string): string => `loopsnap-ai-generated-${postId.slice(-8)}.gif`;

/**
 * Saves the GIF of a loop. It loads the file itself: a plain link would save or open an error page
 * when the file is missing.
 */
export function DownloadGifButton({ src, postId }: DownloadGifButtonProps) {
  const [isLoading, setIsLoading] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  // A second click can come before React has disabled the button.
  const isRunning = useRef(false);

  const download = async () => {
    if (isRunning.current) return;
    isRunning.current = true;
    setIsLoading(true);
    setHasFailed(false);
    try {
      save(await loadGif(src), gifName(postId));
    } catch {
      setHasFailed(true);
    }
    isRunning.current = false;
    setIsLoading(false);
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={isLoading}
        focusableWhenDisabled
        onClick={() => void download()}
        className="data-disabled:opacity-50"
      >
        {isLoading ? (
          <LoaderCircle aria-hidden className="animate-spin motion-reduce:animate-none" />
        ) : (
          <DownloadIcon aria-hidden />
        )}
        Download GIF
      </Button>
      {hasFailed ? <FieldError className="w-full">{GIF_FAILED_MESSAGE}</FieldError> : null}
    </>
  );
}

async function loadGif(src: string): Promise<Blob> {
  const response = await fetch(src);
  if (!response.ok) throw new Error(`The GIF was answered with ${response.status}`);
  const file = await response.blob();
  if (file.type !== 'image/gif') throw new Error(`The GIF is a ${file.type}`);
  return file;
}

function save(file: Blob, name: string): void {
  const address = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = address;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(address), RELEASE_AFTER_MS);
}

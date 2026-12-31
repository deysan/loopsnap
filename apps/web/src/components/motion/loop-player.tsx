'use client';

import type { AnimationFiles } from '@repo/trpc/schemas';
import { PauseIcon, PlayIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

import { usePrefersReducedMotion } from './use-prefers-reduced-motion';

/** How much of the picture, or of the window, has to be filled before it plays by itself. */
const VISIBLE_PART = 0.5;
/** Every 5 %: a very high picture fills half of the window when only a small part of it is in view. */
const THRESHOLDS = Array.from({ length: 21 }, (_, index) => index / 20);

/**
 * Half of the picture is in view, or what is in view fills half of the height of the window. On a phone
 * in landscape a picture can be higher than two windows, so half of it never fits.
 */
function isWellInView({
  intersectionRatio,
  intersectionRect,
  rootBounds,
}: IntersectionObserverEntry): boolean {
  if (intersectionRatio >= VISIBLE_PART) return true;
  // The browser gives no bounds to a page inside a page of another site.
  const windowHeight = rootBounds?.height ?? window.innerHeight;
  return intersectionRatio > 0 && intersectionRect.height >= windowHeight * VISIBLE_PART;
}

type LoopPlayerProps = {
  files: AnimationFiles;
  /** What the loop shows, for screen readers. */
  label: string;
  /** `cover` cuts the loop to the shape of its frame, `contain` shows all of it. */
  fit: 'cover' | 'contain';
  className?: string;
};

/**
 * A loop with one button to pause and play it. It fills its parent, which has to be positioned and to
 * have a size, so nothing moves in the page when the video arrives.
 *
 * It plays by itself while enough of it is in view (`isWellInView`), unless the user asked for less motion. A
 * pause of the user stays, also after scrolling. No `autoPlay`: that ignores both.
 */
export function LoopPlayer({ files, label, fit, className }: LoopPlayerProps) {
  const video = useRef<HTMLVideoElement>(null);
  const isReduced = usePrefersReducedMotion();
  const [isInView, setIsInView] = useState(false);
  // Follows the events of the video, not our wish: a browser can refuse to start it.
  const [isPlaying, setIsPlaying] = useState(false);
  const [wish, setWish] = useState<'auto' | 'play' | 'pause'>('auto');

  // Switching the setting on stops everything, also what the user has started before.
  const [wasReduced, setWasReduced] = useState(isReduced);
  if (isReduced !== wasReduced) {
    setWasReduced(isReduced);
    if (isReduced && wish === 'play') setWish('auto');
  }

  useEffect(() => {
    const element = video.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries.at(-1);
        if (!entry) return;
        setIsInView(isWellInView(entry));
        if (entry.isIntersecting) return;
        // The button also starts a loop of which too little is in view.
        element.pause();
        if (isReduced) setWish((current) => (current === 'play' ? 'auto' : current));
      },
      { threshold: THRESHOLDS },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [isReduced]);

  const shouldPlay = isInView && (wish === 'play' || (wish === 'auto' && !isReduced));
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    if (shouldPlay) start(element);
    else element.pause();
  }, [shouldPlay]);

  const toggle = () => {
    const element = video.current;
    if (!element) return;
    setWish(isPlaying ? 'pause' : 'play');
    // Here and not only in the effect: some browsers start a video only while they handle a click.
    if (isPlaying) element.pause();
    else start(element);
  };

  return (
    <>
      <video
        ref={video}
        src={files.video}
        poster={files.poster}
        aria-label={label}
        muted
        loop
        playsInline
        preload="none"
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onError={(event) => {
          // A video that could not be loaded does not count as paused, but only its poster is there.
          event.currentTarget.pause();
          setIsPlaying(false);
        }}
        className={cn(
          'absolute inset-0 size-full',
          fit === 'cover' ? 'object-cover' : 'object-contain',
          className,
        )}
      />
      <Button
        type="button"
        variant="secondary"
        size="icon"
        aria-label={isPlaying ? 'Pause loop' : 'Play loop'}
        onClick={toggle}
        className="absolute bottom-2 left-2 rounded-full bg-black/60 text-white hover:bg-black/80"
      >
        {isPlaying ? <PauseIcon aria-hidden /> : <PlayIcon aria-hidden />}
      </Button>
    </>
  );
}

function start(video: HTMLVideoElement): void {
  // After an error the browser does not try again by itself.
  if (video.error) video.load();
  // Refused, or stopped before it began: the button then offers "Play loop".
  video.play().catch(() => undefined);
}

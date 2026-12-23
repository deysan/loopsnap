'use client';

import type { Story } from '@repo/trpc/schemas';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import Image from 'next/image';
import { useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from 'react';

import { UserAvatar } from '@/components/dashboard/user-avatar';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import type { UserSummary } from '@/lib/dashboard/types';
import { cn } from '@/lib/utils';

import { useSlideshow } from './use-slideshow';

const AVATAR_SIZE = 32;
const CONTROL = 'bg-black/50 text-white hover:bg-black/70 hover:text-white dark:hover:bg-black/70';

type StoryViewerProps = {
  /** Whose stories they are. */
  author: Pick<UserSummary, 'name' | 'image'>;
  /** Oldest first, at least one. */
  stories: Story[];
  /** Name of the viewer, for example "Grace's story". */
  title: string;
  /** Name of the button that opens it. */
  openLabel: string;
  /** What the button shows. */
  children: ReactNode;
};

/** A button that opens one user's stories, and the dialog that plays them as a slideshow. */
export function StoryViewer({ author, stories, title, openLabel, children }: StoryViewerProps) {
  const slideshow = useRef<HTMLDivElement>(null);

  return (
    <Dialog>
      <DialogTrigger
        aria-label={openLabel}
        className="block cursor-pointer rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        {children}
      </DialogTrigger>
      <DialogContent
        aria-label={title}
        showCloseButton={false}
        // Not the first button: Enter would close the viewer that Enter has just opened.
        initialFocus={slideshow}
        className="h-[90dvh] grid-rows-1 bg-black p-0 text-white sm:max-w-md"
      >
        {/* Mounted at every opening, so it always starts with the first story. */}
        <Slideshow ref={slideshow} author={author} stories={stories} />
      </DialogContent>
    </Dialog>
  );
}

type SlideshowProps = Pick<StoryViewerProps, 'author' | 'stories'> & { ref: Ref<HTMLDivElement> };

function Slideshow({ ref, author, stories: latest }: SlideshowProps) {
  // A refetch while the viewer is open must not move the user to another photo.
  const [stories] = useState(latest);
  // The mouse or the fingers on the photo; lifting one of two fingers does not end the pause.
  const [pointers, setPointers] = useState<number[]>([]);
  // The last photo that has loaded or failed.
  const [settled, setSettled] = useState<{ id: string; hasFailed: boolean }>();
  const { index, progress, next, previous } = useSlideshow({
    count: stories.length,
    // The time of a story starts when its photo is there.
    isPaused: (current) => pointers.length > 0 || settled?.id !== stories[current]?.id,
  });
  const story = stories[index];
  if (!story) return null;

  function onKeyDown({ key, altKey, ctrlKey, metaKey, shiftKey }: KeyboardEvent) {
    // With a modifier the arrows belong to the browser, for example to go back a page.
    if (altKey || ctrlKey || metaKey || shiftKey) return;
    if (key === 'ArrowRight') next();
    if (key === 'ArrowLeft') previous();
  }

  return (
    <div
      ref={ref}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      // The padding is here, not on the dialog, so that a click on the edge keeps the focus inside.
      className="flex min-h-0 min-w-0 flex-col gap-3 p-3 outline-none"
    >
      <div className="flex gap-1">
        {stories.map(({ id }, position) => (
          <ProgressBar
            key={id}
            label={`Story ${position + 1} of ${stories.length}`}
            isCurrent={position === index}
            value={position === index ? progress : position < index ? 100 : 0}
          />
        ))}
      </div>

      <header className="flex items-center gap-3">
        <UserAvatar
          user={author}
          size={AVATAR_SIZE}
          eager
          className="border-2 border-white bg-white"
        />
        <span className="min-w-0 flex-1 truncate font-semibold">{author.name}</span>
        <DialogClose
          render={<Button variant="ghost" size="icon" aria-label="Close" className={CONTROL} />}
        >
          <X aria-hidden className="size-5" />
        </DialogClose>
      </header>

      <div className="relative min-h-0 flex-1">
        {/*
          The story waits while a pointer is on the photo. For a finger the browser sends
          `pointerenter` when it touches and `pointerleave` when it is lifted, so the same two
          events mean "hover" for a mouse and "hold" for a finger. Panning, selecting text and the
          long-press menu of an image would take the touch away while the finger is still down.
        */}
        <div
          data-testid="story-photo"
          onPointerEnter={({ pointerId }) => setPointers((ids) => [...ids, pointerId])}
          onPointerLeave={({ pointerId }) =>
            setPointers((ids) => ids.filter((id) => id !== pointerId))
          }
          className="absolute inset-0 touch-none select-none"
        >
          {settled?.id === story.id && settled.hasFailed ? (
            <p className="flex h-full items-center justify-center text-white/80">
              This photo could not be loaded.
            </p>
          ) : (
            <Image
              key={story.id}
              src={story.image}
              alt={`Story ${index + 1} of ${stories.length} by ${author.name}`}
              fill
              loading="eager"
              sizes="(min-width: 640px) 424px, 100vw"
              onLoad={() => setSettled({ id: story.id, hasFailed: false })}
              onError={() => setSettled({ id: story.id, hasFailed: true })}
              className="pointer-events-none object-contain"
            />
          )}
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Previous story"
          disabled={index === 0}
          // The arrow keys work only while the focus is in the viewer, and a button that is really
          // disabled would lose it.
          focusableWhenDisabled
          onClick={previous}
          className={cn(
            CONTROL,
            'absolute top-1/2 left-2 -translate-y-1/2 rounded-full active:not-aria-[haspopup]:-translate-y-1/2 data-disabled:opacity-30',
          )}
        >
          <ChevronLeft aria-hidden className="size-6" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Next story"
          onClick={next}
          className={cn(
            CONTROL,
            'absolute top-1/2 right-2 -translate-y-1/2 rounded-full active:not-aria-[haspopup]:-translate-y-1/2',
          )}
        >
          <ChevronRight aria-hidden className="size-6" />
        </Button>
      </div>
    </div>
  );
}

type ProgressBarProps = { label: string; isCurrent: boolean; value: number };

function ProgressBar({ label, isCurrent, value }: ProgressBarProps) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value)}
      className="h-1 flex-1 overflow-hidden rounded-full bg-white/30"
    >
      <div
        // Smooth between two ticks; a step by hand shows at once.
        className={cn(
          'h-full bg-white',
          isCurrent && 'transition-[width] duration-100 ease-linear',
        )}
        style={{ width: `${value}%` }}
      />
    </div>
  );
}

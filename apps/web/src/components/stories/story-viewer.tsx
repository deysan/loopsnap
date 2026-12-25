'use client';

import type { Story } from '@repo/trpc/schemas';
import { ChevronLeft, ChevronRight, Pause, Play, X } from 'lucide-react';
import Image from 'next/image';
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type Ref,
} from 'react';

import { UserAvatar } from '@/components/dashboard/user-avatar';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { UserLink } from '@/components/users/user-link';
import type { UserSummary } from '@/lib/dashboard/types';
import { cn } from '@/lib/utils';

import { useSlideshow } from './use-slideshow';

const AVATAR_SIZE = 32;
const CONTROL = 'bg-black/50 text-white hover:bg-black/70 hover:text-white dark:hover:bg-black/70';

type StoryViewerProps = {
  /** Whose stories they are. */
  author: UserSummary;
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
  const [isOpen, setIsOpen] = useState(false);
  const [openings, setOpenings] = useState(0);

  function onOpenChange(open: boolean) {
    setIsOpen(open);
    if (open) setOpenings((count) => count + 1);
  }

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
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
        {/*
          New at every opening, so it always starts with the first story. The key is for an opening
          while the dialog still fades out: its content is mounted then, and its show may be over.
        */}
        <Slideshow
          key={openings}
          ref={slideshow}
          author={author}
          stories={stories}
          onEnd={() => setIsOpen(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

type SlideshowProps = Pick<StoryViewerProps, 'author' | 'stories'> & {
  ref: Ref<HTMLDivElement>;
  /** Called when there is nothing left to show, or the user goes to the author's profile. */
  onEnd: () => void;
};

function Slideshow({ ref, author, stories: latest, onEnd }: SlideshowProps) {
  // A refetch while the viewer is open must not move the user to another photo.
  const [stories] = useState(latest);
  const { isHeld, onPointerDown } = useHold();
  // By the button, for those who cannot hold the photo (WCAG 2.2.2). Lasts until "Play".
  const [isPaused, setIsPaused] = useState(false);
  // The last photo that has loaded or failed.
  const [settled, setSettled] = useState<{ id: string; hasFailed: boolean }>();
  const { index, progress, next, previous } = useSlideshow({
    count: stories.length,
    // The time of a story starts when its photo is there.
    isPaused: (current) => isPaused || isHeld || settled?.id !== stories[current]?.id,
    onEnd,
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
        <div className="min-w-0 flex-1">
          <UserLink
            user={author}
            onNavigate={onEnd}
            className="flex w-fit max-w-full items-center gap-3 font-semibold"
          >
            <UserAvatar
              user={author}
              size={AVATAR_SIZE}
              eager
              className="border-2 border-white bg-white"
            />
            <span className="min-w-0 truncate">{author.name}</span>
          </UserLink>
        </div>
        <Button
          variant="ghost"
          size="icon"
          // The name is the state, so there is no `aria-pressed` on top.
          aria-label={isPaused ? 'Play' : 'Pause'}
          onClick={() => setIsPaused(!isPaused)}
          className={CONTROL}
        >
          {isPaused ? (
            <Play aria-hidden className="size-5" />
          ) : (
            <Pause aria-hidden className="size-5" />
          )}
        </Button>
        <DialogClose
          render={<Button variant="ghost" size="icon" aria-label="Close" className={CONTROL} />}
        >
          <X aria-hidden className="size-5" />
        </DialogClose>
      </header>

      <div className="relative min-h-0 flex-1">
        {/*
          The story waits while the photo is held. Panning, selecting text and the long-press menu
          of an image would take the touch away while the finger is still down.
        */}
        <div
          data-testid="story-photo"
          onPointerDown={onPointerDown}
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

/** Whether an element is held with the primary mouse button, a pen or at least one finger. */
function useHold() {
  // Lifting one of two fingers does not end the hold.
  const [pointers, setPointers] = useState<number[]>([]);
  const isHeld = pointers.length > 0;

  // On the window, because the pointer may be anywhere when it is released.
  useEffect(() => {
    if (!isHeld) return;
    const release = ({ pointerId }: globalThis.PointerEvent) =>
      setPointers((ids) => ids.filter((id) => id !== pointerId));
    // Capturing, so that nothing on the page can stop the event before it gets here.
    window.addEventListener('pointerup', release, true);
    window.addEventListener('pointercancel', release, true);
    return () => {
      window.removeEventListener('pointerup', release, true);
      window.removeEventListener('pointercancel', release, true);
    };
  }, [isHeld]);

  function onPointerDown({ pointerId, button, ctrlKey }: PointerEvent) {
    // Other buttons, and Ctrl with a click on a Mac, open menus, which can swallow the release.
    if (button !== 0 || ctrlKey) return;
    setPointers((ids) => [...ids.filter((id) => id !== pointerId), pointerId]);
  }

  return { isHeld, onPointerDown };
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

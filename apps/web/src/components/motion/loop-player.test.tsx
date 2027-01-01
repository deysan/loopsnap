import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { makeFiles } from '@/test/loops';
import { fakeVideos, setReducedMotion } from '@/test/media';
import { scrollTo, WINDOW_HEIGHT } from '@/test/scroll';

import { LoopPlayer } from './loop-player';

let videos: ReturnType<typeof fakeVideos>;

beforeEach(() => {
  videos = fakeVideos();
});

afterEach(() => {
  vi.restoreAllMocks();
});

const files = makeFiles('waves');

function renderPlayer(label = 'Waves') {
  render(<LoopPlayer files={files} label={label} fit="cover" />);
  return screen.getByLabelText<HTMLVideoElement>(label);
}

const pauseButton = () => screen.queryByRole('button', { name: 'Pause loop' });
const playButton = () => screen.queryByRole('button', { name: 'Play loop' });

describe('LoopPlayer', () => {
  it('is a silent, repeating video with a still picture, and loads nothing before it plays', () => {
    const video = renderPlayer();

    expect(video.muted).toBe(true);
    expect(video.loop).toBe(true);
    expect(video).toHaveAttribute('playsinline');
    expect(video).toHaveAttribute('preload', 'none');
    expect(video).toHaveAttribute('poster', files.poster);
    expect(video).not.toHaveAttribute('autoplay');
    expect(video).not.toHaveAttribute('controls');
    expect(playButton()).toBeInTheDocument();
  });

  it('plays only while at least half of it is in view', () => {
    const video = renderPlayer();
    expect(video.paused).toBe(true);

    scrollTo(video, 0.4);
    expect(video.paused).toBe(true);
    scrollTo(video, 0.5);
    expect(video.paused).toBe(false);
    expect(pauseButton()).toBeInTheDocument();
    scrollTo(video, 0.1);
    expect(video.paused).toBe(true);
    scrollTo(video, 1);
    expect(video.paused).toBe(false);
  });

  it('plays when it fills half of the window, however high it is', () => {
    const video = renderPlayer();
    const height = 2.5 * WINDOW_HEIGHT;

    scrollTo(video, 0.15, height);
    expect(video.paused).toBe(true);
    scrollTo(video, 0.2, height);
    expect(video.paused).toBe(false);
    scrollTo(video, 0.4, height); // all that fits
    expect(video.paused).toBe(false);
    scrollTo(video, 0.15, height);
    expect(video.paused).toBe(true);
  });

  it('stays paused after the user paused it, also after scrolling', async () => {
    const user = userEvent.setup();
    const video = renderPlayer();
    scrollTo(video, 1);

    await user.click(screen.getByRole('button', { name: 'Pause loop' }));
    expect(video.paused).toBe(true);
    expect(playButton()).toHaveFocus();
    scrollTo(video, 0);
    scrollTo(video, 1);
    expect(video.paused).toBe(true);

    await user.keyboard('{Enter}');
    expect(video.paused).toBe(false);
    expect(pauseButton()).toHaveFocus();
  });

  it('stops a loop that was started while less than half of it was in view', async () => {
    const video = renderPlayer();
    scrollTo(video, 0.4);

    await userEvent.click(screen.getByRole('button', { name: 'Play loop' }));
    expect(video.paused).toBe(false);
    scrollTo(video, 0);
    expect(video.paused).toBe(true);
  });

  it('offers "Play loop" when the browser refuses to start it', async () => {
    videos.state.refuse = true;
    const video = renderPlayer();
    scrollTo(video, 1);
    expect(videos.play).toHaveBeenCalled();
    expect(playButton()).toBeInTheDocument();

    videos.state.refuse = false;
    await userEvent.click(screen.getByRole('button', { name: 'Play loop' }));
    expect(pauseButton()).toBeInTheDocument();
  });

  it('stands still with reduced motion until the user asks, and again after it left the view', async () => {
    setReducedMotion(true);
    const video = renderPlayer();
    scrollTo(video, 1);
    expect(video.paused).toBe(true);

    await userEvent.click(screen.getByRole('button', { name: 'Play loop' }));
    expect(video.paused).toBe(false);
    scrollTo(video, 0);
    scrollTo(video, 1);
    expect(video.paused).toBe(true);
  });

  it('stops when reduced motion is switched on, also what the user started', async () => {
    const video = renderPlayer();
    scrollTo(video, 1);
    await userEvent.click(screen.getByRole('button', { name: 'Pause loop' }));
    await userEvent.click(screen.getByRole('button', { name: 'Play loop' }));

    setReducedMotion(true);
    expect(video.paused).toBe(true);
    expect(playButton()).toBeInTheDocument();
    setReducedMotion(false);
    expect(video.paused).toBe(false);
  });

  it('keeps the picture when the video cannot be loaded, and loads it again on request', async () => {
    const video = renderPlayer();
    scrollTo(video, 1);
    // jsdom has no `error` on a video.
    Object.defineProperty(video, 'error', { value: {} });
    fireEvent.error(video);
    expect(playButton()).toBeInTheDocument();
    expect(video).toHaveAttribute('poster', files.poster);

    await userEvent.click(screen.getByRole('button', { name: 'Play loop' }));
    expect(videos.load).toHaveBeenCalledTimes(1);
    expect(pauseButton()).toBeInTheDocument();
  });

  it('does not change another player', async () => {
    const first = renderPlayer('First');
    const second = renderPlayer('Second');
    scrollTo(first, 1);
    scrollTo(second, 1);

    act(() => screen.getAllByRole('button', { name: 'Pause loop' })[0]?.click());
    await vi.waitFor(() => expect(first.paused).toBe(true));
    expect(second.paused).toBe(false);
  });
});

import type { StoryGroup } from '@repo/trpc/schemas';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { StoriesBar } from '@/components/dashboard/stories-bar';
import { TrpcProvider } from '@/components/trpc/trpc-provider';
import { makeStory, makeStoryGroup } from '@/test/stories';
import { addressOf, trpcData } from '@/test/trpc';

import { StoryViewer } from './story-viewer';
import { SLIDE_MS, TICK_MS } from './use-slideshow';

const ada = {
  id: 'u1',
  email: 'ada@example.com',
  name: 'Ada Lovelace',
  image: '/api/uploads/ada-new.webp',
};
const own = makeStoryGroup(ada.name, { userId: ada.id, avatar: '/api/uploads/ada-old.webp' });
const grace = makeStoryGroup('Grace Hopper', {
  avatar: '/api/uploads/grace.webp',
  stories: [makeStory(), makeStory(), makeStory()],
});
const leo = makeStoryGroup('Leo Novak');

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  // Only the slideshow's own timer; everything else runs as usual.
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

async function renderRow(groups: StoryGroup[]) {
  fetchMock.mockImplementation((input) =>
    Promise.resolve(addressOf(input).includes('/api/me') ? Response.json(ada) : trpcData(groups)),
  );
  render(<StoriesBar user={ada} />, { wrapper: TrpcProvider });
  await vi.waitFor(() => expect(screen.queryByRole('status')).toBeNull());
  return userEvent.setup();
}

const openButton = (name: string) => screen.getByRole('button', { name });
const photo = () => screen.getByRole('img', { name: /^Story \d of \d by / });
/** The part of the viewer that pauses the slideshow while it is held. */
const photoArea = () => screen.getByTestId('story-photo');
const addressOfImage = (image: HTMLElement) => decodeURIComponent(image.getAttribute('src') ?? '');
/** jsdom loads no pictures, so the tests say when one is there. */
const loadPhoto = async () => {
  fireEvent.load(photo());
  // `next/image` waits for the picture to be decoded.
  await act(() => Promise.resolve());
};
/** Lets time go by one tick at a time, so that React renders in between, as in a browser. */
const pass = (ms: number) => {
  for (let passed = 0; passed < ms; passed += TICK_MS) {
    act(() => {
      vi.advanceTimersByTime(TICK_MS);
    });
  }
};
const bars = () =>
  screen.getAllByRole('progressbar').map((bar) => Number(bar.getAttribute('aria-valuenow')));

/** Opens Grace's three stories with the keyboard, so that no pointer is on the photo. */
async function openGrace() {
  const user = await renderRow([grace]);
  openButton("View Grace Hopper's story").focus();
  await user.keyboard('{Enter}');
  const viewer = await screen.findByRole('dialog', { name: "Grace Hopper's story" });
  // The dialog takes the focus a moment after it opens; keys pressed earlier do not reach it.
  await vi.waitFor(() => expect(viewer).toContainElement(document.activeElement as HTMLElement));
  return { user };
}

/** The viewer is gone, and the focus is back on the entry that opened it. */
async function expectClosed() {
  await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await vi.waitFor(() => expect(openButton("View Grace Hopper's story")).toHaveFocus());
}

const expectStory = (position: number) =>
  expect(addressOfImage(photo())).toContain(grace.stories[position]?.image);

describe('StoryViewer', () => {
  it('opens the stories of the user whose picture was clicked', async () => {
    const user = await renderRow([leo, own, grace]);
    await user.click(openButton("View Grace Hopper's story"));

    const viewer = await screen.findByRole('dialog', { name: "Grace Hopper's story" });
    expect(within(viewer).getByText('Grace Hopper')).toBeVisible();
    expect(within(viewer).getByRole('link', { name: 'Grace Hopper' })).toHaveAttribute(
      'href',
      `/users/${encodeURIComponent(grace.userId)}`,
    );
    const picture = within(viewer).getByRole('img', { name: "Grace Hopper's profile picture" });
    expect(addressOfImage(picture)).toContain('grace.webp');
    expectStory(0);
    expect(bars()).toHaveLength(3);
  });

  it('opens "Your story" with the current profile picture, not the one in the list', async () => {
    const user = await renderRow([leo, own]);
    await user.click(openButton('View your story'));

    const viewer = await screen.findByRole('dialog', { name: 'Your story' });
    expect(within(viewer).getByText(ada.name)).toBeVisible();
    const picture = within(viewer).getByRole('img', { name: "Ada Lovelace's profile picture" });
    expect(addressOfImage(picture)).toContain('ada-new.webp');
    expect(addressOfImage(photo())).toContain(own.stories[0]?.image);
  });

  it('has nothing to open for a user without stories', async () => {
    await renderRow([leo]);
    expect(screen.queryByRole('button', { name: 'View your story' })).toBeNull();
    expect(openButton('Add to your story')).toBeEnabled();
  });

  it('plays the stories one after another, then closes', async () => {
    await openGrace();
    await loadPhoto();
    pass(SLIDE_MS / 2);
    expect(bars()).toEqual([50, 0, 0]);
    pass(SLIDE_MS / 2);
    expectStory(1);
    expect(bars()).toEqual([100, 0, 0]);
    await loadPhoto();
    pass(SLIDE_MS);
    expectStory(2);
    await loadPhoto();
    pass(SLIDE_MS);
    await expectClosed();
  });

  it('closes with "Next" on the last story, and starts with the first one again', async () => {
    const { user } = await openGrace();
    const next = openButton('Next story');
    await user.click(next);
    await user.click(next);
    expectStory(2);
    await user.click(next);
    await expectClosed();

    await user.keyboard('{Enter}');
    await screen.findByRole('dialog');
    expectStory(0);
    await loadPhoto();
    pass(SLIDE_MS);
    expectStory(1);
  });

  it('starts again when it is opened while it still fades out', async () => {
    const { user } = await openGrace();
    // jsdom has no animations. With one that never finishes, the closing dialog stays mounted.
    const fade = { finished: new Promise(() => {}), pending: false, playState: 'running' };
    Object.defineProperty(Element.prototype, 'getAnimations', {
      configurable: true,
      value: () => [fade],
    });
    try {
      await user.keyboard('{ArrowRight}{ArrowRight}{ArrowRight}');
      const entry = screen.getByLabelText("View Grace Hopper's story");
      await vi.waitFor(() => expect(entry).toHaveAttribute('aria-expanded', 'false'));
      expectStory(2);

      fireEvent.click(entry);
      await vi.waitFor(() => expect(entry).toHaveAttribute('aria-expanded', 'true'));
      expectStory(0);
      await loadPhoto();
      pass(SLIDE_MS);
      expectStory(1);
    } finally {
      Reflect.deleteProperty(Element.prototype, 'getAnimations');
    }
  });

  it('moves with the buttons, and keeps the focus when "Previous" ends', async () => {
    const { user } = await openGrace();
    const previous = openButton('Previous story');
    expect(previous).toHaveAttribute('aria-disabled', 'true');

    await user.click(openButton('Next story'));
    expectStory(1);
    expect(bars()).toEqual([100, 0, 0]);
    await user.click(previous);
    expectStory(0);
    expect(bars()).toEqual([0, 0, 0]);
    // A button with `disabled` would lose the focus in a browser, and the arrow keys with it.
    expect(previous).not.toHaveAttribute('disabled');
    expect(previous).toHaveAttribute('aria-disabled', 'true');
  });

  it('moves with the arrow keys, but leaves the shortcuts of the browser alone', async () => {
    const { user } = await openGrace();
    await user.keyboard('{ArrowRight}{ArrowLeft}');
    expectStory(0);
    await user.keyboard('{Alt>}{ArrowRight}{/Alt}');
    expectStory(0);
    await user.keyboard('{ArrowRight}{ArrowRight}');
    expectStory(2);
    await user.keyboard('{ArrowRight}');
    await expectClosed();
  });

  it('starts with the first story at every opening, and gives the focus back', async () => {
    const { user } = await openGrace();
    await user.keyboard('{ArrowRight}');
    expectStory(1);
    await user.keyboard('{Escape}');
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const entry = openButton("View Grace Hopper's story");
    await vi.waitFor(() => expect(entry).toHaveFocus());

    await user.keyboard('{Enter}');
    await screen.findByRole('dialog');
    expectStory(0);
  });

  it('waits after "Pause" until "Play", with the keyboard, and keeps the focus on the button', async () => {
    const { user } = await openGrace();
    await loadPhoto();
    pass(2_000);
    const button = openButton('Pause');
    button.focus();
    await user.keyboard('{Enter}');

    expect(button).toHaveAccessibleName('Play');
    pass(SLIDE_MS * 2);
    expectStory(0);
    expect(bars()).toEqual([40, 0, 0]);

    await user.keyboard(' ');
    expect(button).toHaveAccessibleName('Pause');
    expect(button).toHaveFocus();
    pass(3_000);
    expectStory(1);
  });

  it('stays paused on the next story, and after the photo was held', async () => {
    const { user } = await openGrace();
    await user.click(openButton('Pause'));
    await user.click(openButton('Next story'));
    await loadPhoto();
    await user.pointer([{ keys: '[MouseLeft>]', target: photoArea() }, { keys: '[/MouseLeft]' }]);
    pass(SLIDE_MS * 2);

    expectStory(1);
    expect(bars()).toEqual([100, 0, 0]);
    expect(openButton('Play')).toBeInTheDocument();
  });

  it('waits while a finger is held on the photo, and goes on when it is lifted', async () => {
    const { user } = await openGrace();
    await loadPhoto();
    pass(2_000);

    await user.pointer({ keys: '[TouchA>]', target: photoArea() });
    pass(SLIDE_MS * 2);
    expectStory(0);
    expect(bars()).toEqual([40, 0, 0]);

    await user.pointer({ keys: '[/TouchA]', target: photoArea() });
    pass(2_000);
    expectStory(0);
    expect(bars()).toEqual([80, 0, 0]);
    pass(1_000);
    expectStory(1);
  });

  it('waits until the last of two fingers is lifted', async () => {
    await openGrace();
    await loadPhoto();
    // Not with `user.pointer`: it sends no `pointerup` for the first finger, but browsers do.
    fireEvent.pointerDown(photoArea(), { pointerId: 2, button: 0 });
    fireEvent.pointerDown(photoArea(), { pointerId: 3, button: 0 });
    fireEvent.pointerUp(photoArea(), { pointerId: 2, button: 0 });
    pass(SLIDE_MS * 2);
    expect(bars()).toEqual([0, 0, 0]);
    fireEvent.pointerUp(photoArea(), { pointerId: 3, button: 0 });
    pass(SLIDE_MS);
    expectStory(1);
  });

  it("closes when the user goes to the author's profile", async () => {
    const { user } = await openGrace();
    await user.click(screen.getByRole('link', { name: 'Grace Hopper' }));

    await expectClosed();
  });

  it('keeps the stories it was opened with when the list changes', async () => {
    const viewer = (stories: StoryGroup['stories']) => (
      <StoryViewer
        author={{ id: grace.userId, name: grace.username, image: null }}
        stories={stories}
        title="Grace's story"
        openLabel="Open"
      >
        Grace
      </StoryViewer>
    );
    const user = userEvent.setup();
    const { rerender } = render(viewer(grace.stories));
    await user.click(openButton('Open'));
    await screen.findByRole('dialog');
    // The first story has expired.
    rerender(viewer(grace.stories.slice(1)));
    expectStory(0);
    expect(bars()).toHaveLength(3);
  });

  it('goes on while the mouse only rests on the photo', async () => {
    const { user } = await openGrace();
    await loadPhoto();
    await user.hover(photoArea());
    pass(SLIDE_MS);
    expectStory(1);
  });

  it('waits while the primary button is held, wherever it is released', async () => {
    const { user } = await openGrace();
    await loadPhoto();
    pass(2_000);
    await user.pointer([{ keys: '[MouseLeft>]', target: photoArea() }, { target: document.body }]);
    pass(SLIDE_MS * 2);
    expect(bars()).toEqual([40, 0, 0]);

    await user.pointer({ keys: '[/MouseLeft]', target: document.body });
    pass(3_000);
    expectStory(1);
  });

  it.each(['MouseRight', 'MouseMiddle'])('does not wait for the button %s', async (button) => {
    const { user } = await openGrace();
    await loadPhoto();
    await user.pointer({ keys: `[${button}>]`, target: photoArea() });
    pass(SLIDE_MS);
    expectStory(1);
  });

  it('does not wait for Ctrl with a click, which opens a menu on a Mac', async () => {
    await openGrace();
    await loadPhoto();
    fireEvent.pointerDown(photoArea(), { pointerId: 1, button: 0, ctrlKey: true });
    pass(SLIDE_MS);
    expectStory(1);
  });

  it('goes on when the browser takes the touch away', async () => {
    await openGrace();
    await loadPhoto();
    fireEvent.pointerDown(photoArea(), { pointerId: 7, button: 0 });
    pass(SLIDE_MS);
    expect(bars()).toEqual([0, 0, 0]);
    fireEvent.pointerCancel(photoArea(), { pointerId: 7 });
    pass(SLIDE_MS);
    expectStory(1);
  });

  it('starts the time of a story when its photo has loaded', async () => {
    await openGrace();
    pass(SLIDE_MS * 2);
    expect(bars()).toEqual([0, 0, 0]);
    await loadPhoto();
    pass(SLIDE_MS);
    expectStory(1);
    pass(SLIDE_MS * 2);
    expect(bars()).toEqual([100, 0, 0]);
  });

  it('says that a photo could not be loaded, and goes on', async () => {
    await openGrace();
    fireEvent.error(photo());
    expect(screen.getByText('This photo could not be loaded.')).toBeVisible();
    pass(SLIDE_MS);
    expectStory(1);
    expect(screen.queryByText('This photo could not be loaded.')).toBeNull();
  });
});

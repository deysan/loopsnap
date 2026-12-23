import type { StoryGroup } from '@repo/trpc/schemas';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ADD_STORY_FAILED_MESSAGE } from '@/components/stories/add-story';
import { TrpcProvider } from '@/components/trpc/trpc-provider';
import { OFFLINE_MESSAGE, SESSION_ENDED_MESSAGE } from '@/lib/api-messages';
import { PHOTO_TOO_LARGE_MESSAGE, PHOTO_TYPE_MESSAGE } from '@/lib/photo/schemas';
import { router } from '@/test/router';
import { makeStory, makeStoryGroup } from '@/test/stories';
import { addressOf, callsTo, trpcData, trpcError } from '@/test/trpc';

import { StoriesBar } from './stories-bar';

const KEY = '0193b6a0-7c1e-4000-8000-1a2b3c4d5e6f.webp';
const ada = {
  id: 'u1',
  email: 'ada@example.com',
  name: 'Ada Lovelace',
  image: '/api/uploads/ada.webp',
};
const maya = makeStoryGroup('Maya Chen', { avatar: '/api/uploads/maya.webp' });
const leo = makeStoryGroup('Leo Novak');
const created = makeStory();

const fetchMock = vi.fn<typeof fetch>();

/** A small backend: the list, the upload and `stories.create`, each replaceable per test. */
type Backend = Record<'list' | 'upload' | 'create', () => Promise<Response>>;

function backend(overrides: Partial<Backend> = {}): void {
  const answers: Backend = {
    list: () => Promise.resolve(trpcData([maya, leo])),
    upload: () =>
      Promise.resolve(Response.json({ key: KEY, url: `/api/uploads/${KEY}` }, { status: 201 })),
    create: () => Promise.resolve(trpcData(created)),
    ...overrides,
  };
  fetchMock.mockImplementation((input) => {
    const url = addressOf(input);
    if (url.includes('/api/upload/image')) return answers.upload();
    if (url.includes('stories.create')) return answers.create();
    if (url.includes('stories.getStories')) return answers.list();
    // The user in the browser's cache, read again on mount.
    if (url.includes('/api/me')) return Promise.resolve(Response.json(ada));
    throw new Error(`Unexpected request: ${url}`);
  });
}

/** Answers with each list in turn; after the last one the request stays open. */
function lists(...answers: StoryGroup[][]): Backend['list'] {
  let calls = 0;
  return () => {
    const groups = answers[calls];
    calls += 1;
    return groups ? Promise.resolve(trpcData(groups)) : new Promise(() => {});
  };
}

const refusal = (status: number, message = 'server text') =>
  Promise.resolve(Response.json({ message }, { status }));
const offline = () => Promise.reject(new TypeError('Failed to fetch'));

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  // jsdom has no object URLs.
  vi.stubGlobal(
    'URL',
    Object.assign(URL, { createObjectURL: () => 'blob:test/photo', revokeObjectURL: vi.fn() }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

const renderBar = (user: Parameters<typeof StoriesBar>[0]['user'] = ada) =>
  render(<StoriesBar user={user} />, { wrapper: TrpcProvider });

const entries = () =>
  within(screen.getByRole('list', { name: 'Stories', hidden: true })).getAllByRole('listitem', {
    hidden: true,
  });
const names = () => entries().map((entry) => entry.textContent);
/** Whether "Your story" has the coloured ring. */
const ownRing = () => entries()[0]?.querySelector('[data-active]') !== null;

describe('StoriesBar', () => {
  it('starts with "Your story", then lists the others as the server sent them', async () => {
    backend();
    renderBar();
    await screen.findByText('Maya Chen');

    expect(names()).toEqual(['Your story', 'Maya Chen', 'Leo Novak']);
    const [own, first, second] = entries() as [HTMLElement, HTMLElement, HTMLElement];
    expect(within(own).getByRole('img')).toHaveAccessibleName("Ada Lovelace's profile picture");
    expect(within(own).getByRole('button', { name: 'Add to your story' })).toBeEnabled();
    const picture = within(first).getByRole('img', { name: "Maya Chen's profile picture" });
    expect(decodeURIComponent(picture.getAttribute('src') ?? '')).toContain('maya.webp');
    expect(within(first).getByText('Maya Chen')).toHaveAttribute('title', 'Maya Chen');
    expect(within(second).getByRole('img').getAttribute('src')).toContain('default.svg');
  });

  it('shows the user\'s own stories under "Your story" only', async () => {
    const own = makeStoryGroup(ada.name, { userId: ada.id });
    backend({ list: lists([maya, own, leo]) });
    renderBar();
    await screen.findByText('Maya Chen');

    expect(names()).toEqual(['Your story', 'Maya Chen', 'Leo Novak']);
    expect(ownRing()).toBe(true);
  });

  it('has only "Your story", without the ring, when nobody has stories', async () => {
    backend({ list: lists([]) });
    renderBar();
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());

    expect(names()).toEqual(['Your story']);
    expect(ownRing()).toBe(false);
  });

  it('can be focused, so the row scrolls from the keyboard', () => {
    backend();
    renderBar();
    expect(screen.getByRole('list', { name: 'Stories' })).toHaveAttribute('tabindex', '0');
  });

  it('says that it is loading, with "Your story" already there', () => {
    backend({ list: lists() });
    renderBar();

    expect(screen.getByRole('status')).toHaveTextContent('Loading stories…');
    // The placeholders are not announced.
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Add to your story' })).toBeEnabled();
  });

  it('says that the stories could not be loaded, and loads them on "Try again"', async () => {
    backend({ list: () => Promise.resolve(trpcError(400, 'BAD_REQUEST')) });
    const user = userEvent.setup();
    renderBar();

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the stories.');
    expect(names()).toEqual(['Your story']);

    backend();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Maya Chen')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('list', { name: 'Stories' })).toHaveFocus();
  });

  it('goes to the sign-in page when the session has ended, without an error', async () => {
    backend({ list: () => Promise.resolve(trpcError(401, 'UNAUTHORIZED')) });
    renderBar();

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login'));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

const png = (size = 10) => new File([new Uint8Array(size)], 'photo.png', { type: 'image/png' });

async function openDialog() {
  const user = userEvent.setup({ applyAccept: false });
  renderBar();
  await screen.findByText('Maya Chen');
  await user.click(screen.getByRole('button', { name: 'Add to your story' }));
  const dialog = await screen.findByRole('dialog', { name: 'Add to your story' });
  const pick = (file: File) => user.upload(within(dialog).getByLabelText('Photo file'), file);
  return { user, dialog, pick };
}

const shareButton = (dialog: HTMLElement) =>
  within(dialog).getByRole('button', { name: 'Share to story' });
const dialogClosed = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

describe('Adding a story', () => {
  it.each(['Remove photo', 'Back'])('shows a preview that "%s" takes away', async (name) => {
    backend();
    const { user, dialog, pick } = await openDialog();
    expect(shareButton(dialog)).toBeDisabled();
    expect(within(dialog).queryByRole('button', { name: 'Back' })).toBeNull();

    await pick(png());
    expect(within(dialog).getByRole('img')).toHaveAttribute('src', 'blob:test/photo');
    expect(within(dialog).queryByRole('button', { name: 'Select from computer' })).toBeNull();
    expect(shareButton(dialog)).toBeEnabled();

    await user.click(within(dialog).getByRole('button', { name }));
    expect(within(dialog).getByRole('button', { name: 'Select from computer' })).toBeVisible();
    expect(shareButton(dialog)).toBeDisabled();
  });

  it('forgets the chosen photo when it is closed', async () => {
    backend();
    const { user, pick } = await openDialog();
    await pick(png());
    await user.keyboard('{Escape}');
    await dialogClosed();

    await user.click(screen.getByRole('button', { name: 'Add to your story' }));
    const reopened = await screen.findByRole('dialog');
    expect(within(reopened).queryByRole('button', { name: 'Remove photo' })).toBeNull();
    expect(shareButton(reopened)).toBeDisabled();
    expect(callsTo(fetchMock, '/api/upload/image')).toHaveLength(0);
  });

  it.each([
    ['a text file', new File(['x'], 'notes.txt', { type: 'text/plain' }), PHOTO_TYPE_MESSAGE],
    ['a photo over 5 MB', png(5 * 1024 * 1024 + 1), PHOTO_TOO_LARGE_MESSAGE],
  ])('refuses %s, and a good photo clears the message', async (_name, file, message) => {
    backend();
    const { dialog, pick } = await openDialog();

    await pick(file);
    expect(within(dialog).getByRole('alert')).toHaveTextContent(message);
    expect(shareButton(dialog)).toBeDisabled();

    await pick(png());
    expect(within(dialog).queryByRole('alert')).toBeNull();
  });

  it('shares once for a double click, and cannot be closed meanwhile', async () => {
    let finishUpload: () => void = () => {};
    backend({
      upload: () =>
        new Promise((resolve) => {
          finishUpload = () => resolve(Response.json({ key: KEY, url: '/x' }, { status: 201 }));
        }),
    });
    const { user, dialog, pick } = await openDialog();
    await pick(png());
    await user.dblClick(shareButton(dialog));

    expect(within(dialog).getByRole('button', { name: 'Sharing…' })).toBeDisabled();
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    finishUpload();

    await dialogClosed();
    expect(callsTo(fetchMock, '/api/upload/image')).toHaveLength(1);
    expect(callsTo(fetchMock, 'stories.create')).toHaveLength(1);
    const call = fetchMock.mock.calls.find(([input]) =>
      addressOf(input).includes('stories.create'),
    );
    expect(JSON.parse(call?.[1]?.body as string)).toEqual({ 0: { image: KEY } });
  });

  it('shows the first story at once, then what the server says', async () => {
    let finishRefetch: () => void = () => {};
    let calls = 0;
    backend({
      list: () => {
        calls += 1;
        if (calls === 1) return Promise.resolve(trpcData([maya, leo]));
        return new Promise((resolve) => {
          const own = makeStoryGroup(ada.name, { userId: ada.id, stories: [created] });
          finishRefetch = () => resolve(trpcData([own, leo]));
        });
      },
    });
    const { user, dialog, pick } = await openDialog();
    expect(ownRing()).toBe(false);
    await pick(png());
    await user.click(shareButton(dialog));

    await dialogClosed();
    expect(ownRing()).toBe(true);
    expect(names()).toEqual(['Your story', 'Maya Chen', 'Leo Novak']);

    await waitFor(() => expect(calls).toBe(2));
    finishRefetch();
    await waitFor(() => expect(names()).toEqual(['Your story', 'Leo Novak']));
    expect(ownRing()).toBe(true);
  });

  it('is not undone by a list that was read before the story was stored', async () => {
    let finishFirst: () => void = () => {};
    let calls = 0;
    backend({
      list: () => {
        calls += 1;
        const own = makeStoryGroup(ada.name, { userId: ada.id, stories: [created] });
        if (calls > 1) return Promise.resolve(trpcData([own, maya]));
        return new Promise((resolve) => {
          finishFirst = () => resolve(trpcData([maya]));
        });
      },
    });
    const user = userEvent.setup();
    renderBar();
    await user.click(screen.getByRole('button', { name: 'Add to your story' }));
    const dialog = await screen.findByRole('dialog');
    await user.upload(within(dialog).getByLabelText('Photo file'), png());
    await user.click(shareButton(dialog));

    await waitFor(() => expect(calls).toBe(2));
    finishFirst();
    await dialogClosed();
    await screen.findByText('Maya Chen');
    expect(ownRing()).toBe(true);
  });

  it('keeps the row as it is when only the refresh after sharing fails', async () => {
    let calls = 0;
    backend({
      list: () => {
        calls += 1;
        return Promise.resolve(calls === 1 ? trpcData([maya, leo]) : trpcError(400, 'BAD_REQUEST'));
      },
    });
    const { user, dialog, pick } = await openDialog();
    await pick(png());
    await user.click(shareButton(dialog));
    await dialogClosed();
    await waitFor(() => expect(calls).toBe(2));
    // Lets the failed answer reach the row.
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(screen.queryByRole('alert')).toBeNull();
    expect(names()).toEqual(['Your story', 'Maya Chen', 'Leo Novak']);
    expect(ownRing()).toBe(true);
  });

  it('works after the list failed to load, and brings the list back', async () => {
    let calls = 0;
    backend({
      list: () => {
        calls += 1;
        const own = makeStoryGroup(ada.name, { userId: ada.id, stories: [created] });
        return Promise.resolve(calls === 1 ? trpcError(400, 'BAD_REQUEST') : trpcData([own, maya]));
      },
    });
    const user = userEvent.setup();
    renderBar();
    await screen.findByText('Could not load the stories.');
    await user.click(screen.getByRole('button', { name: 'Add to your story' }));
    const dialog = await screen.findByRole('dialog');
    await user.upload(within(dialog).getByLabelText('Photo file'), png());
    await user.click(shareButton(dialog));

    await dialogClosed();
    await screen.findByText('Maya Chen');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(ownRing()).toBe(true);
  });

  it('gives the focus back to the button after a failure', async () => {
    let fail: () => void = () => {};
    backend({
      upload: () =>
        new Promise((resolve) => {
          fail = () => void refusal(500).then(resolve);
        }),
    });
    const { user, dialog, pick } = await openDialog();
    await pick(png());
    await user.click(shareButton(dialog));
    // A browser takes the focus from a button that becomes disabled; jsdom does not.
    (document.activeElement as HTMLElement).blur();
    fail();

    await within(dialog).findByRole('alert');
    await waitFor(() => expect(shareButton(dialog)).toHaveFocus());
  });

  it.each<[string, Partial<Backend>, string]>([
    ['a refused file', { upload: () => refusal(400, 'Not a photo') }, 'Not a photo'],
    ['a connection lost during the upload', { upload: offline }, OFFLINE_MESSAGE],
    ['a connection lost while saving', { create: offline }, OFFLINE_MESSAGE],
    [
      'a server failure',
      { create: () => Promise.resolve(trpcError(500, 'INTERNAL_SERVER_ERROR')) },
      ADD_STORY_FAILED_MESSAGE,
    ],
  ])('keeps the dialog and the photo after %s, ready to retry', async (_name, answers, message) => {
    backend(answers);
    const { user, dialog, pick } = await openDialog();
    await pick(png());
    await user.click(shareButton(dialog));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(message);
    expect(within(dialog).getByRole('button', { name: 'Remove photo' })).toBeVisible();
    expect(shareButton(dialog)).toBeEnabled();
    expect(ownRing()).toBe(false);
    // The story may have been stored although its answer was lost.
    await waitFor(() => expect(callsTo(fetchMock, 'stories.getStories')).toHaveLength(2));

    backend();
    await user.click(shareButton(dialog));
    await dialogClosed();
  });

  it.each<[string, Partial<Backend>]>([
    ['the upload', { upload: () => refusal(401) }],
    ['stories.create', { create: () => Promise.resolve(trpcError(401, 'UNAUTHORIZED')) }],
  ])('goes to the sign-in page when %s answers 401', async (_name, answers) => {
    backend(answers);
    const { user, dialog, pick } = await openDialog();
    await pick(png());
    await user.click(shareButton(dialog));

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login'));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(SESSION_ENDED_MESSAGE);
  });
});

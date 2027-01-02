import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TrpcProvider } from '@/components/trpc/trpc-provider';
import {
  failureMessage,
  LOOP_GONE,
  LOOP_MAKING,
  LOOP_READY,
  START_FAILED,
} from '@/lib/motion/messages';
import { OFFLINE_MESSAGE } from '@/lib/api-messages';
import { RIGHTS } from '@/lib/motion/messages';
import { makeLimits, makeLoop, ready } from '@/test/loops';
import { fakeVideos } from '@/test/media';
import { MotionServer } from '@/test/motion-server';
import { makePost } from '@/test/posts';
import { router } from '@/test/router';

import { CreatePost } from './create-post';
import { PostFeed } from './post-feed';

const LOOP_FAILED = failureMessage('other');

/** The text of the consent. A test can change it, as a release with other companies does. */
const consentText = vi.hoisted(() => ({
  changed: undefined as
    Record<keyof typeof import('@repo/trpc/schemas').MOTION_CONSENT, unknown> | undefined,
}));

vi.mock('@repo/trpc/schemas', async (importOriginal) => {
  const original = await importOriginal<typeof import('@repo/trpc/schemas')>();
  return {
    ...original,
    get MOTION_CONSENT() {
      return consentText.changed ?? original.MOTION_CONSENT;
    },
  };
});

let server: MotionServer;

beforeEach(() => {
  // The clock runs, and `poll` moves it forward.
  vi.useFakeTimers({ shouldAdvanceTime: true });
  server = new MotionServer();
  vi.stubGlobal('fetch', server.fetch);
  // jsdom has no object URLs.
  vi.stubGlobal(
    'URL',
    Object.assign(URL, { createObjectURL: () => 'blob:test/photo', revokeObjectURL: vi.fn() }),
  );
  fakeVideos();
});

afterEach(() => {
  consentText.changed = undefined;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Two seconds later the page has asked for the loop again. */
const poll = () => act(() => vi.advanceTimersByTimeAsync(2_100));

const dialog = () => screen.getByRole('dialog', { name: 'Create new post' });
const button = (name: string) => within(dialog()).getByRole('button', { name });
const queryButton = (name: string) => within(dialog()).queryByRole('button', { name });
const findButton = (name: string) => screen.findByRole('button', { name });
const caption = () => within(dialog()).getByLabelText('Caption');
const prompt = () => within(dialog()).getByRole('textbox', { name: 'Prompt' });
const style = (name: string) =>
  within(dialog()).getByRole('radio', { name: new RegExp(`^${name}`) });
const status = () => within(dialog()).getByRole('status');
const isClosed = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
const captions = () =>
  screen.queryAllByRole('article', { hidden: true }).map((article) => article.textContent);

function renderPage() {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  render(
    <TrpcProvider>
      <PostFeed viewerId="u1" />
      <CreatePost />
    </TrpcProvider>,
  );
  const open = async () => {
    await user.click(screen.getByRole('button', { name: 'Create post' }));
    await screen.findByRole('dialog', { name: 'Create new post' });
  };
  const close = async () => {
    await user.keyboard('{Escape}');
    await isClosed();
  };
  const fill = async (text = 'Sunset') => {
    const file = new File([new Uint8Array(10)], 'photo.png', { type: 'image/png' });
    await user.upload(within(dialog()).getByLabelText('Photo file'), file);
    if (text) await user.type(caption(), text);
  };
  /** From the closed dialog to the Motion step, with the limits read. */
  const openMotion = async (text?: string) => {
    await open();
    await fill(text);
    await user.click(button('Animate'));
    await within(dialog()).findByText(/loops left today/);
  };
  const create = async (name = 'Create loop') => {
    await waitFor(() => expect(button(name)).toBeEnabled());
    await user.click(button(name));
  };
  /** A loop with "Slow zoom" that the server is making. */
  const startLoop = async () => {
    await openMotion();
    await create();
    await waitFor(() => expect(button('Cancel')).toBeEnabled());
  };
  /** A finished loop on screen. */
  const makePreview = async () => {
    await startLoop();
    server.finish();
    await poll();
    await findButton('Discard');
  };
  const chooseCustom = async (text: string) => {
    await user.click(style('Custom prompt'));
    if (text) await user.type(prompt(), text);
  };
  return {
    ...{ user, open, close, fill, openMotion, create, startLoop, makePreview, chooseCustom },
  };
}

describe('making a loop', () => {
  it('goes from the photo to a shared loop on top of the feed', async () => {
    server.posts = [makePost({ caption: 'Older' })];
    const { user, openMotion, create, open } = renderPage();
    await openMotion('Sunset');
    expect(within(dialog()).getAllByRole('radio')).toHaveLength(5);
    expect(within(dialog()).getByText('3 of 3 loops left today')).toBeInTheDocument();
    expect(style('Slow zoom')).toBeChecked();

    await create();
    expect(status()).toHaveTextContent(LOOP_MAKING);
    expect(within(dialog()).getByText(/about a minute/)).toBeInTheDocument();
    expect(queryButton('Share')).toBeNull();
    await waitFor(() => expect(button('Cancel')).toBeEnabled());
    expect(server.last('animations.create')).toEqual({
      preset: 'slow_zoom',
      image: 'photo-1.webp',
    });

    server.finish();
    await poll();
    expect(status()).toHaveTextContent(LOOP_READY);
    expect(within(dialog()).getByLabelText('Your loop')).toBeInTheDocument();
    expect(within(dialog()).getByText('AI-generated')).toBeInTheDocument();
    expect(within(dialog()).getByText(/Kept for 24 hours, until \w+ at/)).toBeInTheDocument();
    expect(caption()).toHaveValue('Sunset');

    await user.click(button('Share'));
    await isClosed();
    expect(server.last('posts.create')).toEqual({
      animationId: server.loops[0]?.id,
      caption: 'Sunset',
    });
    await waitFor(() => expect(captions()).toHaveLength(2));
    expect(captions()[0]).toContain('AI-generated');

    await open();
    expect(caption()).toHaveValue('');
    expect(status()).toBeEmptyDOMElement();
    expect(button('Select from computer')).toBeInTheDocument();
  });

  it('shares a loop whose caption was never written', async () => {
    server.posts = [makePost({ caption: 'Older' })];
    const { user, openMotion, create } = renderPage();
    await openMotion('');
    await create();
    await waitFor(() => expect(button('Cancel')).toBeEnabled());
    server.finish();
    await poll();
    expect(caption()).toHaveValue('');
    expect(button('Share')).toBeEnabled();

    await user.click(button('Share'));
    await isClosed();
    expect(server.last('posts.create')).toEqual({ animationId: server.loops[0]?.id, caption: '' });
    await waitFor(() => expect(captions()).toHaveLength(2));
    expect(captions()[0]).toContain('AI-generated');
    expect(captions()[1]).toContain('Older');
  });

  it('asks for nothing about loops before the dialog opens', async () => {
    renderPage();
    await waitFor(() => expect(server.count('posts.findAll')).toBe(1));
    expect(server.calls.filter(({ name }) => name.startsWith('animations'))).toEqual([]);
  });

  it('checks the prompt, and sends it only with "Custom prompt"', async () => {
    const { user, openMotion, chooseCustom, create } = renderPage();
    await openMotion();
    expect(within(dialog()).queryByRole('textbox', { name: 'Prompt' })).toBeNull();
    await chooseCustom('');
    expect(prompt()).toHaveAccessibleDescription('Up to 200 characters');
    expect(button('Create loop')).toBeDisabled();
    await user.type(prompt(), '   ');
    expect(button('Create loop')).toBeDisabled();
    await user.clear(prompt());
    await user.click(prompt());
    await user.paste('a'.repeat(200));
    await user.type(prompt(), 'b');
    expect(prompt()).toHaveValue('a'.repeat(200));
    expect(button('Create loop')).toBeEnabled();

    await user.click(style('Parallax'));
    await create();
    await waitFor(() => expect(server.count('animations.create')).toBe(1));
    expect(server.last('animations.create')).not.toHaveProperty('prompt');
  });

  it('goes back to the photo without a loop', async () => {
    const { user, openMotion } = renderPage();
    await openMotion('Sunset');
    await user.click(button('Use photo without motion'));
    expect(caption()).toHaveValue('Sunset');

    await user.click(button('Share'));
    await isClosed();
    expect(server.count('animations.create')).toBe(0);
    expect(server.posts[0]?.animation).toBeNull();
  });

  it('starts one loop for a double click, and nothing else is clicked by it', async () => {
    const release = server.hold('animations.create');
    const { user, openMotion } = renderPage();
    await openMotion();
    await user.dblClick(button('Create loop'));
    expect(button('Cancel')).toBeDisabled();
    expect(button('New photo')).toBeDisabled();
    await user.click(button('Cancel'));
    release();

    await waitFor(() => expect(button('Cancel')).toBeEnabled());
    expect(server.count('animations.create')).toBe(1);
    expect(server.count('animations.cancel')).toBe(0);
    expect(server.count('upload')).toBe(1);
  });

  it('keeps the focus in the dialog when the view changes', async () => {
    const { makePreview, user } = renderPage();
    await makePreview();
    expect(dialog()).toContainElement(document.activeElement as HTMLElement);
    await user.tab();
    expect(dialog()).toContainElement(document.activeElement as HTMLElement);
  });
});

describe('what cannot be used', () => {
  it('shows the styles that are switched off, and keeps the free ones', async () => {
    server.limits = makeLimits({ falStyles: 'switched_off' });
    const { user, openMotion } = renderPage();
    await openMotion();

    for (const name of ['Subtle motion', 'Water and sky', 'Custom prompt']) {
      expect(style(name)).toBeDisabled();
      expect(style(name)).toHaveAccessibleName(/Not available/);
    }
    expect(within(dialog()).getByText(/not available at the moment/)).toBeInTheDocument();
    await user.click(style('Slow zoom'));
    for (let presses = 0; presses < 5; presses += 1) {
      await user.keyboard('{ArrowDown}');
      expect([style('Slow zoom'), style('Parallax')]).toContain(document.activeElement);
    }
    expect(button('Create loop')).toBeEnabled();
  });

  it('explains a refusal like the notice, once, and keeps the chosen style reachable', async () => {
    const { user, openMotion, chooseCustom, create } = renderPage();
    await openMotion();
    await chooseCustom('Waves');
    server.limits = makeLimits({ falStyles: 'budget_used_up' });
    server.refuse('animations.create', 429, 'server text');
    await create();

    const alert = await within(dialog()).findByRole('alert');
    expect(alert).toHaveTextContent(/reached its limit.*not your own limit/);
    expect(within(dialog()).getAllByText(/reached its limit/)).toHaveLength(1);
    expect(style('Custom prompt')).toBeEnabled();
    expect(style('Custom prompt')).toBeChecked();
    expect(prompt()).toHaveValue('Waves');
    await waitFor(() => expect(button('Create loop')).toBeDisabled());

    await user.click(style('Parallax'));
    expect(within(dialog()).queryByRole('alert')).toBeNull();
    expect(within(dialog()).getByText(/reached its limit/)).toBeInTheDocument();
    expect(button('Create loop')).toBeEnabled();
  });

  it('shows the words of the server when the limits do not explain a refusal', async () => {
    const { openMotion, create } = renderPage();
    await openMotion();
    server.refuse('animations.create', 429, 'Please wait a minute');
    await create();
    expect(await within(dialog()).findByRole('alert')).toHaveTextContent('Please wait a minute');
  });

  it.each(['available', 'budget_used_up'] as const)(
    'shows how long to wait after too many attempts, while the fal styles are %s',
    async (falStyles) => {
      const { user, openMotion, chooseCustom, create } = renderPage();
      await openMotion('Sunset');
      await chooseCustom('Waves');
      server.limits = makeLimits({ falStyles, tryAgainAt: new Date().toISOString() });
      server.refuse('animations.create', 429, 'Please wait 7 minutes.');
      await create();

      const alert = await within(dialog()).findByRole('alert');
      expect(alert).toHaveTextContent(/^Please wait 7 minutes\.$/);
      expect(prompt()).toHaveValue('Waves');
      expect(within(dialog()).getByText('3 of 3 loops left today')).toBeInTheDocument();
      if (falStyles === 'available') expect(button('Create loop')).toBeEnabled();

      // The photo can still be shared.
      await user.click(button('Use photo without motion'));
      expect(caption()).toHaveValue('Sunset');
      await user.click(button('Share'));
      await isClosed();
      expect(server.posts).toHaveLength(1);
    },
  );

  it('tells the reason that comes before too many attempts', async () => {
    const { openMotion, create } = renderPage();
    await openMotion();
    server.limits = makeLimits({ loopsLeft: 0, tryAgainAt: new Date().toISOString() });
    server.refuse('animations.create', 429, 'server text');
    await create();
    expect(await within(dialog()).findByRole('alert')).toHaveTextContent(/all your loops of today/);
  });

  it('starts nothing without loops left', async () => {
    server.limits = makeLimits({ loopsLeft: 0 });
    const { user, open, fill } = renderPage();
    await open();
    await fill();
    await user.click(button('Animate'));
    expect(await within(dialog()).findByText('No loops left today')).toBeInTheDocument();
    expect(button('Create loop')).toBeDisabled();
  });

  it('offers another try when the limits cannot be read', async () => {
    server.refuse('animations.limits', 400);
    const { user, open, fill } = renderPage();
    await open();
    await fill();
    await user.click(button('Animate'));
    expect(await within(dialog()).findByRole('alert')).toHaveTextContent(/Could not load/);
    expect(button('Create loop')).toBeDisabled();

    await user.click(button('Try again'));
    await waitFor(() => expect(button('Create loop')).toBeEnabled());
  });
});

describe('the consent', () => {
  const question = () => screen.findByRole('dialog', { name: /other companies/ });

  beforeEach(() => {
    server.limits = makeLimits({ hasConsent: false });
  });

  it('is never asked for a free style', async () => {
    const { startLoop } = renderPage();
    await startLoop();
    expect(server.count('animations.consent')).toBe(0);
  });

  it('is asked before anything is sent, and "Not now" and Escape send nothing', async () => {
    const { user, openMotion, chooseCustom, create } = renderPage();
    await openMotion('Sunset');
    await chooseCustom('Waves');

    for (const leave of [
      async () => user.click(within(await question()).getByRole('button', { name: 'Not now' })),
      () => user.keyboard('{Escape}'),
    ]) {
      await create();
      const asked = await question();
      expect(asked).toHaveTextContent(/sent to fal, Google, and OpenAI: first OpenAI checks them/);
      expect(asked).toHaveTextContent(/do not know how long Google keeps your photo/);
      expect(within(asked).getByText(RIGHTS)).toBeInTheDocument();
      expect(within(asked).getAllByRole('checkbox')).toHaveLength(1);
      expect(within(asked).getByRole('button', { name: 'Agree' })).toHaveAccessibleDescription(
        `By choosing “Agree” you also say: ${RIGHTS}`,
      );
      expect(within(asked).getByRole('checkbox', { name: 'I am 18 or older' })).not.toBeChecked();
      expect(within(asked).getByRole('button', { name: 'Agree' })).toBeDisabled();
      await leave();
      await waitFor(() =>
        expect(screen.queryByRole('dialog', { name: /other companies/ })).toBeNull(),
      );
      expect(prompt()).toHaveValue('Waves');
      await waitFor(() => expect(button('Create loop')).toHaveFocus());
    }
    expect(server.count('upload')).toBe(0);
    expect(server.count('animations.create')).toBe(0);
    expect(server.count('animations.consent')).toBe(0);
  });

  it('goes on by itself after "Agree", also when the first answer was lost', async () => {
    const { user, openMotion, chooseCustom, create } = renderPage();
    await openMotion();
    await chooseCustom('Waves');
    await create();
    const asked = within(await question());
    await user.click(asked.getByRole('checkbox'));
    server.lose('animations.consent');
    await user.click(asked.getByRole('button', { name: 'Agree' }));
    expect(await asked.findByRole('alert')).toHaveTextContent(OFFLINE_MESSAGE);
    expect(server.count('animations.create')).toBe(0);

    await user.click(asked.getByRole('button', { name: 'Agree' }));
    await waitFor(() => expect(server.count('animations.create')).toBe(1));
    expect(server.last('animations.consent')).toEqual({ version: 2, isAdult: true });
    await waitFor(() => expect(button('Cancel')).toBeEnabled());
  });

  it('names the new companies after a change, and agrees to that version', async () => {
    // The user agreed to version 2. For the server that is no consent any more.
    consentText.changed = {
      version: 3,
      companies: ['fal', 'Example Labs', 'Example Check'],
      checkedBy: 'Example Check',
      madeBy: ['fal', 'Example Labs'],
      keepsUnknownTime: 'Example Labs',
    };
    const { user, openMotion, chooseCustom, create } = renderPage();
    await openMotion();
    await chooseCustom('Waves');
    await create();
    const dialogOfConsent = await question();
    expect(dialogOfConsent).toHaveTextContent(
      /sent to fal, Example Labs, and Example Check: first Example Check checks them, then fal and Example Labs make the loop\. We do not know how long Example Labs keeps/,
    );
    expect(dialogOfConsent).not.toHaveTextContent(/Google|OpenAI/);
    const asked = within(dialogOfConsent);
    expect(asked.getByRole('checkbox')).not.toBeChecked();
    await user.click(asked.getByRole('checkbox'));
    for (const name of ['animations.consent', 'upload', 'animations.create']) {
      expect(server.count(name)).toBe(0);
    }

    await user.click(asked.getByRole('button', { name: 'Agree' }));
    await waitFor(() => expect(server.count('animations.create')).toBe(1));
    expect(server.last('animations.consent')).toEqual({ version: 3, isAdult: true });
  });

  it('says that the text is out of date', async () => {
    const { user, openMotion, chooseCustom, create } = renderPage();
    await openMotion();
    await chooseCustom('Waves');
    await create();
    server.refuse('animations.consent', 409, 'Load the page again');
    const asked = within(await question());
    await user.click(asked.getByRole('checkbox'));
    await user.click(asked.getByRole('button', { name: 'Agree' }));
    expect(await asked.findByRole('alert')).toHaveTextContent('Load the page again');
  });

  it('is asked when only the server knows that it is missing', async () => {
    server.limits = makeLimits();
    const { openMotion, chooseCustom, create } = renderPage();
    await openMotion();
    await chooseCustom('Waves');
    server.refuse('animations.create', 428);
    await create();
    expect(await question()).toBeInTheDocument();
  });
});

describe('when it does not work', () => {
  it('keeps everything after a failure, says that it did not count, and tries again', async () => {
    const { user, openMotion, chooseCustom, create } = renderPage();
    await openMotion('Sunset');
    await chooseCustom('Waves');
    await create();
    await waitFor(() => expect(button('Cancel')).toBeEnabled());
    server.fail();
    await poll();

    expect(await within(dialog()).findByRole('alert')).toHaveTextContent(LOOP_FAILED);
    expect(await within(dialog()).findByText('3 of 3 loops left today')).toBeInTheDocument();
    expect(prompt()).toHaveValue('Waves');
    await create('Try again');
    await waitFor(() => expect(button('Cancel')).toBeEnabled());
    expect(within(dialog()).queryByRole('alert')).toBeNull();
    expect(server.count('upload')).toBe(1);

    server.fail();
    await poll();
    await findButton('Try again');
    await user.type(prompt(), '!');
    expect(button('Create loop')).toBeEnabled();
    expect(within(dialog()).queryByRole('alert')).toBeNull();

    // An ordinary post does not upload the photo again either.
    await user.click(button('Use photo without motion'));
    expect(caption()).toHaveValue('Sunset');
    await user.click(button('Share'));
    await isClosed();
    expect(server.last('posts.create')).toEqual({ image: 'photo-1.webp', caption: 'Sunset' });
    expect(server.count('upload')).toBe(1);
  });

  it.each([
    'prompt_refused',
    'photo_refused',
    'photo_and_prompt_refused',
    'refused_by_company',
  ] as const)('offers no second try of the same loop after %s, only a change', async (failure) => {
    const { user, openMotion, chooseCustom, create } = renderPage();
    await openMotion('Sunset');
    await chooseCustom('Waves');
    await create();
    await waitFor(() => expect(button('Cancel')).toBeEnabled());
    server.fail(failure);
    await poll();

    const alert = await within(dialog()).findByRole('alert');
    expect(alert).toHaveTextContent(failureMessage(failure));
    expect(await within(dialog()).findByText('3 of 3 loops left today')).toBeInTheDocument();
    expect(queryButton('Try again')).toBeNull();
    expect(button('Create loop')).toBeDisabled();
    expect(prompt()).toHaveValue('Waves');
    expect(style('Custom prompt')).toBeChecked();

    await user.type(prompt(), '!');
    expect(within(dialog()).queryByRole('alert')).toBeNull();
    await create();
    await waitFor(() => expect(button('Cancel')).toBeEnabled());
    expect(server.last('animations.create')).toMatchObject({ prompt: 'Waves!' });
    expect(server.count('upload')).toBe(1);
  });

  it('offers the same loop again when the check did not answer', async () => {
    const { openMotion, chooseCustom, create } = renderPage();
    await openMotion();
    await chooseCustom('Waves');
    await create();
    await waitFor(() => expect(button('Cancel')).toBeEnabled());
    server.fail('check_unavailable');
    await poll();

    expect(await within(dialog()).findByRole('alert')).toHaveTextContent(/try again later/);
    await create('Try again');
    await waitFor(() => expect(button('Cancel')).toBeEnabled());
    expect(server.last('animations.create')).toMatchObject({ prompt: 'Waves' });
  });

  it('says beside another photo why its loop was refused', async () => {
    const { user, startLoop, fill } = renderPage();
    await startLoop();
    await user.click(button('New photo'));
    await fill('Second');
    server.fail('photo_refused');
    await poll();
    const alert = await within(dialog()).findByRole('alert');
    expect(alert).toHaveTextContent(failureMessage('photo_refused'));
    await user.click(button('Show loop'));
    expect(button('Create loop')).toBeDisabled();
  });

  it('cancels, and shows the new number of loops at once', async () => {
    const { user, openMotion, chooseCustom, create } = renderPage();
    await openMotion('Sunset');
    await chooseCustom('Waves');
    await create();
    await waitFor(() => expect(button('Cancel')).toBeEnabled());
    const release = server.hold('animations.limits');
    await user.click(button('Cancel'));

    await findButton('Create loop');
    expect(prompt()).toHaveValue('Waves');
    // Not the number from before the loop.
    expect(within(dialog()).queryByText(/3 of 3/)).toBeNull();
    release();
    expect(await within(dialog()).findByText('2 of 3 loops left today')).toBeInTheDocument();
    server.update({ status: 'canceled' });
    await poll();
    expect(queryButton('Discard')).toBeNull();
  });

  it('shows the loop when the cancel came too late', async () => {
    const { user, startLoop } = renderPage();
    await startLoop();
    server.finish();
    await user.click(button('Cancel'));
    expect(await findButton('Discard')).toBeInTheDocument();
  });

  it('learns from the next poll about a cancel whose answer was lost', async () => {
    const { user, startLoop } = renderPage();
    await startLoop();
    server.lose('animations.cancel');
    await user.click(button('Cancel'));
    await poll();
    expect(await findButton('Create loop')).toBeInTheDocument();
  });

  it('goes on after a poll that fails, and back to the photo when the loop is gone', async () => {
    const { startLoop } = renderPage();
    await startLoop();
    server.refuse('animations.get', 500);
    await poll();
    expect(button('Cancel')).toBeEnabled();
    server.loops = [];
    await poll();
    await poll();
    expect(await findButton('Animate')).toBeInTheDocument();
    expect(caption()).toHaveValue('Sunset');
  });

  it('goes to the sign-in page when the session ends while a loop is made', async () => {
    const { startLoop } = renderPage();
    await startLoop();
    server.refuse('animations.get', 401);
    await poll();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login'));
  });

  it('asks before it discards, and then gives back what was typed', async () => {
    const { user, makePreview } = renderPage();
    await makePreview();
    const question = () => screen.findByRole('dialog', { name: 'Discard this loop?' });
    await user.click(button('Discard'));
    await user.click(within(await question()).getByRole('button', { name: 'Keep loop' }));
    await waitFor(() => expect(button('Discard')).toHaveFocus());
    expect(server.count('animations.discard')).toBe(0);

    await user.click(button('Discard'));
    // The first answer is lost: a second try does no harm.
    server.lose('animations.discard');
    const asked = within(await question());
    await user.click(asked.getByRole('button', { name: 'Discard' }));
    expect(await asked.findByRole('alert')).toHaveTextContent(OFFLINE_MESSAGE);
    await user.click(asked.getByRole('button', { name: 'Discard' }));
    expect(await findButton('Create loop')).toBeInTheDocument();
    expect(await within(dialog()).findByText('2 of 3 loops left today')).toBeInTheDocument();
    await user.click(button('Use photo without motion'));
    expect(caption()).toHaveValue('Sunset');
  });
});

describe('lost answers', () => {
  it('finds the loop that was started although the answer was lost', async () => {
    server.lose('animations.create');
    const { startLoop } = renderPage();
    await startLoop();
    expect(status()).toHaveTextContent(LOOP_MAKING);
    expect(server.loops).toHaveLength(1);
  });

  it('sends nothing again before it could read the list, and finds the loop there', async () => {
    const { openMotion, create } = renderPage();
    await openMotion();
    server.lose('animations.create');
    server.refuse('animations.list', 500);
    server.drop('animations.list');
    server.refuse('animations.list', 500);
    await create();
    await poll();
    await poll();
    expect(status()).toHaveTextContent(LOOP_MAKING);
    expect(button('Cancel')).toBeDisabled();
    await poll();
    await waitFor(() => expect(button('Cancel')).toBeEnabled());
    expect(server.count('animations.create')).toBe(1);
  });

  it('shows the failure of a loop that ended before the connection came back', async () => {
    const { openMotion, chooseCustom, create } = renderPage();
    await openMotion();
    await chooseCustom('Waves');
    server.lose('animations.create');
    server.drop('animations.list');
    await create();
    await waitFor(() => expect(server.loops).toHaveLength(1));
    server.fail('prompt_refused');
    await poll();

    const alert = await within(dialog()).findByRole('alert');
    expect(alert).toHaveTextContent(failureMessage('prompt_refused'));
    expect(button('Create loop')).toBeDisabled();
    expect(prompt()).toHaveValue('Waves');
    expect(server.count('animations.create')).toBe(1);
  });

  it('sends the request again when it never arrived', async () => {
    const { openMotion, create } = renderPage();
    await openMotion();
    server.drop('animations.create');
    await create();
    await poll();
    await waitFor(() => expect(button('Cancel')).toBeEnabled());
    expect(server.count('animations.create')).toBe(2);
    expect(server.loops).toHaveLength(1);
  });

  it.each([
    ['was read before that loop', false],
    ['was never read', true],
  ])(
    'does not take a failed loop from another tab for the new one when the list %s',
    async (_name, isNeverRead) => {
      if (isNeverRead) server.refuse('animations.list', 400);
      const { openMotion, create } = renderPage();
      await openMotion();
      // The photo is stored now, and no loop was made.
      server.refuse('animations.create', 500);
      await create();
      expect(await within(dialog()).findByText(START_FAILED)).toBeInTheDocument();
      const old = makeLoop({ imageKey: 'photo-1.webp', status: 'failed', failure: 'other' });
      server.loops = [old];

      server.drop('animations.create');
      await create();
      await poll();
      await waitFor(() => expect(button('Cancel')).toBeEnabled());
      expect(server.count('animations.create')).toBe(3);
      expect(server.loops).toHaveLength(2);
    },
  );

  it('finds on the next click the loop that an earlier click has started', async () => {
    const { openMotion, create } = renderPage();
    await openMotion();
    server.lose('animations.create');
    for (let count = 0; count < 6; count += 1) server.drop('animations.list');
    await create();
    for (let round = 0; round < 6; round += 1) await poll();
    expect(await within(dialog()).findByText(OFFLINE_MESSAGE)).toBeInTheDocument();

    await create();
    await waitFor(() => expect(button('Cancel')).toBeEnabled());
    expect(status()).toHaveTextContent(LOOP_MAKING);
    expect(server.loops).toHaveLength(1);
  });

  it('starts the loop when the connection comes back', async () => {
    const { openMotion, create } = renderPage();
    await openMotion();
    server.isOffline = true;
    await create();
    await poll();
    expect(status()).toHaveTextContent(LOOP_MAKING);
    expect(button('Cancel')).toBeDisabled();
    server.isOffline = false;
    await poll();
    await waitFor(() => expect(button('Cancel')).toBeEnabled());
    expect(server.loops).toHaveLength(1);
  });

  it('gives up after a while without a connection, and loses nothing', async () => {
    const { user, openMotion, chooseCustom, create } = renderPage();
    await openMotion('Sunset');
    await chooseCustom('Waves');
    server.isOffline = true;
    await create();
    for (let round = 0; round < 6; round += 1) await poll();
    expect(await within(dialog()).findByText(OFFLINE_MESSAGE)).toBeInTheDocument();
    expect(prompt()).toHaveValue('Waves');
    server.isOffline = false;
    await user.click(button('Use photo without motion'));
    expect(caption()).toHaveValue('Sunset');
    expect(server.loops).toEqual([]);
  });

  it('does not take an old loop from the same photo for the new one', async () => {
    const { startLoop, create } = renderPage();
    await startLoop();
    server.fail();
    await poll();
    server.refuse('animations.create', 500);
    await create('Try again');
    expect(await within(dialog()).findByText(START_FAILED)).toBeInTheDocument();
    expect(server.loops).toHaveLength(1);
  });

  it('says that another loop is open when that one is not ours, and shows it', async () => {
    const { user, openMotion, create } = renderPage();
    await openMotion();
    server.loops = [makeLoop({ preset: 'parallax' })];
    await create();
    expect(await within(dialog()).findByRole('alert')).toHaveTextContent(/one loop at a time/);
    expect(button('Create loop')).toBeDisabled();

    await user.click(button('Show loop'));
    expect(button('Cancel')).toBeEnabled();
    await user.click(button('Cancel'));
    await findButton('Create loop');
    expect(style('Parallax')).toBeChecked();

    // The user's own photo is still there.
    await user.click(button('Show other photo'));
    expect(style('Slow zoom')).toBeChecked();
    await user.click(button('Use photo without motion'));
    expect(caption()).toHaveValue('Sunset');
  });

  it('asks before a loop from another tab takes the place of a photo', async () => {
    const { user, startLoop, fill, create } = renderPage();
    await startLoop();
    await user.click(button('New photo'));
    await fill('Second');
    await user.click(button('Animate'));
    server.fail();
    await poll();
    server.loops = [makeLoop({ preset: 'parallax' }), ...server.loops];
    await create();
    // The other draft can be reached at once, and is as the user left it.
    await user.click(await findButton('Show other photo'));
    expect(button('Show loop')).toBeEnabled();
    await user.click(button('Use photo without motion'));
    expect(caption()).toHaveValue('Sunset');
    await user.click(button('Show other photo'));
    await user.click(button('Use photo without motion'));
    expect(caption()).toHaveValue('Second');
    await user.click(await findButton('Show loop'));
    const question = () => screen.findByRole('dialog', { name: 'Drop your other photo?' });
    await user.click(within(await question()).getByRole('button', { name: 'Keep photo' }));
    expect(await findButton('Show loop')).toBeInTheDocument();

    // When that loop is over, the first photo can be reached again.
    server.update({ status: 'canceled' });
    await poll();
    expect(queryButton('Show loop')).toBeNull();
    await user.click(await findButton('Show other photo'));
    expect(caption()).toHaveValue('Sunset');

    // The second one is given up.
    server.loops = [makeLoop({ preset: 'parallax' }), ...server.loops];
    await user.click(button('Animate'));
    await create();
    await user.click(await findButton('Show loop'));
    await user.click(within(await question()).getByRole('button', { name: 'Drop photo' }));
    await user.click(await findButton('Cancel'));
    await findButton('Create loop');
    expect(style('Parallax')).toBeChecked();
    await user.click(button('Show other photo'));
    await user.click(button('Use photo without motion'));
    expect(caption()).toHaveValue('Sunset');
  });

  it('closes when the post exists although the answer was lost', async () => {
    const { user, makePreview, open } = renderPage();
    await makePreview();
    server.lose('posts.create');
    await user.click(button('Share'));
    await isClosed();
    await waitFor(() => expect(captions()).toHaveLength(1));
    expect(server.posts).toHaveLength(1);
    await open();
    expect(status()).toBeEmptyDOMElement();
  });

  it('keeps the preview when nobody knows whether the post exists, and the next try ends well', async () => {
    const { user, makePreview } = renderPage();
    await makePreview();
    server.lose('posts.create');
    server.refuse('animations.get', 500);
    await user.click(button('Share'));
    expect(await within(dialog()).findByRole('alert')).toHaveTextContent(OFFLINE_MESSAGE);
    expect(caption()).toHaveValue('Sunset');
    expect(button('Discard')).toBeEnabled();

    await user.click(button('Share'));
    await isClosed();
    expect(server.posts).toHaveLength(1);
  });

  it('keeps photo and caption when the loop is no longer kept', async () => {
    const { user, makePreview, create } = renderPage();
    await makePreview();
    server.update({ closedReason: 'expired', files: null, expiresAt: null });
    await user.click(button('Share'));

    expect(await within(dialog()).findByRole('alert')).toHaveTextContent(LOOP_GONE);
    expect(caption()).toHaveValue('Sunset');
    expect(server.posts).toEqual([]);
    await user.click(button('Animate'));
    await create();
    await waitFor(() => expect(button('Cancel')).toBeEnabled());
    expect(server.count('upload')).toBe(1);
  });
});

describe('the open loop', () => {
  it('is shown after a reload, and its photo can be used for another one', async () => {
    server.loops = [makeLoop({ ...ready(), preset: 'custom_prompt', prompt: 'Waves' })];
    const { user, open } = renderPage();
    await open();
    await user.click(await findButton('Discard'));
    const question = await screen.findByRole('dialog', { name: 'Discard this loop?' });
    await user.click(within(question).getByRole('button', { name: 'Discard' }));

    await findButton('Create loop');
    expect(style('Custom prompt')).toBeChecked();
    expect(prompt()).toHaveValue('Waves');
    await user.click(button('Use photo without motion'));
    await user.type(caption(), 'Later');
    await user.click(button('Share'));
    await isClosed();
    expect(server.last('posts.create')?.image).toBe(server.loops[0]?.imageKey);
    expect(server.count('upload')).toBe(0);
  });

  it('does not take away a photo that was chosen before the answer', async () => {
    server.loops = [makeLoop()];
    const release = server.hold('animations.list');
    const { user, open, fill } = renderPage();
    await open();
    await fill('Sunset');
    release();
    expect(await findButton('Show loop')).toBeInTheDocument();
    expect(status()).toHaveTextContent(LOOP_MAKING);
    expect(caption()).toHaveValue('Sunset');

    await user.click(button('Animate'));
    expect(await within(dialog()).findByText(/one loop at a time/)).toBeInTheDocument();
    expect(button('Create loop')).toBeDisabled();
  });

  it('shows the progress in a dialog that was closed while the loop started', async () => {
    const release = server.hold('animations.create');
    const { openMotion, create, close, open } = renderPage();
    await openMotion();
    await create();
    await close();
    await open();
    expect(status()).toHaveTextContent(LOOP_MAKING);
    expect(queryButton('Create loop')).toBeNull();
    release();
    await waitFor(() => expect(button('Cancel')).toBeEnabled());
    expect(server.count('animations.create')).toBe(1);
  });

  it('stands beside an ordinary photo, which can be shared', async () => {
    const { user, startLoop, close, open, fill } = renderPage();
    await startLoop();
    await close();
    await open();
    await user.click(button('New photo'));
    expect(caption()).toHaveValue('');
    expect(status()).toHaveTextContent(LOOP_MAKING);
    await fill('Second');
    await user.click(button('Share'));
    await isClosed();
    expect(server.last('posts.create')).toEqual({ image: 'photo-2.webp', caption: 'Second' });

    server.finish();
    await open();
    expect(await findButton('Discard')).toBeInTheDocument();
    expect(caption()).toHaveValue('Sunset');
    // Again an empty form, and the loop keeps its caption.
    await user.click(button('New photo'));
    expect(caption()).toHaveValue('');
    expect(status()).toHaveTextContent(LOOP_READY);
    await user.click(button('Show loop'));
    expect(caption()).toHaveValue('Sunset');
  });

  it('that fails while the user is at another photo is announced there', async () => {
    const { user, startLoop, fill } = renderPage();
    await startLoop();
    await user.click(button('New photo'));
    await fill('Second');
    server.fail();
    await poll();
    expect(await within(dialog()).findByRole('alert')).toHaveTextContent(LOOP_FAILED);
    expect(caption()).toHaveValue('Second');

    await user.click(button('Show loop'));
    expect(await findButton('Try again')).toBeInTheDocument();
    await user.click(button('Use photo without motion'));
    expect(caption()).toHaveValue('Sunset');
  });

  it('that failed stays reachable when the style of the other photo changes', async () => {
    const { user, openMotion, chooseCustom, create, fill } = renderPage();
    await openMotion('Sunset');
    await chooseCustom('Waves');
    await create();
    await waitFor(() => expect(button('New photo')).toBeEnabled());
    await user.click(button('New photo'));
    await fill('Second');
    await user.click(button('Animate'));
    server.fail();
    await poll();
    await user.click(style('Parallax'));
    expect(within(dialog()).getByRole('alert')).toHaveTextContent(LOOP_FAILED);

    // From one Motion step to the other: the button goes away, and the focus stays in the dialog.
    await user.click(button('Show loop'));
    expect(prompt()).toHaveValue('Waves');
    expect(button('Try again')).toBeInTheDocument();
    expect(document.activeElement).not.toBe(document.body);
    expect(dialog()).toContainElement(document.activeElement as HTMLElement);
    await user.click(button('Use photo without motion'));
    expect(caption()).toHaveValue('Sunset');
  });

  it('that failed is not offered while the other photo becomes a loop', async () => {
    const { user, startLoop, fill, create } = renderPage();
    await startLoop();
    await user.click(button('New photo'));
    await fill('Second');
    await user.click(button('Animate'));
    server.fail();
    await poll();
    expect(button('Show loop')).toBeInTheDocument();

    const release = server.hold('animations.create');
    await create();
    expect(status()).toHaveTextContent(LOOP_MAKING);
    expect(within(dialog()).queryByRole('alert')).toBeNull();
    expect(queryButton('Show loop')).toBeNull();
    release();
    await waitFor(() => expect(button('Cancel')).toBeEnabled());
  });

  it('that has expired is announced also after the other photo was shared', async () => {
    const { user, makePreview, fill, open } = renderPage();
    await makePreview();
    await user.click(button('New photo'));
    await fill('Second');
    await user.click(button('Share'));
    await isClosed();
    server.update({ closedReason: 'expired', files: null, expiresAt: null });
    await open();
    expect(await within(dialog()).findByRole('alert')).toHaveTextContent(LOOP_GONE);
    expect(caption()).toHaveValue('Sunset');
    expect(button('Animate')).toBeInTheDocument();
  });

  it.each([
    ['expired', { closedReason: 'expired', files: null, expiresAt: null }],
    ['was canceled in another tab', { status: 'canceled', files: null, expiresAt: null }],
  ] as const)('that %s beside a second photo leads back to its own', async (_end, change) => {
    const { user, makePreview, startLoop, fill, close, open } = renderPage();
    await ('status' in change ? startLoop() : makePreview());
    await user.click(button('New photo'));
    await fill('Second');
    await close();
    server.update(change);
    await open();
    expect(await within(dialog()).findByRole('alert')).toHaveTextContent(LOOP_GONE);
    expect(caption()).toHaveValue('Second');
    expect(queryButton('Show loop')).toBeNull();

    await user.click(button('Show photo'));
    expect(caption()).toHaveValue('Sunset');
    expect(button('Animate')).toBeInTheDocument();
    expect(queryButton('Show photo')).toBeNull();
  });

  it.each(['cancel', 'discard', 'share', 'nothing'] as const)(
    'leads back to the second photo after "Show loop" and %s',
    async (end) => {
      const { user, startLoop, makePreview, fill, chooseCustom, open } = renderPage();
      const isReady = end === 'discard' || end === 'share';
      await (isReady ? makePreview() : startLoop());
      await user.click(button('New photo'));
      await fill('Second');
      await user.click(button('Animate'));
      await chooseCustom('Waves');
      await user.click(button('Show loop'));

      if (end === 'share') {
        await user.click(button('Share'));
        await isClosed();
        // Nothing is left of the first photo, so the dialog opens with the second one.
        await open();
        expect(queryButton('Show other photo')).toBeNull();
      } else {
        if (end === 'cancel') await user.click(button('Cancel'));
        if (end === 'discard') {
          await user.click(button('Discard'));
          const question = await screen.findByRole('dialog', { name: 'Discard this loop?' });
          await user.click(within(question).getByRole('button', { name: 'Discard' }));
        }
        if (end !== 'nothing') await findButton('Create loop');
        await user.click(await findButton('Show other photo'));
        expect(dialog()).toContainElement(document.activeElement as HTMLElement);
        // The user has ended that loop, so it is no news, and its photo is still there.
        expect(within(dialog()).queryByRole('alert')).toBeNull();
        expect(button(end === 'nothing' ? 'Show loop' : 'Show other photo')).toBeInTheDocument();
      }
      expect(style('Custom prompt')).toBeChecked();
      expect(prompt()).toHaveValue('Waves');
      await user.click(button('Use photo without motion'));
      expect(caption()).toHaveValue('Second');
      await waitFor(() => expect(button('Share')).toBeEnabled());
    },
  );

  it('from another tab does not take the place of a photo while the form is empty', async () => {
    const { user, startLoop, close, open } = renderPage();
    await startLoop();
    await user.click(button('New photo'));
    server.fail();
    await poll();
    await close();
    server.loops = [makeLoop({ preset: 'parallax' }), ...server.loops];
    await open();
    await user.click(await findButton('Cancel'));
    await findButton('Create loop');
    expect(style('Parallax')).toBeChecked();
    await user.click(button('Show other photo'));
    expect(style('Slow zoom')).toBeChecked();
    await user.click(button('Use photo without motion'));
    expect(caption()).toHaveValue('Sunset');
  });

  it('keeps the draft on screen while a photo is shared', async () => {
    const { user, startLoop, fill } = renderPage();
    await startLoop();
    await user.click(button('New photo'));
    await fill('Second');
    const release = server.hold('posts.create');
    await user.click(button('Share'));
    await waitFor(() => expect(button('Show loop')).toBeDisabled());
    release();
    await isClosed();
  });

  it('that has expired while the dialog was closed gives back its photo and caption', async () => {
    const { makePreview, close, open } = renderPage();
    await makePreview();
    await close();
    server.update({ closedReason: 'expired', files: null, expiresAt: null });
    await open();
    expect(await within(dialog()).findByRole('alert')).toHaveTextContent(LOOP_GONE);
    expect(caption()).toHaveValue('Sunset');
  });
});

describe('a loop on screen that is closed from outside', () => {
  /** The user comes back to the window, and the page asks for the loop again. */
  const focusWindow = () => {
    act(() => void window.dispatchEvent(new Event('visibilitychange')));
  };

  it.each(['expired', 'discarded'] as const)(
    'that was %s leads to its photo with a message, and to a new loop',
    async (closedReason) => {
      const { user, makePreview, create } = renderPage();
      await makePreview();
      server.update({ closedReason, files: null, expiresAt: null });
      focusWindow();

      expect(await within(dialog()).findByRole('alert')).toHaveTextContent(LOOP_GONE);
      expect(caption()).toHaveValue('Sunset');
      expect(queryButton('Discard')).toBeNull();
      await user.click(button('Animate'));
      expect(within(dialog()).queryByRole('alert')).toBeNull();
      await create();
      await waitFor(() => expect(button('Cancel')).toBeEnabled());
    },
  );

  it('that was shared leaves an empty form', async () => {
    const { makePreview } = renderPage();
    await makePreview();
    server.update({ closedReason: 'shared', expiresAt: null });
    focusWindow();

    // The form is cleared after the preview has gone, and shows that one render later.
    await waitFor(() => expect(caption()).toHaveValue(''));
    expect(queryButton('Discard')).toBeNull();
    expect(within(dialog()).queryByRole('alert')).toBeNull();
    expect(button('Select from computer')).toBeInTheDocument();
  });

  it('closes the question whether to discard it', async () => {
    const { user, makePreview } = renderPage();
    await makePreview();
    await user.click(button('Discard'));
    await screen.findByRole('dialog', { name: 'Discard this loop?' });
    server.update({ closedReason: 'expired', files: null, expiresAt: null });
    focusWindow();

    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Discard this loop?' })).toBeNull(),
    );
    expect(await within(dialog()).findByRole('alert')).toHaveTextContent(LOOP_GONE);
  });
});

describe('slow answers', () => {
  it('ignores a poll from before the cancel', async () => {
    const { user, startLoop } = renderPage();
    await startLoop();
    const release = server.hold('animations.get');
    await poll();
    await user.click(button('Cancel'));
    await findButton('Create loop');
    release();
    await poll();
    expect(status()).toBeEmptyDOMElement();
    expect(button('Create loop')).toBeEnabled();
  });

  // The poll stops when the loop is ready. But one can still be on its way when the dialog is opened
  // again and the list already says that the loop is ready.
  it.each(['discard', 'share'])('ignores a poll from before the %s', async (end) => {
    const { user, startLoop, close, open } = renderPage();
    await startLoop();
    const release = server.hold('animations.get');
    const polls = server.count('animations.get');
    await poll();
    expect(server.count('animations.get')).toBe(polls + 1);
    await close();
    server.finish();
    await open();
    await findButton('Discard');

    if (end === 'discard') {
      await user.click(button('Discard'));
      const question = await screen.findByRole('dialog', { name: 'Discard this loop?' });
      await user.click(within(question).getByRole('button', { name: 'Discard' }));
      await findButton('Create loop');
    } else {
      await user.click(button('Share'));
      await isClosed();
      await open();
    }
    release();
    await poll();
    expect(status()).toBeEmptyDOMElement();
    expect(queryButton('Cancel')).toBeNull();
    expect(queryButton('Show loop')).toBeNull();
  });

  it('ignores a list from before the share', async () => {
    const { user, makePreview, close, open } = renderPage();
    await makePreview();
    await close();
    const release = server.hold('animations.list');
    await open();
    await user.click(button('Share'));
    await isClosed();
    release();
    await open();
    await poll();
    expect(status()).toBeEmptyDOMElement();
    expect(button('Select from computer')).toBeInTheDocument();
  });

  it('ignores the limits that were on their way when the loop started', async () => {
    const { user, startLoop, close, open } = renderPage();
    await startLoop();
    await user.click(button('Cancel'));
    const release = server.hold('animations.limits');
    await findButton('Create loop');
    await user.click(button('Use photo without motion'));
    await user.click(button('Animate'));
    server.limits = makeLimits({ loopsLeft: 1 });
    await user.click(button('Use photo without motion'));
    await close();
    release();
    await open();
    await user.click(button('Animate'));
    expect(await within(dialog()).findByText('1 of 3 loops left today')).toBeInTheDocument();
  });

  it('cannot be closed while a loop is shared, and shares it once', async () => {
    const { user, makePreview } = renderPage();
    await makePreview();
    const release = server.hold('posts.create');
    const feed = server.hold('posts.findAll');
    await user.dblClick(button('Share'));
    expect(button('Share')).toBeDisabled();
    await user.keyboard('{Escape}');
    expect(dialog()).toBeInTheDocument();
    expect(within(dialog()).getByLabelText('Your loop')).toBeInTheDocument();
    release();
    await isClosed();
    // The feed is read again, and until then it has the new post. It can show it a render after the
    // dialog has closed.
    await waitFor(() => expect(captions()).toHaveLength(1));
    feed();
    expect(server.count('posts.create')).toBe(1);
  });
});

import type { Comment, Post } from '@repo/trpc/schemas';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TrpcProvider } from '@/components/trpc/trpc-provider';
import { UserPosts } from '@/components/users/user-posts';
import { emptyParagraphs } from '@/test/empty-paragraphs';
import { makeFiles } from '@/test/loops';
import { makePost } from '@/test/posts';
import { addressOf, pageOf } from '@/test/trpc';

import { LIKE_FAILED_MESSAGE } from './toggle-error';
import { PostFeed } from './post-feed';

/** What the server stores. */
let posts: Post[];
let comments: Comment[];
/** The server answers changes with an error. */
let isBroken: boolean;
/** Reading the posts fails from now on. */
let isFeedLost: boolean;

const fetchMock = vi.fn<typeof fetch>();

const makeComment = (text: string): Comment => ({
  id: crypto.randomUUID(),
  text,
  user: { id: 'alan', username: 'Alan Turing', avatar: null },
  createdAt: new Date().toISOString(),
});

function answer(procedure: string, input: Record<string, string>): unknown {
  const change = (postId: string | undefined, next: (post: Post) => Partial<Post>) => {
    posts = posts.map((post) => (post.id === postId ? { ...post, ...next(post) } : post));
  };
  switch (procedure) {
    case 'posts.findAll':
      return pageOf(posts);
    case 'posts.likePost':
      change(input.postId, ({ likes }) => ({ likes: likes + 1, isLiked: true }));
      return { isLiked: true };
    case 'comments.findByPostId':
      return pageOf(comments);
    case 'comments.create': {
      const comment = makeComment(input.text ?? '');
      comments = [...comments, comment];
      change(input.postId, () => ({ comments: comments.length }));
      return { ...comment, commentCount: comments.length };
    }
    default:
      throw new Error(`Unexpected call: ${procedure}`);
  }
}

beforeEach(() => {
  comments = [];
  isBroken = false;
  isFeedLost = false;
  // jsdom has no layout, so it cannot scroll.
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  // Calls of the same tick travel in one request.
  fetchMock.mockImplementation((address, init) => {
    const url = new URL(addressOf(address), 'http://localhost');
    const inputs = JSON.parse(
      (init?.body as string | undefined) ?? url.searchParams.get('input') ?? '{}',
    ) as Record<string, Record<string, string>>;
    const results = url.pathname
      .replace('/api/trpc/', '')
      .split(',')
      .map((procedure, index) =>
        (isBroken && init?.method === 'POST') || (isFeedLost && procedure === 'posts.findAll')
          ? { error: { message: 'secret', code: -32000, data: { code: 'X', httpStatus: 500 } } }
          : { result: { data: answer(procedure, inputs[index] ?? {}) } },
      );
    return Promise.resolve(Response.json(results));
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

const tile = (name: RegExp) => screen.findByRole('button', { name });

/** Opens a post, "Sunset" unless told otherwise, from the grid of its author. */
async function openPost(beside?: React.ReactNode, name = /Sunset/) {
  const user = userEvent.setup();
  render(
    <TrpcProvider>
      <UserPosts user={{ id: 'ada-lovelace', name: 'Ada Lovelace' }} viewerId="alan" />
      {beside}
    </TrpcProvider>,
  );
  await user.click(await tile(name));
  const dialog = await screen.findByRole('dialog', { name: 'Post by Ada Lovelace' });
  return { user, dialog, inDialog: within(dialog) };
}

async function close(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
}

describe('PostDialog', () => {
  // The profile may be the page behind the dialog, so the page may stay as it is.
  it.each(['Ada Lovelace', 'Alan Turing'])('closes when the reader goes to %s', async (name) => {
    comments = [makeComment('Lovely')];
    const { user, inDialog } = await openPost();
    const links = await inDialog.findAllByRole('link', { name });
    await user.click(links.at(-1) as HTMLElement);

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  beforeEach(() => {
    posts = [makePost({ caption: 'Sunset' }), makePost({ caption: 'Harbour' })];
  });

  it('shows the post with its comments, takes the focus and gives it back', async () => {
    comments = [makeComment('Lovely')];
    const { user, dialog, inDialog } = await openPost();

    expect(inDialog.getByRole('img', { name: 'Photo by Ada Lovelace' })).toBeInTheDocument();
    expect(inDialog.getByText('Sunset')).toBeInTheDocument();
    expect(inDialog.getByText('0 likes')).toBeInTheDocument();
    expect(await inDialog.findByText('Lovely')).toBeInTheDocument();
    await waitFor(() => expect(dialog).toHaveFocus());

    await close(user);
    await waitFor(async () => expect(await tile(/Sunset/)).toHaveFocus());

    await user.click(await tile(/Harbour/));
    expect(await within(await screen.findByRole('dialog')).findByText('Harbour')).toBeVisible();
  });

  it('plays a loop in the dialog, and shows its still picture in the grid', async () => {
    const animation = makeFiles('waves');
    posts = [makePost({ caption: 'Sunset', animation }), makePost({ caption: 'Harbour' })];
    const { inDialog } = await openPost();

    expect(inDialog.getByLabelText('Loop by Ada Lovelace')).toHaveAttribute('src', animation.video);
    expect(inDialog.getByText('AI-generated')).toBeInTheDocument();
    expect(inDialog.getByRole('button', { name: 'Download GIF' })).toBeInTheDocument();

    const hidden = { hidden: true };
    const loop = screen.getByRole('button', { ...hidden, name: /^AI-generated loop, .*Sunset$/ });
    expect(loop.querySelector('video')).toBeNull();
    expect(loop.querySelector('img')?.src).toContain(encodeURIComponent(animation.poster));
    expect(
      screen.getByRole('button', { ...hidden, name: '0 likes, 0 comments: Harbour' }),
    ).toBeInTheDocument();
  });

  it.each([
    ['photo', null, 'Photo by Ada Lovelace', 'Photo by Ada Lovelace'],
    ['loop', makeFiles('waves'), 'AI-generated loop by Ada Lovelace', 'Loop by Ada Lovelace'],
  ])(
    'names a %s without a caption, and shows no empty line',
    async (_kind, animation, name, alt) => {
      posts = [makePost({ caption: '', animation })];
      const { dialog, inDialog } = await openPost(undefined, / by Ada Lovelace/);

      expect(await inDialog.findByText(/^No comments yet/)).toBeInTheDocument();
      expect(emptyParagraphs(dialog)).toEqual([]);

      const button = screen.getByRole('button', {
        hidden: true,
        name: `${name}, 0 likes, 0 comments`,
      });
      expect(button.querySelector('img')).toHaveAttribute('alt', alt);
    },
  );

  // Without another read, so the change itself has to reach both lists.
  it('shows a like in the dialog, in the grid and in the feed', async () => {
    const { user, inDialog } = await openPost(<PostFeed viewerId="alan" />);
    isFeedLost = true;
    await user.click(inDialog.getByRole('button', { name: 'Like' }));

    expect(await inDialog.findByText('1 like')).toBeInTheDocument();
    expect(inDialog.getByRole('button', { name: 'Like' })).toHaveAttribute('aria-pressed', 'true');

    await close(user);
    expect(await tile(/^1 like, 0 comments: Sunset/)).toBeInTheDocument();
    expect(await screen.findByText('1 like')).toBeInTheDocument();
  });

  it('takes a like back that fails, and says so until the dialog is closed', async () => {
    isBroken = true;
    const { user, inDialog } = await openPost();
    await user.click(inDialog.getByRole('button', { name: 'Like' }));

    expect(await inDialog.findByRole('alert')).toHaveTextContent(LIKE_FAILED_MESSAGE);
    expect(inDialog.getByText('0 likes')).toBeInTheDocument();

    await close(user);
    await user.click(await tile(/Harbour/));
    await screen.findByRole('dialog');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows a new comment in the dialog, and its number in the grid and in the feed', async () => {
    const { user, inDialog } = await openPost(<PostFeed viewerId="alan" />);
    isFeedLost = true;
    await user.type(await inDialog.findByRole('textbox', { name: 'Add a comment' }), 'Hi{Enter}');

    expect(await inDialog.findByText('Hi')).toBeInTheDocument();
    await close(user);
    expect(await tile(/^0 likes, 1 comment: Sunset/)).toBeInTheDocument();
    expect(await screen.findByText('View 1 comment')).toBeInTheDocument();
  });
});

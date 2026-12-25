import type { Post } from '@repo/trpc/schemas';
import { useQueryClient } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TrpcProvider } from '@/components/trpc/trpc-provider';
import { makePost } from '@/test/posts';
import { router } from '@/test/router';
import { addressOf, callsTo, trpcData, trpcError, trpcPage } from '@/test/trpc';

import { LIKE_FAILED_MESSAGE } from './toggle-error';
import { PostFeed } from './post-feed';

const LIKE = 'posts.likePost';
const FEED = 'posts.findAll';

type Respond = (answer: Response | Error) => void;

const fetchMock = vi.fn<typeof fetch>();

/** Like requests the backend has received and not answered yet, oldest first. */
let pendingLikes: { postId: string; respond: Respond }[];
/** What the feed request answers; a test replaces it to change what the server knows. */
let answerFeed: () => Promise<Response>;

beforeEach(() => {
  pendingLikes = [];
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockImplementation((input, init) => {
    const url = addressOf(input);
    if (url.includes(FEED)) return answerFeed();
    if (!url.includes(LIKE)) throw new Error(`Unexpected request: ${url}`);
    const body = JSON.parse(init?.body as string) as Record<string, { postId: string }>;
    return new Promise((resolve, reject) => {
      pendingLikes.push({
        postId: body[0]?.postId ?? '',
        respond: (answer) => (answer instanceof Error ? reject(answer) : resolve(answer)),
      });
    });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

const serverHas = (...posts: Post[]) => {
  answerFeed = () => Promise.resolve(trpcPage(posts));
};
const connectionLost = () => new TypeError('Failed to fetch');
const liked = (post: Post, likes = post.likes + 1): Post => ({ ...post, likes, isLiked: true });

/** Reads the feed again, as sharing a post or changing the profile picture does. */
function RefreshFeed() {
  const queryClient = useQueryClient();
  return (
    <button type="button" onClick={() => void queryClient.invalidateQueries()}>
      Refresh
    </button>
  );
}

async function openFeed(...posts: Post[]) {
  serverHas(...posts);
  render(
    <TrpcProvider>
      <PostFeed viewerId="u1" />
      <RefreshFeed />
    </TrpcProvider>,
  );
  await screen.findAllByRole('article');
  return userEvent.setup();
}

function card(post: Post) {
  const article = screen
    .getAllByRole('article')
    .find((element) => element.textContent.includes(post.caption));
  if (!article) throw new Error(`No post "${post.caption}" on the page`);
  return within(article);
}

const heart = (post: Post) => card(post).getByRole('button', { name: 'Like' });

function expectShown(post: Post, likes: string, isLiked: boolean): void {
  expect(card(post).getByText(likes)).toBeInTheDocument();
  expect(heart(post)).toHaveAttribute('aria-pressed', String(isLiked));
}

const showsLater = (post: Post, likes: string, isLiked: boolean) =>
  waitFor(() => expectShown(post, likes, isLiked));

/** Answers the oldest open like request. */
async function answerLike(answer: Response | Error): Promise<void> {
  await waitFor(() => expect(pendingLikes).not.toHaveLength(0));
  pendingLikes.shift()?.respond(answer);
}

/** Lets everything that is already on its way finish, to prove that nothing else happens. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

describe('LikeButton', () => {
  const post = makePost({ caption: 'Sunset' });
  const other = makePost({ caption: 'Harbour' });

  it('shows the like before the server answers, on this post only', async () => {
    const user = await openFeed(post, other);
    await user.click(heart(post));

    await showsLater(post, '1 like', true);
    expectShown(other, '0 likes', false);
    expect(pendingLikes.map(({ postId }) => postId)).toEqual([post.id]);
  });

  it('takes a like back before the server answers', async () => {
    const mine = liked(makePost({ caption: 'Mine' }), 3);
    const user = await openFeed(mine);
    await user.click(heart(mine));

    await showsLater(mine, '2 likes', false);
  });

  it('keeps the focus on the button', async () => {
    const user = await openFeed(post);
    heart(post).focus();
    await user.keyboard('{Enter}');

    await showsLater(post, '1 like', true);
    expect(heart(post)).toHaveFocus();
  });

  it('reads the feed again after the answer, so the likes of others show up', async () => {
    const user = await openFeed(post);
    await user.click(heart(post));
    await showsLater(post, '1 like', true);

    serverHas(liked(post, 5));
    await answerLike(trpcData({ isLiked: true }));

    await showsLater(post, '5 likes', true);
    expect(callsTo(fetchMock, FEED)).toHaveLength(2);
  });

  it.each([
    ['the server fails', () => trpcError(500, 'INTERNAL_SERVER_ERROR')],
    ['the connection breaks', connectionLost],
  ])('goes back when %s, even if the feed cannot be read again', async (_name, failure) => {
    const user = await openFeed(post);
    await user.click(heart(post));
    await showsLater(post, '1 like', true);

    answerFeed = () => Promise.reject(connectionLost());
    await answerLike(failure());

    await showsLater(post, '0 likes', false);
    // Sent once: a repeated toggle could undo a like that did arrive.
    expect(callsTo(fetchMock, LIKE)).toHaveLength(1);
  });

  it('reads the feed again after a failure: the like may have arrived', async () => {
    const user = await openFeed(post);
    await user.click(heart(post));
    await showsLater(post, '1 like', true);

    serverHas(liked(post));
    await answerLike(connectionLost());

    await waitFor(() => expect(callsTo(fetchMock, FEED)).toHaveLength(2));
    await showsLater(post, '1 like', true);
  });

  it('goes to the sign-in page when the session has ended', async () => {
    const user = await openFeed(post);
    await user.click(heart(post));
    await showsLater(post, '1 like', true);
    answerFeed = () => Promise.resolve(trpcError(401, 'UNAUTHORIZED'));
    await answerLike(trpcError(401, 'UNAUTHORIZED'));

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login'));
    await showsLater(post, '0 likes', false);
  });

  it('is not overwritten by a feed request that started before the click', async () => {
    const user = await openFeed(post);
    let finishRefresh: () => void = () => {};
    answerFeed = () =>
      new Promise((resolve) => {
        finishRefresh = () => resolve(trpcPage([post]));
      });
    await user.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(callsTo(fetchMock, FEED)).toHaveLength(2));

    await user.click(heart(post));
    await showsLater(post, '1 like', true);
    finishRefresh();
    await settle();

    expectShown(post, '1 like', true);
  });

  it.each([
    ['without the like', (post: Post) => post],
    ['with the like', (post: Post) => liked(post)],
  ])('keeps a pending like when the feed is read again %s', async (_name, onServer) => {
    const user = await openFeed(post);
    await user.click(heart(post));
    await showsLater(post, '1 like', true);

    serverHas({ ...onServer(post), comments: 7 });
    await user.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(await card(post).findByText('View all 7 comments')).toBeInTheDocument();
    expectShown(post, '1 like', true);

    // The failed click leaves what the server said, not the opposite of it.
    answerFeed = () => Promise.reject(connectionLost());
    await answerLike(trpcError(500, 'INTERNAL_SERVER_ERROR'));
    const { likes, isLiked } = onServer(post);
    await waitFor(() => expect(card(post).getByRole('alert')).toBeInTheDocument());
    expectShown(post, likes === 1 ? '1 like' : '0 likes', isLiked);
  });

  it('says that a like failed, on this post only, until the next click', async () => {
    const user = await openFeed(post, other);
    await user.click(heart(post));
    await answerLike(trpcError(500, 'INTERNAL_SERVER_ERROR', 'secret detail'));

    expect(await card(post).findByRole('alert')).toHaveTextContent(LIKE_FAILED_MESSAGE);
    expect(card(other).queryByRole('alert')).not.toBeInTheDocument();

    await user.click(heart(post));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    await showsLater(post, '1 like', true);
  });

  describe('with quick clicks on one post', () => {
    it('shows each click at once and sends the requests one after another', async () => {
      const user = await openFeed(post);
      await user.click(heart(post));
      await showsLater(post, '1 like', true);
      await user.click(heart(post));
      await showsLater(post, '0 likes', false);
      await settle();
      expect(callsTo(fetchMock, LIKE)).toHaveLength(1);

      await answerLike(trpcData({ isLiked: true }));
      await waitFor(() => expect(callsTo(fetchMock, LIKE)).toHaveLength(2));
    });

    it('does not read the feed between the answers, so the heart does not flicker', async () => {
      const user = await openFeed(post);
      await user.click(heart(post));
      await showsLater(post, '1 like', true);
      await user.click(heart(post));
      await showsLater(post, '0 likes', false);

      serverHas(liked(post));
      await answerLike(trpcData({ isLiked: true }));
      await settle();
      expectShown(post, '0 likes', false);
      expect(callsTo(fetchMock, FEED)).toHaveLength(1);

      serverHas(post);
      await answerLike(trpcData({ isLiked: false }));
      await waitFor(() => expect(callsTo(fetchMock, FEED)).toHaveLength(2));
      await showsLater(post, '0 likes', false);
    });

    it('ends where it began when both requests fail', async () => {
      const user = await openFeed(post);
      await user.click(heart(post));
      await showsLater(post, '1 like', true);
      await user.click(heart(post));
      await showsLater(post, '0 likes', false);

      answerFeed = () => Promise.reject(connectionLost());
      await answerLike(connectionLost());
      await answerLike(connectionLost());
      await settle();

      expectShown(post, '0 likes', false);
    });
  });

  it.each([
    ['fails', () => trpcError(500, 'INTERNAL_SERVER_ERROR'), [true, false]],
    ['works', () => trpcData({ isLiked: true }), [false]],
  ])(
    'leaves the post as the last click wants it when the first one %s',
    async (_name, first, rest) => {
      const user = await openFeed(post);
      await user.click(heart(post));
      await showsLater(post, '1 like', true);
      await user.click(heart(post));
      await showsLater(post, '0 likes', false);

      await answerLike(first());
      // The toggle likes a post that nobody likes, so the second click may need two requests.
      for (const isLiked of rest) await answerLike(trpcData({ isLiked }));
      await waitFor(() => expect(callsTo(fetchMock, FEED)).toHaveLength(2));
      await settle();

      expectShown(post, '0 likes', false);
      expect(callsTo(fetchMock, LIKE)).toHaveLength(1 + rest.length);
    },
  );

  it('likes a post that was liked in another tab already, instead of taking that like back', async () => {
    const user = await openFeed(post);
    await user.click(heart(post));

    serverHas(liked(post));
    await answerLike(trpcData({ isLiked: false }));
    await answerLike(trpcData({ isLiked: true }));

    await waitFor(() => expect(callsTo(fetchMock, FEED)).toHaveLength(2));
    await showsLater(post, '1 like', true);
    expect(callsTo(fetchMock, LIKE)).toHaveLength(2);
  });

  it('does not make one post wait for another, and a failure undoes only its own post', async () => {
    const user = await openFeed(post, other);
    await user.click(heart(post));
    await showsLater(post, '1 like', true);
    await user.click(heart(other));
    await showsLater(other, '1 like', true);
    await waitFor(() => expect(pendingLikes).toHaveLength(2));

    await answerLike(trpcError(500, 'INTERNAL_SERVER_ERROR'));

    await showsLater(post, '0 likes', false);
    expectShown(other, '1 like', true);
    // The other like is still on its way, and the server would answer without it.
    expect(callsTo(fetchMock, FEED)).toHaveLength(1);
  });
});

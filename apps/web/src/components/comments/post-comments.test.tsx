import { commentTextSchema, type Comment, type Post } from '@repo/trpc/schemas';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PostFeed } from '@/components/posts/post-feed';
import { TrpcProvider } from '@/components/trpc/trpc-provider';
import { OFFLINE_MESSAGE } from '@/lib/api-messages';
import { makePost } from '@/test/posts';
import { router } from '@/test/router';
import { addressOf, pageAt, pageOf } from '@/test/trpc';

import { ADD_COMMENT_FAILED_MESSAGE } from './comment-form';
import { DELETE_COMMENT_FAILED_MESSAGE } from './post-comments';

const ME = { id: 'ada', username: 'Ada Lovelace', avatar: '/api/uploads/ada.webp' };
const ALAN = { id: 'alan', username: 'Alan Turing', avatar: null };

const makeComment = (text: string, user: Comment['user'] = ME): Comment => ({
  id: crypto.randomUUID(),
  text,
  user,
  createdAt: new Date().toISOString(),
});

/** What the server stores. The feed's counts come from the comments, as in the backend. */
let posts: Post[];
let comments: Map<string, Comment[]>;
let pageSize: number;
/** Every procedure call that reached the server, in order. */
let calls: { procedure: string; input: Record<string, string> }[];
/** Runs before a call is answered: a test can wait, fail with a status or break the connection. */
let before: (procedure: string) => Promise<number | void> | number | void;

const fetchMock = vi.fn<typeof fetch>();
/** jsdom has no layout, so it cannot scroll. */
const scrollIntoView = vi.fn<Element['scrollIntoView']>();

function answer(procedure: string, input: Record<string, string>): unknown {
  switch (procedure) {
    case 'posts.findAll':
      return pageOf(
        posts.map((post) => ({ ...post, comments: comments.get(post.id)?.length ?? 0 })),
      );
    case 'posts.likePost':
      return { isLiked: true };
    case 'comments.findByPostId': {
      const newestFirst = (comments.get(input.postId ?? '') ?? []).toReversed();
      const page = pageAt(newestFirst, input.cursor, pageSize);
      return { ...page, items: page.items.toReversed() };
    }
    case 'comments.create': {
      const comment = makeComment(commentTextSchema.parse(input.text));
      const postId = input.postId ?? '';
      comments.set(postId, [...(comments.get(postId) ?? []), comment]);
      return { ...comment, commentCount: comments.get(postId)?.length };
    }
    case 'comments.delete': {
      const [postId, list] = [...comments].find(([, all]) =>
        all.some(({ id }) => id === input.commentId),
      ) as [string, Comment[]];
      const left = list.filter(({ id }) => id !== input.commentId);
      comments.set(postId, left);
      return { commentId: input.commentId, commentCount: left.length };
    }
    default:
      throw new Error(`Unexpected call: ${procedure}`);
  }
}

beforeEach(() => {
  posts = [];
  comments = new Map();
  pageSize = 24;
  calls = [];
  before = () => {};
  vi.stubGlobal('fetch', fetchMock);
  Element.prototype.scrollIntoView = scrollIntoView;
  // Calls of the same tick travel in one request, so this answers batches of any size.
  fetchMock.mockImplementation(async (address, init) => {
    const url = new URL(addressOf(address), 'http://localhost');
    const inputs = JSON.parse(
      (init?.body as string | undefined) ?? url.searchParams.get('input') ?? '{}',
    ) as Record<string, Record<string, string>>;
    const procedures = url.pathname.replace('/api/trpc/', '').split(',');
    const results = await Promise.all(
      procedures.map(async (procedure, index) => {
        const input = inputs[index] ?? {};
        calls.push({ procedure, input });
        // A read answers with what was stored when it arrived, however long the answer takes.
        const isRead = init?.method !== 'POST';
        const early = isRead ? answer(procedure, input) : undefined;
        const status = await before(procedure);
        if (status === undefined) {
          return { result: { data: isRead ? early : answer(procedure, input) } };
        }
        const data = { code: 'ERROR', httpStatus: status };
        return { error: { message: 'server text', code: -32000, data } };
      }),
    );
    return Response.json(results);
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
  scrollIntoView.mockReset();
});

const callsOf = (procedure: string) => calls.filter((call) => call.procedure === procedure);
const connectionLost = () => Promise.reject(new TypeError('Failed to fetch'));

/** Makes one procedure misbehave; the others work. */
const during = (name: string, behave: () => Promise<number | void> | number) => {
  before = (procedure) => (procedure === name ? behave() : undefined);
};

/** Holds the calls of one procedure back until the returned function is called. */
function hold(name: string): () => void {
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  during(name, () => released);
  return release;
}

const card = (post: Post) => {
  const article = screen
    .getAllByRole('article')
    .find((element) => element.textContent.includes(post.caption));
  if (!article) throw new Error(`No post "${post.caption}" on the page`);
  return within(article);
};
const toggle = (post: Post) => card(post).getByRole('button', { name: 'Comment' });
const field = (post: Post) => card(post).getByRole('textbox', { name: 'Add a comment' });
const send = (post: Post) => card(post).getByRole('button', { name: 'Post' });
const shownTexts = (post: Post) =>
  card(post)
    .queryAllByRole('listitem')
    .map((item) => item.querySelectorAll('p')[1]?.textContent);
const item = (post: Post, text: string) => {
  const found = card(post)
    .getAllByRole('listitem')
    .find((element) => element.textContent.includes(text));
  if (!found) throw new Error(`No comment "${text}"`);
  return within(found);
};
const deleteButton = (post: Post, text: string) =>
  item(post, text).getByRole('button', { name: 'Delete comment' });

const showsLater = (post: Post, texts: string[]) =>
  waitFor(() => expect(shownTexts(post)).toEqual(texts));

/** Opens the comments of the first post and waits until they are loaded. */
async function openComments(...texts: (string | Comment)[]) {
  const post = makePost({ caption: 'Sunset' });
  posts = [post, makePost({ caption: 'Harbour' })];
  comments.set(
    post.id,
    texts.map((text) => (typeof text === 'string' ? makeComment(text) : text)),
  );
  render(
    <TrpcProvider>
      <PostFeed viewerId={ME.id} />
    </TrpcProvider>,
  );
  await screen.findAllByRole('article');
  const user = userEvent.setup();
  await user.click(toggle(post));
  await waitFor(() => expect(card(post).queryByRole('status')).not.toBeInTheDocument());
  return { user, post };
}

async function askToDelete(user: ReturnType<typeof userEvent.setup>, post: Post, text: string) {
  await user.click(deleteButton(post, text));
  const dialog = await screen.findByRole('dialog', { name: 'Delete comment?' });
  return {
    confirm: within(dialog).getByRole('button', { name: 'Delete' }),
    cancel: within(dialog).getByRole('button', { name: 'Cancel' }),
    dialog: within(dialog),
  };
}

const dialogCloses = () =>
  waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

/** Lets everything that is already on its way finish, to prove that nothing else happens. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

describe('PostComments', () => {
  it('opens and closes the comments of one post, and loads nothing before that', async () => {
    const post = makePost({ caption: 'Sunset' });
    const other = makePost({ caption: 'Harbour' });
    posts = [post, other];
    render(<PostFeed viewerId={ME.id} />, { wrapper: TrpcProvider });
    await screen.findAllByRole('article');
    expect(toggle(post)).toHaveAttribute('aria-expanded', 'false');
    expect(callsOf('comments.findByPostId')).toHaveLength(0);

    const user = userEvent.setup();
    const release = hold('comments.findByPostId');
    await user.click(toggle(post));
    expect(toggle(post)).toHaveAttribute('aria-expanded', 'true');
    expect(card(post).getByRole('status')).toHaveTextContent('Loading comments');
    release();
    expect(await card(post).findByText(/no comments yet/i)).toBeInTheDocument();
    expect(toggle(other)).toHaveAttribute('aria-expanded', 'false');
    expect(callsOf('comments.findByPostId').map(({ input }) => input)).toEqual([
      expect.objectContaining({ postId: post.id }),
    ]);

    await user.click(toggle(post));
    expect(toggle(post)).toHaveAttribute('aria-expanded', 'false');
    expect(card(post).queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('shows each comment with its author, and "Delete" only on the reader\'s own', async () => {
    const { post } = await openComments(makeComment('First', ALAN), makeComment('Second'));

    expect(shownTexts(post)).toEqual(['First', 'Second']);
    const first = item(post, 'First');
    expect(first.getByText('Alan Turing')).toHaveAttribute('href', '/users/alan');
    expect(first.getByRole('img', { name: "Alan Turing's profile picture" })).toBeInTheDocument();
    expect(first.getByText('just now')).toBeInTheDocument();
    expect(first.queryByRole('button')).not.toBeInTheDocument();
    expect(deleteButton(post, 'Second')).toBeInTheDocument();
  });

  it('says that the comments could not be loaded, and loads them on "Try again"', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const post = makePost({ caption: 'Sunset' });
    posts = [post];
    comments.set(post.id, [makeComment('Hello')]);
    render(<PostFeed viewerId={ME.id} />, { wrapper: TrpcProvider });
    await screen.findByRole('article');
    during('comments.findByPostId', connectionLost);
    const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
    await user.click(toggle(post));
    await vi.advanceTimersByTimeAsync(10_000);

    expect(card(post).getByRole('alert')).toHaveTextContent('Could not load the comments.');
    expect(card(post).queryByText(/no comments yet/i)).not.toBeInTheDocument();

    before = () => {};
    await user.click(card(post).getByRole('button', { name: 'Try again' }));
    expect(card(post).getByRole('group')).toHaveFocus();
    await showsLater(post, ['Hello']);
  });
});

describe('adding a comment', () => {
  it('cannot send a blank text', async () => {
    const { user, post } = await openComments();
    expect(send(post)).toBeDisabled();
    await user.type(field(post), '   ');
    expect(send(post)).toBeDisabled();
    await user.type(field(post), 'Hi');
    expect(send(post)).toBeEnabled();
  });

  it('shows it below the others, counts it, empties the field and keeps the focus', async () => {
    const { user, post } = await openComments('First');
    await user.type(field(post), ' Second ');
    await user.click(send(post));

    await showsLater(post, ['First', 'Second']);
    await waitFor(() => expect(field(post)).toHaveValue(''));
    expect(field(post)).toHaveFocus();
    expect(scrollIntoView.mock.contexts).toEqual([card(post).getAllByRole('listitem')[1]]);
    expect(card(post).getByText('View all 2 comments')).toBeInTheDocument();
    expect(screen.getAllByText(/^view/i)).toHaveLength(1);
    expect(callsOf('comments.create').map(({ input }) => input)).toEqual([
      { postId: post.id, text: 'Second' },
    ]);
  });

  it('shows and counts it even when nothing can be read again', async () => {
    const { user, post } = await openComments();
    before = (procedure) => (procedure === 'comments.create' ? undefined : connectionLost());
    await user.type(field(post), 'Hello{Enter}');

    await showsLater(post, ['Hello']);
    expect(card(post).getByText('View 1 comment')).toBeInTheDocument();
  });

  it('is sent once, however often the form is submitted', async () => {
    const { user, post } = await openComments();
    const release = hold('comments.create');
    await user.type(field(post), 'Once');
    await user.dblClick(send(post));
    await user.type(field(post), '{Enter}');
    release();

    await showsLater(post, ['Once']);
    await settle();
    expect(callsOf('comments.create')).toHaveLength(1);
  });

  it.each([
    ['the server fails', () => 500, ADD_COMMENT_FAILED_MESSAGE],
    ['the connection breaks', connectionLost, OFFLINE_MESSAGE],
  ])('keeps the text when %s, and can send it again', async (_name, failure, message) => {
    const { user, post } = await openComments();
    during('comments.create', failure);
    await user.type(field(post), 'Precious{Enter}');

    expect(await card(post).findByRole('alert')).toHaveTextContent(message);
    expect(field(post)).toHaveValue('Precious');
    expect(shownTexts(post)).toEqual([]);
    expect(card(post).queryByText(/^view/i)).not.toBeInTheDocument();

    before = () => {};
    await user.click(send(post));
    await showsLater(post, ['Precious']);
    expect(card(post).queryByRole('alert')).not.toBeInTheDocument();
  });

  it('is not overwritten by a feed request that started before it was stored', async () => {
    const { user, post } = await openComments();
    // The feed is read again after a like. That answer has the old count and arrives last.
    const stale = Response.json([{ result: { data: answer('posts.findAll', {}) } }]);
    let finishFeed = () => {};
    const finished = new Promise<void>((resolve) => (finishFeed = resolve));
    const server = fetchMock.getMockImplementation();
    let isHeld = false;
    fetchMock.mockImplementation(async (address, init) => {
      if (!isHeld && addressOf(address).includes('posts.findAll')) {
        isHeld = true;
        await finished;
        return stale;
      }
      if (!server) throw new Error('No server');
      return server(address, init);
    });
    await user.click(card(post).getByRole('button', { name: 'Like' }));
    await waitFor(() => expect(isHeld).toBe(true));

    await user.type(field(post), 'New{Enter}');
    await showsLater(post, ['New']);
    finishFeed();
    await settle();
    expect(card(post).getByText('View 1 comment')).toBeInTheDocument();
  });

  it('is not overwritten by a list request that started before it was stored', async () => {
    const { user, post } = await openComments('First');
    // The list is read again after each comment. Those answers are held back.
    const release = hold('comments.findByPostId');
    await user.type(field(post), 'Second{Enter}');
    await showsLater(post, ['First', 'Second']);
    await waitFor(() => expect(callsOf('comments.findByPostId')).toHaveLength(2));

    await user.type(field(post), 'Third{Enter}');
    await showsLater(post, ['First', 'Second', 'Third']);
    release();
    await settle();
    expect(shownTexts(post)).toEqual(['First', 'Second', 'Third']);
  });

  it('shows up after all when it was stored but the answer got lost', async () => {
    const { user, post } = await openComments();
    during('comments.create', () => {
      comments.set(post.id, [makeComment('Lost')]);
      return connectionLost();
    });
    await user.type(field(post), 'Lost{Enter}');

    await showsLater(post, ['Lost']);
    expect(card(post).getByRole('alert')).toHaveTextContent(OFFLINE_MESSAGE);
    expect(await card(post).findByText('View 1 comment')).toBeInTheDocument();
  });

  it('leaves the feed alone while a like is on its way, so the heart does not flicker', async () => {
    const { user, post } = await openComments();
    const release = hold('posts.likePost');
    const heart = card(post).getByRole('button', { name: 'Like' });
    await user.click(heart);
    await waitFor(() => expect(heart).toHaveAttribute('aria-pressed', 'true'));

    await user.type(field(post), 'Nice{Enter}');
    await showsLater(post, ['Nice']);
    await settle();
    expect(callsOf('posts.findAll')).toHaveLength(1);
    expect(heart).toHaveAttribute('aria-pressed', 'true');

    release();
    await waitFor(() => expect(callsOf('posts.findAll')).toHaveLength(2));
  });

  it('goes to the sign-in page when the session has ended', async () => {
    const { user, post } = await openComments();
    during('comments.create', () => 401);
    await user.type(field(post), 'Hello{Enter}');

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login'));
  });
});

describe('deleting a comment', () => {
  it('asks first; "Cancel" and Escape change nothing and give the focus back', async () => {
    const { user, post } = await openComments('First', 'Second');

    const { cancel } = await askToDelete(user, post, 'First');
    await user.click(cancel);
    await dialogCloses();
    await waitFor(() => expect(deleteButton(post, 'First')).toHaveFocus());

    await askToDelete(user, post, 'First');
    await user.keyboard('{Escape}');
    await dialogCloses();
    await waitFor(() => expect(deleteButton(post, 'First')).toHaveFocus());

    expect(callsOf('comments.delete')).toHaveLength(0);
    expect(shownTexts(post)).toEqual(['First', 'Second']);
  });

  it('removes and uncounts only that comment, and keeps the focus in the section', async () => {
    const { user, post } = await openComments('First', 'Second');
    const { confirm } = await askToDelete(user, post, 'First');
    await user.click(confirm);

    await dialogCloses();
    expect(shownTexts(post)).toEqual(['Second']);
    expect(card(post).getByText('View 1 comment')).toBeInTheDocument();
    await waitFor(() => expect(card(post).getByRole('list')).toHaveFocus());
  });

  it('says so when it fails, keeps the comment, and works the next time', async () => {
    const { user, post } = await openComments('Stays');
    during('comments.delete', () => 500);
    const { dialog, confirm } = await askToDelete(user, post, 'Stays');
    await user.click(confirm);
    expect(await dialog.findByRole('alert')).toHaveTextContent(DELETE_COMMENT_FAILED_MESSAGE);
    expect(confirm).toHaveFocus();
    await user.keyboard('{Escape}');
    await dialogCloses();
    expect(shownTexts(post)).toEqual(['Stays']);

    before = () => {};
    const again = await askToDelete(user, post, 'Stays');
    expect(again.dialog.queryByRole('alert')).not.toBeInTheDocument();
    await user.click(again.confirm);
    await dialogCloses();
    expect(card(post).getByText(/no comments yet/i)).toBeInTheDocument();
    await waitFor(() => expect(field(post)).toHaveFocus());
  });

  it('waits for the answer: the dialog cannot be closed meanwhile', async () => {
    const { user, post } = await openComments('Slow');
    const release = hold('comments.delete');
    const { confirm, cancel } = await askToDelete(user, post, 'Slow');
    await user.click(confirm);
    await waitFor(() => expect(cancel).toBeDisabled());
    await user.keyboard('{Escape}');
    await settle();
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    release();
    await dialogCloses();
    expect(callsOf('comments.delete')).toHaveLength(1);
  });

  it('removes a comment that somebody has deleted already', async () => {
    const { user, post } = await openComments('Gone');
    comments.set(post.id, []);
    during('comments.delete', () => 404);
    const { confirm } = await askToDelete(user, post, 'Gone');
    await user.click(confirm);

    await dialogCloses();
    expect(shownTexts(post)).toEqual([]);
  });
});

describe('comments of several pages', () => {
  const FIVE = ['1st', '2nd', '3rd', '4th', '5th'];
  const earlier = (post: Post) => card(post).queryByRole('button', { name: /earlier comments/ });

  beforeEach(() => {
    pageSize = 2;
  });

  async function openAndLoadEarlier(...texts: (string | Comment)[]) {
    const opened = await openComments(...texts);
    await opened.user.click(earlier(opened.post) as HTMLElement);
    return opened;
  }

  it('start with the newest ones; a button puts the earlier ones above them', async () => {
    const { user, post } = await openComments(...FIVE);
    expect(shownTexts(post)).toEqual(['4th', '5th']);

    earlier(post)?.focus();
    await user.keyboard('{Enter}');
    await showsLater(post, ['2nd', '3rd', '4th', '5th']);
    expect(earlier(post)).toHaveFocus();
    await user.keyboard('{Enter}');

    await showsLater(post, FIVE);
    expect(earlier(post)).not.toBeInTheDocument();
    await waitFor(() => expect(card(post).getByRole('list')).toHaveFocus());
  });

  it('keep the comments when the earlier ones fail, and say so until they come', async () => {
    const { user, post } = await openComments(...FIVE);
    // A client error, so that it is not asked twice.
    during('comments.findByPostId', () => 418);
    await user.click(earlier(post) as HTMLElement);

    expect(await card(post).findByRole('alert')).toHaveTextContent('earlier comments');
    expect(shownTexts(post)).toEqual(['4th', '5th']);

    before = () => {};
    await user.click(earlier(post) as HTMLElement);
    await showsLater(post, ['2nd', '3rd', '4th', '5th']);
    expect(card(post).queryByRole('alert')).not.toBeInTheDocument();
  });

  it('count all comments, not the loaded ones, though nothing can be read again', async () => {
    const { user, post } = await openComments(...FIVE);
    before = (procedure) => (procedure === 'comments.create' ? undefined : connectionLost());
    await user.type(field(post), '6th{Enter}');

    await showsLater(post, ['4th', '5th', '6th']);
    expect(card(post).getByText('View all 6 comments')).toBeInTheDocument();
  });

  it('lose a deleted one of an earlier page, and count the rest', async () => {
    const mine = { ...makeComment('3rd'), user: { id: ME.id, username: 'Ada', avatar: null } };
    const { user, post } = await openAndLoadEarlier('1st', '2nd', mine, '4th', '5th');
    await showsLater(post, ['2nd', '3rd', '4th', '5th']);
    before = (procedure) => (procedure === 'comments.delete' ? undefined : connectionLost());

    await user.click((await askToDelete(user, post, '3rd')).confirm);
    await dialogCloses();

    expect(shownTexts(post)).toEqual(['2nd', '4th', '5th']);
    expect(card(post).getByText('View all 4 comments')).toBeInTheDocument();
  });

  it('keep a comment sent while the earlier ones are on their way', async () => {
    const { user, post } = await openComments(...FIVE);
    const release = hold('comments.findByPostId');
    await user.click(earlier(post) as HTMLElement);
    await card(post).findByRole('button', { name: 'Loading earlier comments…' });
    await user.type(field(post), '6th{Enter}');
    await showsLater(post, ['4th', '5th', '6th']);

    release();
    await settle();
    // The new comment stopped that request; the click still counts.
    await showsLater(post, ['3rd', '4th', '5th', '6th']);
  });

  it('show a comment whose answer got lost, though earlier ones are asked for meanwhile', async () => {
    const { user, post } = await openComments(...FIVE);
    let release = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    before = (procedure) => {
      if (procedure === 'comments.findByPostId') return released;
      if (procedure !== 'comments.create') return;
      comments.set(post.id, [...(comments.get(post.id) ?? []), makeComment('6th')]);
      return connectionLost();
    };
    await user.type(field(post), '6th{Enter}');
    // The list is being read again.
    await waitFor(() => expect(callsOf('comments.findByPostId')).toHaveLength(2));
    await user.click(earlier(post) as HTMLElement);
    expect(card(post).getByRole('button', { name: /Loading earlier/ })).toBeInTheDocument();
    release();

    await showsLater(post, ['3rd', '4th', '5th', '6th']);
  });
});

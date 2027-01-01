import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { TrpcProvider } from '@/components/trpc/trpc-provider';
import { OFFLINE_MESSAGE } from '@/lib/api-messages';
import { REPORT_FAILED, REPORT_GONE, REPORT_SENT, REPORTED_BEFORE } from '@/lib/motion/messages';
import { makeFiles } from '@/test/loops';
import { MotionServer } from '@/test/motion-server';
import { makePost } from '@/test/posts';

import { LoopDetails } from './loop-details';

let server: MotionServer;

beforeEach(() => {
  server = new MotionServer();
  vi.stubGlobal('fetch', server.fetch);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const files = makeFiles();
const post = makePost({ author: 'Grace Hopper', animation: files });

function renderDetails(viewerId = 'alan') {
  render(<LoopDetails post={post} files={files} viewerId={viewerId} />, { wrapper: TrpcProvider });
  return userEvent.setup();
}

const reportButton = () => screen.getByRole('button', { name: 'Report' });
const question = () => screen.findByRole('dialog', { name: 'Report this loop?' });
const isClosed = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
const notice = () => screen.getByRole('status', { hidden: true });

async function openWith(user: ReturnType<typeof userEvent.setup>, reason: string) {
  await user.click(reportButton());
  const dialog = within(await question());
  await user.click(dialog.getByRole('radio', { name: reason }));
  return { dialog, send: dialog.getByRole('button', { name: 'Send report' }) };
}

it('asks for a reason, and can be canceled', async () => {
  const user = renderDetails();
  expect(notice()).toBeEmptyDOMElement();
  await user.click(reportButton());
  const dialog = within(await question());
  expect(dialog.getAllByRole('radio').every((radio) => !(radio as HTMLInputElement).checked)).toBe(
    true,
  );
  expect(dialog.getByRole('button', { name: 'Send report' })).toBeDisabled();
  await user.click(dialog.getByRole('radio', { name: 'Violence' }));
  await user.click(dialog.getByRole('button', { name: 'Cancel' }));
  await isClosed();

  expect(server.calls).toEqual([]);
  expect(notice()).toBeEmptyDOMElement();
  await waitFor(() => expect(reportButton()).toHaveFocus());
  // The next one starts without a reason.
  await user.click(reportButton());
  expect(within(await question()).getByRole('radio', { name: 'Violence' })).not.toBeChecked();
});

it('says that the report was received, and the second time that there is one', async () => {
  const user = renderDetails();
  await user.click((await openWith(user, 'Shows a person who did not agree')).send);
  await isClosed();
  expect(notice()).toHaveTextContent(REPORT_SENT);
  expect(server.last('posts.reportPost')).toEqual({
    postId: post.id,
    reason: 'person_without_consent',
  });
  await waitFor(() => expect(reportButton()).toHaveFocus());

  const { send } = await openWith(user, 'Hate');
  expect(notice()).toBeEmptyDOMElement();
  await user.click(send);
  await isClosed();
  expect(notice()).toHaveTextContent(REPORTED_BEFORE);
  expect([...server.reports.values()]).toEqual(['person_without_consent']);
});

it('sends one report for a double click, and stays open until the answer', async () => {
  const user = renderDetails();
  const release = server.hold('posts.reportPost');
  const { dialog, send } = await openWith(user, 'Violence');
  await user.dblClick(send);
  await user.keyboard('{Escape}');
  expect(await question()).toBeInTheDocument();
  expect(dialog.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  release();

  await isClosed();
  expect(server.count('posts.reportPost')).toBe(1);
  expect(notice()).toHaveTextContent(REPORT_SENT);
});

it('keeps the dialog and the reason after an error, and says nothing of a success', async () => {
  const user = renderDetails();
  server.refuse('posts.reportPost', 500);
  const { dialog, send } = await openWith(user, 'Violence');
  await user.click(send);
  expect(await dialog.findByRole('alert')).toHaveTextContent(REPORT_FAILED);
  expect(notice()).toBeEmptyDOMElement();
  expect(document.body).not.toHaveTextContent(/received|thank/i);
  expect(dialog.getByRole('radio', { name: 'Violence' })).toBeChecked();
  expect(send).toHaveFocus();

  await user.keyboard('{Enter}');
  await isClosed();
  expect(notice()).toHaveTextContent(REPORT_SENT);
});

it('says that the post is gone when its author has deleted it meanwhile', async () => {
  const user = renderDetails();
  server.refuse('posts.reportPost', 404);
  const { dialog, send } = await openWith(user, 'Violence');
  await user.click(send);
  expect(await dialog.findByRole('alert')).toHaveTextContent(REPORT_GONE);
  expect(notice()).toBeEmptyDOMElement();
});

it('finds the report again when only the answer was lost', async () => {
  const user = renderDetails();
  server.lose('posts.reportPost');
  const { dialog, send } = await openWith(user, 'Violence');
  await user.click(send);
  expect(await dialog.findByRole('alert')).toHaveTextContent(OFFLINE_MESSAGE);
  await user.click(send);
  await isClosed();
  expect(notice()).toHaveTextContent(REPORTED_BEFORE);
  expect(server.reports.size).toBe(1);
});

it('is not there on an own loop', () => {
  renderDetails(post.user.id);
  expect(screen.getByRole('button', { name: 'Download GIF' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Report' })).toBeNull();
});

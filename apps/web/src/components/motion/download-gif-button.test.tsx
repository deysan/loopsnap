import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DownloadGifButton, GIF_FAILED_MESSAGE } from './download-gif-button';

const fetchMock = vi.fn<typeof fetch>();
/** The names under which files were saved. */
let saved: string[];

beforeEach(() => {
  saved = [];
  vi.stubGlobal('fetch', fetchMock);
  // jsdom has no object URLs and follows no link.
  vi.stubGlobal(
    'URL',
    Object.assign(URL, { createObjectURL: () => 'blob:test/gif', revokeObjectURL: vi.fn() }),
  );
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    saved.push(`${this.download} from ${this.href}`);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  fetchMock.mockReset();
});

const gif = () => new Response('GIF89a', { headers: { 'Content-Type': 'image/gif' } });

function renderButton() {
  render(
    <DownloadGifButton src="/api/uploads/a.gif" postId="0193b6a0-7c1e-7000-8000-1a2b3c4d5e6f" />,
  );
  return screen.getByRole('button', { name: 'Download GIF' });
}

describe('DownloadGifButton', () => {
  it('saves the file under a name that says that it is AI-generated', async () => {
    fetchMock.mockResolvedValue(gif());
    await userEvent.click(renderButton());

    expect(fetchMock).toHaveBeenCalledWith('/api/uploads/a.gif');
    expect(saved).toEqual(['loopsnap-ai-generated-3c4d5e6f.gif from blob:test/gif']);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each([
    ['a missing file', () => Promise.resolve(Response.json({}, { status: 404 }))],
    ['something that is no GIF', () => Promise.resolve(Response.json({}))],
    ['no connection', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('saves nothing after %s, says so, and works again', async (_name, answer) => {
    fetchMock.mockImplementationOnce(answer);
    const button = renderButton();
    await userEvent.click(button);
    expect(screen.getByRole('alert')).toHaveTextContent(GIF_FAILED_MESSAGE);
    expect(saved).toEqual([]);

    fetchMock.mockResolvedValue(gif());
    await userEvent.click(button);
    expect(saved).toHaveLength(1);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('loads the file once for a double click', async () => {
    let answer: (response: Response) => void = () => {};
    fetchMock.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const button = renderButton();
    await userEvent.dblClick(button);
    answer(gif());

    await vi.waitFor(() => expect(saved).toHaveLength(1));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

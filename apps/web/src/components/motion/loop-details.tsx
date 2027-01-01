'use client';

import type { AnimationFiles, Post } from '@repo/trpc/schemas';
import { useState } from 'react';

import { AiLabel } from './ai-label';
import { DownloadGifButton } from './download-gif-button';
import { ReportLoop } from './report-loop';

type LoopDetailsProps = {
  post: Pick<Post, 'id' | 'user'>;
  files: AnimationFiles;
  /** The signed-in user. */
  viewerId: string;
};

/** What stands under the loop of a post: the label, the button for the GIF, and "Report". */
export function LoopDetails({ post, files, viewerId }: LoopDetailsProps) {
  const [notice, setNotice] = useState<string | null>(null);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <AiLabel />
        <div className="flex flex-wrap items-center gap-2">
          <DownloadGifButton src={files.gif} postId={post.id} />
          {post.user.id === viewerId ? null : <ReportLoop postId={post.id} onChange={setNotice} />}
        </div>
      </div>
      {/* Always there, so that a screen reader says the text when it comes. */}
      <p role="status" className="text-sm not-empty:mt-2">
        {notice}
      </p>
    </div>
  );
}

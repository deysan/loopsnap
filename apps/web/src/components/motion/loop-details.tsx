import type { AnimationFiles } from '@repo/trpc/schemas';

import { AiLabel } from './ai-label';
import { DownloadGifButton } from './download-gif-button';

/** What stands under the loop of a post: the label, and the button for the GIF. */
export function LoopDetails({ files, postId }: { files: AnimationFiles; postId: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <AiLabel />
      <DownloadGifButton src={files.gif} postId={postId} />
    </div>
  );
}

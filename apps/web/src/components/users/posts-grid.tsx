import type { Post } from '@repo/trpc/schemas';
import { HeartIcon, MessageCircleIcon } from 'lucide-react';
import Image from 'next/image';

import { formatCount, formatNumber } from '@/lib/format';

type OpenPost = (post: Post, tile: HTMLElement) => void;

type PostsGridProps = {
  posts: readonly Post[];
  /** The user wants to see a post. Gets the button that was used. */
  onOpen: OpenPost;
};

/** Three square photos in a row, in the order given. */
export function PostsGrid({ posts, onOpen }: PostsGridProps) {
  return (
    <ul className="grid grid-cols-3 gap-1 sm:gap-4">
      {posts.map((post) => (
        <li key={post.id}>
          <PostTile post={post} onOpen={onOpen} />
        </li>
      ))}
    </ul>
  );
}

/**
 * One post of the grid. The likes and comments are drawn only on hover and on keyboard focus, so
 * they are also part of the name, for touch screens with a screen reader. They come first there,
 * because a caption can be long.
 */
function PostTile({ post, onOpen }: { post: Post; onOpen: OpenPost }) {
  const likes = formatCount(post.likes, 'like', 'likes');
  const comments = formatCount(post.comments, 'comment', 'comments');

  return (
    <button
      type="button"
      aria-haspopup="dialog"
      onClick={(event) => onOpen(post, event.currentTarget)}
      aria-label={`${likes}, ${comments}: ${post.caption}`}
      className="group relative block aspect-square w-full cursor-pointer overflow-hidden rounded-sm bg-muted outline-none focus-visible:ring-3 focus-visible:ring-ring"
    >
      <Image
        src={post.image}
        alt={post.caption}
        fill
        sizes="(min-width: 896px) 277px, 33vw"
        className="object-cover"
      />
      <span
        aria-hidden="true"
        className="absolute inset-0 flex flex-wrap content-center items-center justify-center gap-x-6 gap-y-1 bg-black/50 font-semibold text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
      >
        <span className="flex items-center gap-2">
          <HeartIcon className="size-5" />
          {formatNumber(post.likes)}
        </span>
        <span className="flex items-center gap-2">
          <MessageCircleIcon className="size-5" />
          {formatNumber(post.comments)}
        </span>
      </span>
    </button>
  );
}

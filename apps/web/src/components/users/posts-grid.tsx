import type { Post } from '@repo/trpc/schemas';
import { HeartIcon, MessageCircleIcon, SparklesIcon } from 'lucide-react';
import Image from 'next/image';

import { formatCount, formatNumber } from '@/lib/format';

type OpenPost = (post: Post, tile: HTMLElement) => void;

type PostsGridProps = {
  posts: readonly Post[];
  /** The user wants to see a post. Gets the button that was used. */
  onOpen: OpenPost;
};

/** Three square photos in a row, in the order given. A loop stands still here. */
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
 * because a caption can be long, and only the sign of a loop stands before them. Without a caption
 * the name says whose photo or loop it is.
 */
function PostTile({ post, onOpen }: { post: Post; onOpen: OpenPost }) {
  const likes = formatCount(post.likes, 'like', 'likes');
  const comments = formatCount(post.comments, 'comment', 'comments');
  const numbers = `${likes}, ${comments}`;
  const { animation, caption, user } = post;
  const name = caption
    ? `${animation ? 'AI-generated loop, ' : ''}${numbers}: ${caption}`
    : `${animation ? 'AI-generated loop' : 'Photo'} by ${user.name}, ${numbers}`;

  return (
    <button
      type="button"
      aria-haspopup="dialog"
      onClick={(event) => onOpen(post, event.currentTarget)}
      aria-label={name}
      className="group relative block aspect-square w-full cursor-pointer overflow-hidden rounded-sm bg-muted outline-none focus-visible:ring-3 focus-visible:ring-ring"
    >
      <Image
        src={animation?.poster ?? post.image}
        alt={caption || `${animation ? 'Loop' : 'Photo'} by ${user.name}`}
        fill
        sizes="(min-width: 896px) 277px, 33vw"
        className="object-cover"
      />
      {animation && (
        <span
          aria-hidden="true"
          className="absolute top-1.5 right-1.5 rounded-full bg-black/60 p-1 text-white"
        >
          <SparklesIcon className="size-3.5" />
        </span>
      )}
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

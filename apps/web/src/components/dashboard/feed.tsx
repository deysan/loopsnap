import { Card, CardContent } from '@/components/ui/card';
import type { Post } from '@/lib/dashboard/types';

import { PostCard } from './post-card';

type FeedProps = {
  posts: readonly Post[];
  /** When the posts were loaded; every post's age is measured from it. */
  now: Date;
  /** The signed-in user. */
  viewerId: string;
};

/** The list of posts in the main column, newest first as given, or what to do when it is empty. */
export function Feed({ posts, now, viewerId }: FeedProps) {
  if (posts.length === 0) {
    return (
      <Card>
        <CardContent>
          <p className="font-semibold">No posts yet</p>
          <p className="text-muted-foreground">
            Follow people to see their photos here, or share your first one.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {posts.map((post, index) => (
        <PostCard key={post.id} post={post} now={now} viewerId={viewerId} priority={index === 0} />
      ))}
    </div>
  );
}

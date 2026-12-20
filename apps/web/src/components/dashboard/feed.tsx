import { Card, CardContent } from '@/components/ui/card';
import type { Post } from '@/lib/dashboard/types';

import { PostCard } from './post-card';

type FeedProps = {
  posts: readonly Post[];
  /** The time of the request; every post's age is measured from it. */
  now: Date;
};

/** The list of posts in the main column, newest first as given. */
export function Feed({ posts, now }: FeedProps) {
  if (posts.length === 0) {
    return (
      <Card>
        <CardContent>
          <p className="text-muted-foreground">
            No posts yet. Posts from people you follow appear here.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {posts.map((post, index) => (
        <PostCard key={post.id} post={post} now={now} priority={index === 0} />
      ))}
    </div>
  );
}

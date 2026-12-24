import type { UserProfile } from '@repo/trpc/schemas';
import { BookmarkIcon, Grid3x3Icon } from 'lucide-react';

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

import { EmptyState } from './empty-state';
import { UserPosts } from './user-posts';

type ProfileTabsProps = {
  user: Pick<UserProfile, 'id' | 'name'>;
  /** The signed-in user. */
  viewerId: string;
};

/** Below the header of a profile: the user's posts, and the place for saved ones (T-12.2). */
export function ProfileTabs({ user, viewerId }: ProfileTabsProps) {
  return (
    <Tabs defaultValue="posts">
      <TabsList aria-label="Posts on this profile">
        <TabsTrigger value="posts">
          <Grid3x3Icon aria-hidden="true" />
          Posts
        </TabsTrigger>
        <TabsTrigger value="saved">
          <BookmarkIcon aria-hidden="true" />
          Saved
        </TabsTrigger>
      </TabsList>
      <TabsContent value="posts">
        <UserPosts user={user} viewerId={viewerId} />
      </TabsContent>
      <TabsContent value="saved">
        <EmptyState
          icon={BookmarkIcon}
          title="No saved posts"
          description="Saved photos will appear here."
        />
      </TabsContent>
    </Tabs>
  );
}

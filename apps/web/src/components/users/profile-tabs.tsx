import type { UserProfile } from '@repo/trpc/schemas';
import { BookmarkIcon, Grid3x3Icon } from 'lucide-react';

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

import { SavedPosts } from './saved-posts';
import { UserPosts } from './user-posts';

type ProfileTabsProps = {
  user: Pick<UserProfile, 'id' | 'name'>;
  /** The signed-in user. */
  viewerId: string;
};

/** Below the header of a profile: the user's posts and, only on one's own, the saved ones. */
export function ProfileTabs({ user, viewerId }: ProfileTabsProps) {
  const isOwn = user.id === viewerId;

  return (
    <Tabs defaultValue="posts">
      <TabsList aria-label="Posts on this profile">
        <TabsTrigger value="posts">
          <Grid3x3Icon aria-hidden="true" />
          Posts
        </TabsTrigger>
        {isOwn ? (
          <TabsTrigger value="saved">
            <BookmarkIcon aria-hidden="true" />
            Saved
          </TabsTrigger>
        ) : null}
      </TabsList>
      <TabsContent value="posts">
        <UserPosts user={user} viewerId={viewerId} />
      </TabsContent>
      {isOwn ? (
        <TabsContent value="saved">
          <SavedPosts viewerId={viewerId} />
        </TabsContent>
      ) : null}
    </Tabs>
  );
}

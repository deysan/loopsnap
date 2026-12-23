'use client';

import type { Me, Story, StoryGroup } from '@repo/trpc/schemas';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { useMe } from '@/components/avatar/use-me';
import { requestErrorMessage } from '@/lib/api-errors';
import { uploadImage } from '@/lib/photo/upload-image';
import { useTRPC, useTRPCClient } from '@/lib/trpc/client';

import { AddStoryDialog } from './add-story-dialog';

export const ADD_STORY_FAILED_MESSAGE = 'The story could not be shared. Please try again.';

/** Adding to the user's own story: upload the photo, then create the story with its key. */
export function AddStory({ user }: { user: Me }) {
  const me = useMe(user);
  const trpc = useTRPC();
  const client = useTRPCClient();
  const queryClient = useQueryClient();
  const list = trpc.stories.getStories.queryKey();
  // Both requests in one mutation, so an ended session is handled the same for either.
  const addStory = useMutation({
    mutationFn: async (photo: File) => {
      const { key } = await uploadImage(photo);
      return client.stories.create.mutate({ image: key });
    },
    onSuccess: async (story) => {
      // A request already on its way may have read the list before this story was stored.
      await queryClient.cancelQueries({ queryKey: list });
      queryClient.setQueryData(list, (groups) => groups && withOwnStory(groups, me, story));
    },
    // After a failure too: the story may have been stored and its answer lost.
    onSettled: () => void queryClient.invalidateQueries({ queryKey: list }),
  });

  async function share(photo: File): Promise<void> {
    try {
      await addStory.mutateAsync(photo);
    } catch (error) {
      throw new Error(requestErrorMessage(error, ADD_STORY_FAILED_MESSAGE), { cause: error });
    }
  }

  return <AddStoryDialog onShare={share} />;
}

/** The groups as the server would send them now: the user with the newest story comes first. */
function withOwnStory(groups: StoryGroup[], me: Me, story: Story): StoryGroup[] {
  const own = groups.find(({ userId }) => userId === me.id);
  // A refetch may have brought the story in already.
  const earlier = own?.stories.filter(({ id }) => id !== story.id) ?? [];
  return [
    { userId: me.id, username: me.name, avatar: me.image, stories: [...earlier, story] },
    ...groups.filter((group) => group !== own),
  ];
}

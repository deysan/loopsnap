'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';

import { LoadError } from '@/components/load-error';
import { isBadRequest, isNotFound, isUnauthorized } from '@/lib/api-errors';
import { HOME_PATH } from '@/lib/auth/routes';
import { useTRPC } from '@/lib/trpc/client';

import { ProfileHeader } from './profile-header';
import { ProfileTabs } from './profile-tabs';

type UserProfileProps = {
  /** Whose profile it is: the id from the address, so there may be no such user. */
  userId: string;
  /** The signed-in user. */
  viewerId: string;
};

/** A user's profile page: loads the profile and shows its loading, "not found" and error states. */
export function UserProfile({ userId, viewerId }: UserProfileProps) {
  const trpc = useTRPC();
  const { data, error, isFetching, refetch } = useQuery(
    trpc.users.getUserProfile.queryOptions({ userId }),
  );

  // Before the data: a user can disappear while their profile is open.
  // The id is all that is sent, so a refused request means that it cannot be anybody's.
  if (isNotFound(error) || isBadRequest(error)) return <UserNotFound />;
  // When only a later refresh fails, the profile already loaded stays on screen.
  if (data) {
    // A new user in the address starts with fresh tabs and without the last error.
    return (
      <div key={data.id} className="space-y-8">
        <ProfileHeader profile={data} isOwn={data.id === viewerId} />
        <ProfileTabs user={data} viewerId={viewerId} />
      </div>
    );
  }
  // After a 401 the provider is already on its way to the sign-in page.
  if (!error || isUnauthorized(error)) return <ProfileSkeleton />;

  return (
    <LoadError
      message="Could not load this profile."
      isRetrying={isFetching}
      onRetry={() => void refetch()}
    />
  );
}

function UserNotFound() {
  return (
    <div className="space-y-2 py-16 text-center">
      <h1 className="text-2xl font-semibold">User not found</h1>
      <p className="text-muted-foreground">This profile does not exist.</p>
      <Link href={HOME_PATH} className="inline-block underline underline-offset-4">
        Back to home
      </Link>
    </div>
  );
}

function ProfileSkeleton() {
  return (
    <div role="status">
      <span className="sr-only">Loading profile…</span>
      <div aria-hidden className="flex flex-col gap-6 motion-safe:animate-pulse sm:flex-row">
        <div className="size-28 rounded-full bg-muted" />
        <div className="space-y-4 py-2">
          <div className="h-7 w-48 rounded bg-muted" />
          <div className="h-4 w-64 rounded bg-muted" />
        </div>
      </div>
    </div>
  );
}

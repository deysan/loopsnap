'use client';

import type { UserProfile } from '@repo/trpc/schemas';
import { GlobeIcon } from 'lucide-react';

import { UserAvatar } from '@/components/dashboard/user-avatar';
import { formatCount } from '@/lib/format';

import { EditProfile } from './edit-profile';
import { FollowButton, FollowError } from './follow-button';
import { FollowListDialog } from './follow-list-dialog';
import { useFollow } from './use-follow';

const AVATAR_SIZE = 112;

type ProfileHeaderProps = {
  profile: UserProfile;
  /** The signed-in user. */
  viewerId: string;
};

/** The top of a profile: picture, name, "Follow" or "Edit profile", the numbers, bio and website. */
export function ProfileHeader({ profile, viewerId }: ProfileHeaderProps) {
  // Nobody can follow themselves.
  const isOwn = profile.id === viewerId;
  const { setFollowing, isPending, error } = useFollow(profile.id);

  return (
    <header className="flex flex-col gap-6 sm:flex-row sm:items-center">
      <UserAvatar user={profile} size={AVATAR_SIZE} eager />
      <div className="min-w-0 flex-1 space-y-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {/* A name can be one long word. */}
          <h1 className="min-w-0 text-2xl wrap-anywhere">{profile.name}</h1>
          {isOwn ? (
            <EditProfile profile={profile} />
          ) : (
            <FollowButton
              isFollowing={profile.isFollowing}
              isPending={isPending}
              onToggle={() => setFollowing(!profile.isFollowing)}
            />
          )}
        </div>

        <FollowError error={error} />

        <ul className="flex flex-wrap gap-x-8 gap-y-1 text-sm font-semibold">
          <li>{formatCount(profile.postCount, 'post', 'posts')}</li>
          <li>
            <FollowListDialog
              kind="followers"
              count={profile.followerCount}
              userId={profile.id}
              viewerId={viewerId}
            />
          </li>
          <li>
            <FollowListDialog
              kind="following"
              count={profile.followingCount}
              userId={profile.id}
              viewerId={viewerId}
            />
          </li>
        </ul>

        {profile.bio && <p className="text-sm wrap-anywhere whitespace-pre-wrap">{profile.bio}</p>}
        {profile.website && (
          <a
            href={profile.website}
            target="_blank"
            rel="noopener noreferrer"
            className="flex w-fit items-center gap-1.5 text-sm underline-offset-4 hover:underline"
          >
            <GlobeIcon aria-hidden="true" className="size-4 shrink-0" />
            <span className="min-w-0 wrap-anywhere">{profile.website}</span>
          </a>
        )}
      </div>
    </header>
  );
}

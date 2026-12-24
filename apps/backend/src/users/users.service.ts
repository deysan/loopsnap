import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { FollowOutput, PublicUser } from '@repo/trpc/schemas';
import { and, desc, eq } from 'drizzle-orm';

import { avatarUrl } from '../auth/avatar.js';
import { DATABASE, type Database } from '../database/database.tokens.js';
import { violatesForeignKey } from '../database/foreign-key-violation.js';
import { STORAGE_PROVIDER, type StorageProvider } from '../storage/storage.provider.js';
import type { TrpcUser } from '../trpc/app-context.js';
import { follow } from './users.schema.js';

export const UNKNOWN_USER = 'This user does not exist';
export const SELF_FOLLOW = 'You cannot follow yourself';
export const ALREADY_FOLLOWING = 'You already follow this user';
export const NOT_FOLLOWING = 'You do not follow this user';

/** The columns of a user that a list may load. */
const PUBLIC_COLUMNS = { id: true, name: true, image: true } as const;

@Injectable()
export class UsersService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
  ) {}

  /**
   * `followerId` starts to follow `userId`.
   *
   * Inserts without looking first: the primary key decides, so of several requests at once exactly
   * one succeeds.
   *
   * @throws BadRequestException (400) when both are the same user.
   * @throws NotFoundException (404) when there is no such user.
   * @throws ConflictException (409) when they already follow the user.
   */
  async follow(followerId: string, userId: string): Promise<FollowOutput> {
    if (followerId === userId) throw new BadRequestException(SELF_FOLLOW);

    const added = await this.db
      .insert(follow)
      .values({ followerId, followingId: userId })
      .onConflictDoNothing({ target: [follow.followerId, follow.followingId] })
      .returning({ followingId: follow.followingId })
      .catch((error: unknown) => {
        throw violatesForeignKey(error, 'follow_following_id_user_id_fk')
          ? new NotFoundException(UNKNOWN_USER)
          : error;
      });
    if (added.length === 0) throw new ConflictException(ALREADY_FOLLOWING);

    return { isFollowing: true };
  }

  /**
   * `followerId` stops following `userId`.
   *
   * @throws NotFoundException (404) when they do not follow the user, or there is no such user.
   */
  async unfollow(followerId: string, userId: string): Promise<FollowOutput> {
    const deleted = await this.db
      .delete(follow)
      .where(and(eq(follow.followerId, followerId), eq(follow.followingId, userId)))
      .returning({ followingId: follow.followingId });
    if (deleted.length === 0) throw new NotFoundException(NOT_FOLLOWING);

    return { isFollowing: false };
  }

  /** The users who follow the user, the newest follow first; none when there is no such user. */
  async getFollowers(userId: string): Promise<PublicUser[]> {
    const rows = await this.db.query.follow.findMany({
      columns: {},
      where: eq(follow.followingId, userId),
      orderBy: [desc(follow.createdAt), desc(follow.followerId)],
      with: { follower: { columns: PUBLIC_COLUMNS } },
    });
    return rows.map((row) => this.toPublicUser(row.follower));
  }

  /** The users whom the user follows, the newest follow first; none when there is no such user. */
  async getFollowing(userId: string): Promise<PublicUser[]> {
    const rows = await this.db.query.follow.findMany({
      columns: {},
      where: eq(follow.followerId, userId),
      orderBy: [desc(follow.createdAt), desc(follow.followingId)],
      with: { following: { columns: PUBLIC_COLUMNS } },
    });
    return rows.map((row) => this.toPublicUser(row.following));
  }

  private toPublicUser({ id, name, image }: TrpcUser): PublicUser {
    return { id, name, image: avatarUrl(image, this.storage) };
  }
}

import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  FollowListInput,
  FollowOutput,
  ListedUser,
  UpdateProfileInput,
  UserPage,
  UserProfile,
} from '@repo/trpc/schemas';
import { and, desc, eq, exists, ne, notExists, sql } from 'drizzle-orm';

import { user } from '../auth/auth.schema.js';
import { avatarUrl } from '../auth/avatar.js';
import { DATABASE, type Database } from '../database/database.tokens.js';
import { violatesForeignKey } from '../database/foreign-key-violation.js';
import { afterCursor, cursorOf, PAGE_ROWS, toPage, type Keyset } from '../database/keyset.js';
import { post } from '../posts/posts.schema.js';
import { STORAGE_PROVIDER, type StorageProvider } from '../storage/storage.provider.js';
import { follow } from './users.schema.js';

/** Most users `getSuggestedUsers` returns. */
export const SUGGESTIONS_LIMIT = 5;

export const UNKNOWN_USER = 'This user does not exist';
export const SELF_FOLLOW = 'You cannot follow yourself';
export const ALREADY_FOLLOWING = 'You already follow this user';
export const NOT_FOLLOWING = 'You do not follow this user';

/** The newest follow first, with the id of the listed user as tiebreaker. */
const FOLLOWERS: Keyset = { time: follow.createdAt, id: follow.followerId };
const FOLLOWING: Keyset = { time: follow.createdAt, id: follow.followingId };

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

  /** A page of the users who follow the user; none when there is no such user. */
  async getFollowers({ userId, cursor }: FollowListInput, readerId: string): Promise<UserPage> {
    const rows = await this.db
      .select({ cursor: cursorOf(FOLLOWERS), listed: this.listedUser(readerId) })
      .from(follow)
      .innerJoin(user, eq(user.id, follow.followerId))
      .where(and(eq(follow.followingId, userId), afterCursor(FOLLOWERS, cursor)))
      .orderBy(desc(FOLLOWERS.time), desc(FOLLOWERS.id))
      .limit(PAGE_ROWS);
    return toPage(rows, ({ listed }) => this.withPicture(listed));
  }

  /** A page of the users whom the user follows; none when there is no such user. */
  async getFollowing({ userId, cursor }: FollowListInput, readerId: string): Promise<UserPage> {
    const rows = await this.db
      .select({ cursor: cursorOf(FOLLOWING), listed: this.listedUser(readerId) })
      .from(follow)
      .innerJoin(user, eq(user.id, follow.followingId))
      .where(and(eq(follow.followerId, userId), afterCursor(FOLLOWING, cursor)))
      .orderBy(desc(FOLLOWING.time), desc(FOLLOWING.id))
      .limit(PAGE_ROWS);
    return toPage(rows, ({ listed }) => this.withPicture(listed));
  }

  /**
   * Users whom the reader may want to follow: not themselves, and nobody they follow already. Those
   * with the most followers come first, then the newest accounts.
   */
  async getSuggestedUsers(readerId: string): Promise<ListedUser[]> {
    const rows = await this.db
      .select(this.listedUser(readerId))
      .from(user)
      .where(and(ne(user.id, readerId), notExists(this.ownFollow(readerId))))
      .orderBy(
        desc(this.db.$count(follow, eq(follow.followingId, user.id))),
        desc(user.createdAt),
        desc(user.id),
      )
      .limit(SUGGESTIONS_LIMIT);
    return rows.map((row) => this.withPicture(row));
  }

  /**
   * The user's profile as `readerId` sees it.
   *
   * Each number has a subquery of its own. Joining posts and follows instead would multiply their
   * rows: 2 posts and 3 followers would count as 6 of each.
   *
   * @throws NotFoundException (404) when there is no such user.
   */
  async getUserProfile(userId: string, readerId: string): Promise<UserProfile> {
    const [row] = await this.db
      .select({
        ...this.listedUser(readerId),
        website: user.website,
        postCount: this.db.$count(post, eq(post.userId, user.id)),
        followerCount: this.db.$count(follow, eq(follow.followingId, user.id)),
        followingCount: this.db.$count(follow, eq(follow.followerId, user.id)),
      })
      .from(user)
      .where(eq(user.id, userId));
    if (!row) throw new NotFoundException(UNKNOWN_USER);

    return this.withPicture(row);
  }

  /**
   * Changes what the user wrote about themselves; what is left out stays as it is.
   *
   * @throws NotFoundException (404) when there is no such user.
   */
  async updateProfile(userId: string, change: UpdateProfileInput): Promise<UserProfile> {
    const { name, bio, website } = change;
    await this.db
      .update(user)
      .set({
        // Drizzle skips what is undefined. An empty text means none.
        name,
        bio: bio === '' ? null : bio,
        website: website === '' ? null : website,
        // Written out, because an update without any value is an error.
        updatedAt: new Date(),
      })
      .where(eq(user.id, userId));
    return this.getUserProfile(userId, userId);
  }

  /** What a query about `user` selects for a list. Field by field: the row also holds the email. */
  private listedUser(readerId: string) {
    return {
      id: user.id,
      name: user.name,
      image: user.image,
      bio: user.bio,
      isFollowing: sql<boolean>`${exists(this.ownFollow(readerId))}`,
    };
  }

  /** The follow of a query's `user` by the reader, if there is one. */
  private ownFollow(readerId: string) {
    return this.db
      .select({ followingId: follow.followingId })
      .from(follow)
      .where(and(eq(follow.followerId, readerId), eq(follow.followingId, user.id)));
  }

  /** The database keeps the storage key of the picture, the API answers with its address. */
  private withPicture<Row extends { image: string | null }>(row: Row): Row {
    return { ...row, image: avatarUrl(row.image, this.storage) };
  }
}

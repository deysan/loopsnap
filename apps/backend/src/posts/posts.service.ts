import {
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import type { CreatePostInput, LikePostOutput, Post } from '@repo/trpc/schemas';
import { and, desc, eq, exists, inArray, sql } from 'drizzle-orm';

import { user } from '../auth/auth.schema.js';
import { comment } from '../comments/comments.schema.js';
import { DATABASE, type Database } from '../database/database.tokens.js';
import { violatesForeignKey } from '../database/foreign-key-violation.js';
import { STORAGE_PROVIDER, type StorageProvider } from '../storage/storage.provider.js';
import type { TrpcUser } from '../trpc/app-context.js';
import { requireOwnUpload } from '../uploads/upload-ownership.js';
import { followedAndSelf } from '../users/followed-users.js';
import { toPost } from './post.mapper.js';
import { like, post } from './posts.schema.js';

/** Most posts `findAll` returns, until the feed is paginated (T-12.3). */
export const FEED_LIMIT = 50;

export const UNKNOWN_POST = 'This post no longer exists';

@Injectable()
export class PostsService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
  ) {}

  /**
   * Stores a post by `author` and returns it as the API shows it.
   *
   * @throws BadRequestException (400; `BAD_REQUEST` through tRPC, ADR 0005) when `author` did
   *   not upload `input.image`: nobody can post another user's file or a made-up key.
   */
  async create(author: TrpcUser, input: CreatePostInput): Promise<Post> {
    // The uploader may use one key in several posts on purpose (T-6.4 review, finding 2): file
    // cleanup must count references.
    const [row] = await this.db.transaction(async (tx) => {
      await requireOwnUpload(tx, author.id, input.image);
      return tx
        .insert(post)
        .values({ userId: author.id, image: input.image, caption: input.caption })
        .returning();
    });

    if (!row) throw new InternalServerErrorException('The post was not stored');

    return toPost(row, author, { likes: 0, isLiked: false, comments: 0 }, this.storage);
  }

  /**
   * The feed of `readerId`: the newest `FEED_LIMIT` posts of the users they follow and their own,
   * each with its author's public fields, its number of comments and likes, and whether one of the
   * likes is the reader's.
   *
   * @param authorId the posts of this user instead, followed or not; none when there is no such
   *   user.
   */
  async findAll(readerId: string, authorId?: string): Promise<Post[]> {
    const ownLike = this.db
      .select({ id: like.id })
      .from(like)
      .where(and(eq(like.postId, post.id), eq(like.userId, readerId)));

    // Not a relational query: its `extras` cannot refer to another table in Drizzle 0.45.
    const rows = await this.db
      .select({
        post,
        author: { id: user.id, name: user.name, image: user.image },
        likes: this.db.$count(like, eq(like.postId, post.id)),
        isLiked: sql<boolean>`${exists(ownLike)}`,
        comments: this.db.$count(comment, eq(comment.postId, post.id)),
      })
      .from(post)
      .innerJoin(user, eq(user.id, post.userId))
      .where(
        authorId === undefined
          ? inArray(post.userId, followedAndSelf(this.db, readerId))
          : eq(post.userId, authorId),
      )
      .orderBy(desc(post.createdAt), desc(post.id))
      .limit(FEED_LIMIT);

    return rows.map(({ post: row, author, ...activity }) =>
      toPost(row, author, activity, this.storage),
    );
  }

  /**
   * Likes the post for the user, or takes their like back if they already like it.
   *
   * Inserts first and lets the unique constraint tell whether the like existed. Looking first
   * would let two clicks at once both find nothing and both insert.
   *
   * @throws NotFoundException (404) when there is no such post.
   */
  async likePost(userId: string, postId: string): Promise<LikePostOutput> {
    const added = await this.db
      .insert(like)
      .values({ userId, postId })
      .onConflictDoNothing({ target: [like.userId, like.postId] })
      .returning({ id: like.id })
      .catch((error: unknown) => {
        throw violatesForeignKey(error, 'like_post_id_post_id_fk')
          ? new NotFoundException(UNKNOWN_POST)
          : error;
      });
    if (added.length > 0) return { isLiked: true };

    await this.db.delete(like).where(and(eq(like.userId, userId), eq(like.postId, postId)));
    return { isLiked: false };
  }
}

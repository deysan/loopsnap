import {
  BadRequestException,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import type {
  CreatePostInput,
  FindPostsInput,
  LikePostOutput,
  Post,
  PostPage,
  SavePostOutput,
} from '@repo/trpc/schemas';
import { and, desc, eq, exists, inArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import { user } from '../auth/auth.schema.js';
import { comment } from '../comments/comments.schema.js';
import { DATABASE, type Database } from '../database/database.tokens.js';
import { violatesForeignKey } from '../database/foreign-key-violation.js';
import { afterCursor, cursorOf, PAGE_ROWS, toPage, type Keyset } from '../database/keyset.js';
import { STORAGE_PROVIDER, type StorageProvider } from '../storage/storage.provider.js';
import type { TrpcUser } from '../trpc/app-context.js';
import { requireOwnUpload } from '../uploads/upload-ownership.js';
import { followedAndSelf } from '../users/followed-users.js';
import { toPost, type PostActivity } from './post.mapper.js';
import { like, post, savedPost, type Post as PostRow } from './posts.schema.js';

const NEWEST: Keyset = { time: post.createdAt, id: post.id };
const LAST_SAVED: Keyset = { time: savedPost.createdAt, id: savedPost.id };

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
    const { image, caption } = input;
    if (image === undefined) throw new BadRequestException('Loops cannot be shared yet');
    // The uploader may use one key in several posts on purpose (T-6.4 review, finding 2): file
    // cleanup must count references.
    const [row] = await this.db.transaction(async (tx) => {
      await requireOwnUpload(tx, author.id, image);
      return tx.insert(post).values({ userId: author.id, image, caption }).returning();
    });

    if (!row) throw new InternalServerErrorException('The post was not stored');

    return toPost(
      row,
      author,
      { likes: 0, isLiked: false, isSaved: false, comments: 0 },
      this.storage,
    );
  }

  /**
   * The feed of `readerId`: a page of the newest posts of the users they follow and their own, each
   * with its author's public fields, its number of comments and likes, and whether the reader likes
   * it and has saved it.
   *
   * @param input `userId`: the posts of this user instead, followed or not; none when there is no such
   *   user.
   */
  async findAll(readerId: string, input: FindPostsInput = {}): Promise<PostPage> {
    const { userId: authorId, cursor } = input;
    const rows = await this.selectPosts(readerId, NEWEST)
      .where(
        and(
          authorId === undefined
            ? inArray(post.userId, followedAndSelf(this.db, readerId))
            : eq(post.userId, authorId),
          afterCursor(NEWEST, cursor),
        ),
      )
      .orderBy(desc(NEWEST.time), desc(NEWEST.id))
      .limit(PAGE_ROWS);

    return toPage(rows, (row) => this.toPost(row));
  }

  /** A page of the posts that `readerId` saved, whoever wrote them, the one saved last first. */
  async getSavedPosts(readerId: string, cursor?: string): Promise<PostPage> {
    const rows = await this.selectPosts(readerId, LAST_SAVED)
      .innerJoin(savedPost, and(eq(savedPost.postId, post.id), eq(savedPost.userId, readerId)))
      .where(afterCursor(LAST_SAVED, cursor))
      .orderBy(desc(LAST_SAVED.time), desc(LAST_SAVED.id))
      .limit(PAGE_ROWS);

    return toPage(rows, (row) => this.toPost(row));
  }

  /**
   * Likes the post for the user, or takes their like back if they already like it.
   *
   * @throws NotFoundException (404) when there is no such post.
   */
  async likePost(userId: string, postId: string): Promise<LikePostOutput> {
    const isLiked = await toggle(
      this.db
        .insert(like)
        .values({ userId, postId })
        .onConflictDoNothing({ target: [like.userId, like.postId] })
        .returning({ id: like.id }),
      this.db.delete(like).where(and(eq(like.userId, userId), eq(like.postId, postId))),
      'like_post_id_post_id_fk',
    );
    return { isLiked };
  }

  /**
   * Saves the post for the user, or takes it out if they have already saved it.
   *
   * @throws NotFoundException (404) when there is no such post.
   */
  async savePost(userId: string, postId: string): Promise<SavePostOutput> {
    const isSaved = await toggle(
      this.db
        .insert(savedPost)
        .values({ userId, postId })
        .onConflictDoNothing({ target: [savedPost.userId, savedPost.postId] })
        .returning({ id: savedPost.id }),
      this.db
        .delete(savedPost)
        .where(and(eq(savedPost.userId, userId), eq(savedPost.postId, postId))),
      'saved_post_post_id_post_id_fk',
    );
    return { isSaved };
  }

  /** Posts with their author and what `readerId` sees of them. The caller filters and sorts. */
  private selectPosts(readerId: string, order: Keyset) {
    const ownLike = this.db
      .select({ id: like.id })
      .from(like)
      .where(and(eq(like.postId, post.id), eq(like.userId, readerId)));
    // `exists`, so that a list never loads the saved posts themselves. The alias keeps it apart
    // from the `saved_post` that `getSavedPosts` joins.
    const own = alias(savedPost, 'own_save');
    const ownSave = this.db
      .select({ id: own.id })
      .from(own)
      .where(and(eq(own.postId, post.id), eq(own.userId, readerId)));

    // Not a relational query: its `extras` cannot refer to another table in Drizzle 0.45.
    return this.db
      .select({
        cursor: cursorOf(order),
        post,
        author: { id: user.id, name: user.name, image: user.image },
        likes: this.db.$count(like, eq(like.postId, post.id)),
        isLiked: sql<boolean>`${exists(ownLike)}`,
        isSaved: sql<boolean>`${exists(ownSave)}`,
        comments: this.db.$count(comment, eq(comment.postId, post.id)),
      })
      .from(post)
      .innerJoin(user, eq(user.id, post.userId))
      .$dynamic();
  }

  private toPost({ post: row, author, ...activity }: PostWithActivity): Post {
    return toPost(row, author, activity, this.storage);
  }
}

type PostWithActivity = PostActivity & { post: PostRow; author: TrpcUser };

/**
 * Adds a user's row for a post, or deletes it when it is there already.
 *
 * Inserts first and lets the unique constraint tell whether the row existed. Looking first would
 * let two clicks at once both find nothing and both insert.
 *
 * @param insert returns nothing when the row exists. Like `remove`, it runs when it is awaited.
 * @param postKey the foreign key that an unknown post violates.
 * @returns whether the row is there now.
 */
async function toggle(
  insert: PromiseLike<unknown[]>,
  remove: PromiseLike<unknown>,
  postKey: string,
): Promise<boolean> {
  let added: unknown[];
  try {
    added = await insert;
  } catch (error) {
    throw violatesForeignKey(error, postKey) ? new NotFoundException(UNKNOWN_POST) : error;
  }
  if (added.length > 0) return true;

  await remove;
  return false;
}

import {
  BadRequestException,
  ForbiddenException,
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
  ReportPostInput,
  ReportPostOutput,
  SavePostOutput,
} from '@repo/trpc/schemas';
import { and, desc, eq, exists, inArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import type { LoopKeys } from '../animations/animation.mapper.js';
import { animation } from '../animations/animations.schema.js';
import { closeAsShared } from '../animations/share-loop.js';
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
import { like, post, postReport, savedPost, type Post as PostRow } from './posts.schema.js';

const NEWEST: Keyset = { time: post.createdAt, id: post.id };
const LAST_SAVED: Keyset = { time: savedPost.createdAt, id: savedPost.id };

export const UNKNOWN_POST = 'This post no longer exists';
export const OWN_POST = 'You cannot report your own post';
export const NOT_A_LOOP = 'Only a loop can be reported';

@Injectable()
export class PostsService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
  ) {}

  /**
   * Stores a post by `author` and returns it as the API shows it. It shows a photo, or a finished loop
   * of the author, which is closed as shared.
   *
   * @throws BadRequestException (400; `BAD_REQUEST` through tRPC, ADR 0005) when `author` did
   *   not upload `input.image`: nobody can post another user's file or a made-up key.
   * @throws NotFoundException (404) and ConflictException (409) as `closeAsShared`.
   */
  async create(author: TrpcUser, input: CreatePostInput): Promise<Post> {
    const { image, animationId, caption } = input;
    // The uploader may use one key in several posts on purpose (T-6.4 review, finding 2): file
    // cleanup must count references.
    const { row, loop } = await this.db.transaction(async (tx) => {
      if (animationId !== undefined) {
        const shared = await closeAsShared(tx, author.id, animationId, new Date());
        const [stored] = await tx
          .insert(post)
          .values({
            userId: author.id,
            image: shared.sourceImage,
            caption,
            mediaType: 'animation',
            animationId,
          })
          .returning();
        return { row: stored, loop: shared };
      }
      await requireOwnUpload(tx, author.id, image);
      const [stored] = await tx
        .insert(post)
        .values({ userId: author.id, image, caption })
        .returning();
      return { row: stored, loop: null };
    });

    if (!row) throw new InternalServerErrorException('The post was not stored');

    return toPost(
      row,
      author,
      { likes: 0, isLiked: false, isSaved: false, comments: 0 },
      loop,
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

  /**
   * Stores that the user reports a loop. It hides nothing, and nobody is told. A second time changes
   * nothing, so the first reason stays.
   *
   * @throws NotFoundException (404) when there is no such post.
   * @throws ForbiddenException (403) when it is the user's own post.
   * @throws BadRequestException (400) when it is a photo.
   */
  async reportPost(userId: string, { postId, reason }: ReportPostInput): Promise<ReportPostOutput> {
    const [reported] = await this.db
      .select({ authorId: post.userId, mediaType: post.mediaType })
      .from(post)
      .where(eq(post.id, postId));
    if (!reported) throw new NotFoundException(UNKNOWN_POST);
    if (reported.authorId === userId) throw new ForbiddenException(OWN_POST);
    if (reported.mediaType !== 'animation') throw new BadRequestException(NOT_A_LOOP);

    try {
      const added = await this.db
        .insert(postReport)
        .values({ userId, postId, reason })
        .onConflictDoNothing({ target: [postReport.userId, postReport.postId] })
        .returning({ id: postReport.id });
      return { wasReported: added.length === 0 };
    } catch (error) {
      // Deleted since the first query.
      throw violatesForeignKey(error, 'post_report_post_id_post_id_fk')
        ? new NotFoundException(UNKNOWN_POST)
        : error;
    }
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
        // Only the keys: a prompt is private, so no query of posts ever loads it.
        loop: {
          mp4Key: animation.mp4Key,
          gifKey: animation.gifKey,
          posterKey: animation.posterKey,
        },
        likes: this.db.$count(like, eq(like.postId, post.id)),
        isLiked: sql<boolean>`${exists(ownLike)}`,
        isSaved: sql<boolean>`${exists(ownSave)}`,
        comments: this.db.$count(comment, eq(comment.postId, post.id)),
      })
      .from(post)
      .innerJoin(user, eq(user.id, post.userId))
      .leftJoin(animation, eq(animation.id, post.animationId))
      .$dynamic();
  }

  private toPost({ post: row, author, loop, ...activity }: StoredPost): Post {
    return toPost(row, author, activity, loop, this.storage);
  }
}

type StoredPost = PostActivity & { post: PostRow; author: TrpcUser; loop: LoopKeys | null };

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

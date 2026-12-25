import {
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import type {
  Comment,
  CommentPage,
  CreateCommentInput,
  CreateCommentOutput,
  DeleteCommentOutput,
  FindCommentsInput,
} from '@repo/trpc/schemas';
import { and, desc, eq } from 'drizzle-orm';

import { user } from '../auth/auth.schema.js';
import { avatarUrl } from '../auth/avatar.js';
import { DATABASE, type Database } from '../database/database.tokens.js';
import { violatesForeignKey } from '../database/foreign-key-violation.js';
import { afterCursor, cursorOf, PAGE_ROWS, toPage, type Keyset } from '../database/keyset.js';
import { UNKNOWN_POST } from '../posts/posts.service.js';
import { STORAGE_PROVIDER, type StorageProvider } from '../storage/storage.provider.js';
import type { TrpcUser } from '../trpc/app-context.js';
import { comment, type Comment as CommentRow } from './comments.schema.js';

export const UNKNOWN_COMMENT = 'There is no such comment of yours';

const NEWEST: Keyset = { time: comment.createdAt, id: comment.id };

@Injectable()
export class CommentsService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
  ) {}

  /**
   * Stores a comment by `author` and returns it as the API shows it, with the post's new count.
   *
   * @throws NotFoundException (404) when there is no such post.
   */
  async create(
    author: TrpcUser,
    { postId, text }: CreateCommentInput,
  ): Promise<CreateCommentOutput> {
    const [row] = await this.db
      .insert(comment)
      .values({ userId: author.id, postId, text })
      .returning()
      .catch((error: unknown) => {
        throw violatesForeignKey(error, 'comment_post_id_post_id_fk')
          ? new NotFoundException(UNKNOWN_POST)
          : error;
      });

    if (!row) throw new InternalServerErrorException('The comment was not stored');

    return { ...this.toComment(row, author), commentCount: await this.countOf(postId) };
  }

  /**
   * A page of a post's comments; none when there is no such post. The first page has the newest
   * ones and the next page those before them. Inside a page the oldest comes first, as they are read.
   */
  async findByPostId({ postId, cursor }: FindCommentsInput): Promise<CommentPage> {
    const rows = await this.db
      .select({
        cursor: cursorOf(NEWEST),
        comment,
        author: { id: user.id, name: user.name, image: user.image },
      })
      .from(comment)
      .innerJoin(user, eq(user.id, comment.userId))
      .where(and(eq(comment.postId, postId), afterCursor(NEWEST, cursor)))
      .orderBy(desc(NEWEST.time), desc(NEWEST.id))
      .limit(PAGE_ROWS);

    const page = toPage(rows, (row) => this.toComment(row.comment, row.author));
    return { ...page, items: page.items.toReversed() };
  }

  /**
   * Deletes a comment of the user and tells how many the post has left.
   *
   * @throws NotFoundException (404) when there is no such comment, or it is someone else's.
   */
  async delete(userId: string, commentId: string): Promise<DeleteCommentOutput> {
    const [deleted] = await this.db
      .delete(comment)
      .where(and(eq(comment.id, commentId), eq(comment.userId, userId)))
      .returning({ postId: comment.postId });
    if (!deleted) throw new NotFoundException(UNKNOWN_COMMENT);

    return { commentId, commentCount: await this.countOf(deleted.postId) };
  }

  private async countOf(postId: string): Promise<number> {
    return this.db.$count(comment, eq(comment.postId, postId));
  }

  private toComment(row: CommentRow, author: TrpcUser): Comment {
    return {
      id: row.id,
      text: row.text,
      user: {
        id: author.id,
        username: author.name,
        avatar: avatarUrl(author.image, this.storage),
      },
      createdAt: row.createdAt.toISOString(),
    };
  }
}

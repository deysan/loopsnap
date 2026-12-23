import {
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import type { Comment, CreateCommentInput, DeleteCommentOutput } from '@repo/trpc/schemas';
import { and, asc, eq } from 'drizzle-orm';

import { avatarUrl } from '../auth/avatar.js';
import { DATABASE, type Database } from '../database/database.tokens.js';
import { violatesForeignKey } from '../database/foreign-key-violation.js';
import { UNKNOWN_POST } from '../posts/posts.service.js';
import { STORAGE_PROVIDER, type StorageProvider } from '../storage/storage.provider.js';
import type { TrpcUser } from '../trpc/app-context.js';
import { comment, type Comment as CommentRow } from './comments.schema.js';

export const UNKNOWN_COMMENT = 'There is no such comment of yours';

@Injectable()
export class CommentsService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
  ) {}

  /**
   * Stores a comment by `author` and returns it as the API shows it.
   *
   * @throws NotFoundException (404) when there is no such post.
   */
  async create(author: TrpcUser, { postId, text }: CreateCommentInput): Promise<Comment> {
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

    return this.toComment(row, author);
  }

  /** The comments of a post, oldest first; none when there is no such post. */
  async findByPostId(postId: string): Promise<Comment[]> {
    const rows = await this.db.query.comment.findMany({
      where: eq(comment.postId, postId),
      orderBy: [asc(comment.createdAt), asc(comment.id)],
      with: { user: { columns: { id: true, name: true, image: true } } },
    });

    return rows.map((row) => this.toComment(row, row.user));
  }

  /**
   * Deletes a comment of the user.
   *
   * @throws NotFoundException (404) when there is no such comment, or it is someone else's.
   */
  async delete(userId: string, commentId: string): Promise<DeleteCommentOutput> {
    const deleted = await this.db
      .delete(comment)
      .where(and(eq(comment.id, commentId), eq(comment.userId, userId)))
      .returning({ id: comment.id });
    if (deleted.length === 0) throw new NotFoundException(UNKNOWN_COMMENT);

    return { commentId };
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

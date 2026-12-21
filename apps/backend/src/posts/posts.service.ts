import {
  BadRequestException,
  Inject,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import type { CreatePostInput, Post } from '@repo/trpc/schemas';
import { and, desc, eq } from 'drizzle-orm';

import { DATABASE, type Database } from '../database/database.tokens.js';
import { STORAGE_PROVIDER, type StorageProvider } from '../storage/storage.provider.js';
import type { TrpcUser } from '../trpc/app-context.js';
import { upload } from '../uploads/uploads.schema.js';
import { toPost } from './post.mapper.js';
import { post } from './posts.schema.js';

/** Most posts `findAll` returns, until the feed is paginated (T-12.3). */
export const FEED_LIMIT = 50;

export const UNKNOWN_IMAGE = 'Unknown image: upload it first';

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
    // A separate read is safe: an upload record disappears only with its user, and then the
    // insert below fails on the post's foreign key anyway. The uploader may use one key in
    // several posts on purpose (T-6.4 review, finding 2): file cleanup must count references.
    const owned = await this.db.query.upload.findFirst({
      columns: { key: true },
      where: and(eq(upload.key, input.image), eq(upload.userId, author.id)),
    });
    if (owned === undefined) throw new BadRequestException(UNKNOWN_IMAGE);

    const [row] = await this.db
      .insert(post)
      .values({ userId: author.id, image: input.image, caption: input.caption })
      .returning();

    if (!row) throw new InternalServerErrorException('The post was not stored');

    return toPost(row, author, this.storage.publicUrl(row.image));
  }

  /** The feed: the newest `FEED_LIMIT` posts, each with its author's public fields. */
  async findAll(): Promise<Post[]> {
    const rows = await this.db.query.post.findMany({
      with: {
        user: {
          columns: { id: true, name: true, image: true },
        },
      },
      orderBy: [desc(post.createdAt), desc(post.id)],
      limit: FEED_LIMIT,
    });

    return rows.map((row) => toPost(row, row.user, this.storage.publicUrl(row.image)));
  }
}

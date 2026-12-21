import { Inject, Injectable, InternalServerErrorException } from '@nestjs/common';
import type { CreatePostInput, Post } from '@repo/trpc/schemas';
import { desc } from 'drizzle-orm';

import { DATABASE, type Database } from '../database/database.tokens.js';
import type { TrpcUser } from '../trpc/app-context.js';
import { toPost } from './post.mapper.js';
import { post } from './posts.schema.js';

/** Most posts `findAll` returns, until the feed is paginated (T-12.3). */
export const FEED_LIMIT = 50;

@Injectable()
export class PostsService {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /** Stores a post by `author` and returns it as the API shows it. */
  async create(author: TrpcUser, input: CreatePostInput): Promise<Post> {
    const [row] = await this.db
      .insert(post)
      .values({ userId: author.id, image: input.image, caption: input.caption })
      .returning();

    if (!row) throw new InternalServerErrorException('The post was not stored');

    return toPost(row, author);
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

    return rows.map((row) => toPost(row, row.user));
  }
}

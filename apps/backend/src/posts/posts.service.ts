import { Inject, Injectable, NotImplementedException } from '@nestjs/common';
import type { CreatePostInput, Post } from '@repo/trpc/schemas';

import { DATABASE, type Database } from '../database/database.tokens.js';
import type { TrpcUser } from '../trpc/app-context.js';

/** Most posts `findAll` returns, until the feed is paginated (T-12.3). */
export const FEED_LIMIT = 50;

@Injectable()
export class PostsService {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /** Stores a post by `author` and returns it as the API shows it. */
  create(author: TrpcUser, input: CreatePostInput): Promise<Post> {
    // TODO(human): insert into `post` (author's id, image key, caption) with `.returning()`, then
    // shape the row with `toPost` and the author you already have (no second query).
    void [this.db, author, input]; // stub only: delete with the TODO
    throw new NotImplementedException('posts.create');
  }

  /** The feed: the newest `FEED_LIMIT` posts, each with its author's public fields. */
  findAll(): Promise<Post[]> {
    // TODO(human): `this.db.query.post.findMany` with the author (`with`, only `id`, `name`,
    // `image`), newest first with `id` as tie-breaker, at most FEED_LIMIT; shape with `toPost`.
    throw new NotImplementedException('posts.findAll');
  }
}

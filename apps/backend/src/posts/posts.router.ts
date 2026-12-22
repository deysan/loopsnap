import {
  createPostInput,
  feedSchema,
  postSchema,
  type CreatePostInput,
  type Post,
} from '@repo/trpc/schemas';
import { Ctx, Input, Mutation, Query, Router, UseMiddlewares } from 'nestjs-trpc';

import { TrpcAuthMiddleware } from '../auth/trpc-auth.middleware.js';
import type { AuthedTrpcContext } from '../trpc/app-context.js';
import { PostsService } from './posts.service.js';

/** `posts.*`, for signed-in users only: a thin layer that hands the call to `PostsService`. */
@Router({ alias: 'posts' })
@UseMiddlewares(TrpcAuthMiddleware)
export class PostsRouter {
  constructor(private readonly postsService: PostsService) {}

  @Mutation({ input: createPostInput, output: postSchema })
  create(@Input() input: CreatePostInput, @Ctx() ctx: AuthedTrpcContext): Promise<Post> {
    return this.postsService.create(ctx.user, input);
  }

  @Query({ output: feedSchema })
  findAll(): Promise<Post[]> {
    return this.postsService.findAll();
  }
}

import type { CreatePostInput, Post } from '@repo/trpc/schemas';
import { TRPCError } from '@trpc/server';
import { Ctx, Input, Mutation, Query, Router } from 'nestjs-trpc';

import type { TrpcContext } from '../trpc/app-context.js';
import { PostsService } from './posts.service.js';

/** `posts.*`: a thin layer that checks the call and hands it to `PostsService`. */
@Router({ alias: 'posts' })
export class PostsRouter {
  constructor(private readonly postsService: PostsService) {}

  // TODO(human): declare the input and output schemas from `@repo/trpc/schemas` in `@Mutation`;
  // refuse a call without `ctx.user` (TRPCError UNAUTHORIZED); then delegate to the service.
  @Mutation()
  create(@Input() input: CreatePostInput, @Ctx() ctx: TrpcContext): Promise<Post> {
    void [this.postsService, input, ctx]; // stub only: delete with the TODO
    throw new TRPCError({ code: 'NOT_IMPLEMENTED', message: 'posts.create' });
  }

  // TODO(human): declare the output schema in `@Query`, then delegate to the service.
  @Query()
  findAll(): Promise<Post[]> {
    throw new TRPCError({ code: 'NOT_IMPLEMENTED', message: 'posts.findAll' });
  }
}

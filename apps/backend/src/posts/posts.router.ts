import {
  createPostInput,
  feedSchema,
  postSchema,
  type CreatePostInput,
  type Post,
} from '@repo/trpc/schemas';
import { TRPCError } from '@trpc/server';
import { Ctx, Input, Mutation, Query, Router } from 'nestjs-trpc';

import type { TrpcContext } from '../trpc/app-context.js';
import { PostsService } from './posts.service.js';

/** `posts.*`: a thin layer that checks the call and hands it to `PostsService`. */
@Router({ alias: 'posts' })
export class PostsRouter {
  constructor(private readonly postsService: PostsService) {}

  @Mutation({ input: createPostInput, output: postSchema })
  create(@Input() input: CreatePostInput, @Ctx() ctx: TrpcContext): Promise<Post> {
    if (!ctx.user) {
      throw new TRPCError({ code: 'UNAUTHORIZED', message: 'Sign in to create a post' });
    }

    return this.postsService.create(ctx.user, input);
  }

  @Query({ output: feedSchema })
  findAll(): Promise<Post[]> {
    return this.postsService.findAll();
  }
}

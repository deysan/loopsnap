import {
  createPostInput,
  feedSchema,
  postSchema,
  type CreatePostInput,
  type Post,
} from '@repo/trpc/schemas';
import { TRPCError } from '@trpc/server';
import { Ctx, Input, Mutation, Query, Router } from 'nestjs-trpc';

import type { AuthedTrpcContext } from '../trpc/app-context.js';
import { PostsService } from './posts.service.js';

/** `posts.*`: a thin layer that checks the call and hands it to `PostsService`. */
// TODO(human) 4: put TrpcAuthMiddleware in front of every procedure of this router.
@Router({ alias: 'posts' })
export class PostsRouter {
  constructor(private readonly postsService: PostsService) {}

  @Mutation({ input: createPostInput, output: postSchema })
  create(@Input() input: CreatePostInput, @Ctx() ctx: Partial<AuthedTrpcContext>): Promise<Post> {
    // TODO(human) 5: the middleware guarantees a user, so type `ctx` as AuthedTrpcContext and
    // drop this check.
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

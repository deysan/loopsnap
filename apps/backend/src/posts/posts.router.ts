import {
  createPostInput,
  feedSchema,
  findPostsInput,
  likePostInput,
  likePostOutput,
  postSchema,
  savePostInput,
  savePostOutput,
  type CreatePostInput,
  type FindPostsInput,
  type LikePostInput,
  type LikePostOutput,
  type Post,
  type SavePostInput,
  type SavePostOutput,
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

  /** The feed of the user who asks, or the posts of one user. */
  @Query({ input: findPostsInput, output: feedSchema })
  findAll(@Input() input: FindPostsInput, @Ctx() ctx: AuthedTrpcContext): Promise<Post[]> {
    return this.postsService.findAll(ctx.user.id, input?.userId);
  }

  /** A toggle: likes the post, or takes the like back. */
  @Mutation({ input: likePostInput, output: likePostOutput })
  likePost(@Input() input: LikePostInput, @Ctx() ctx: AuthedTrpcContext): Promise<LikePostOutput> {
    return this.postsService.likePost(ctx.user.id, input.postId);
  }

  /** A toggle: saves the post, or takes it out again. */
  @Mutation({ input: savePostInput, output: savePostOutput })
  savePost(@Input() input: SavePostInput, @Ctx() ctx: AuthedTrpcContext): Promise<SavePostOutput> {
    return this.postsService.savePost(ctx.user.id, input.postId);
  }

  /** The saved posts of the user who asks. Takes no user id: they are private. */
  @Query({ output: feedSchema })
  getSavedPosts(@Ctx() ctx: AuthedTrpcContext): Promise<Post[]> {
    return this.postsService.getSavedPosts(ctx.user.id);
  }
}

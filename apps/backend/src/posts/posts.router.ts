import {
  createPostInput,
  findPostsInput,
  likePostInput,
  likePostOutput,
  postPageSchema,
  postSchema,
  reportPostInput,
  reportPostOutput,
  savedPostsInput,
  savePostInput,
  savePostOutput,
  type CreatePostInput,
  type FindPostsInput,
  type LikePostInput,
  type LikePostOutput,
  type Post,
  type PostPage,
  type ReportPostInput,
  type ReportPostOutput,
  type SavedPostsInput,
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
  @Query({ input: findPostsInput, output: postPageSchema })
  findAll(@Input() input: FindPostsInput, @Ctx() ctx: AuthedTrpcContext): Promise<PostPage> {
    return this.postsService.findAll(ctx.user.id, input);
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

  /** Reports a loop of somebody else. A second report of the same loop changes nothing. */
  @Mutation({ input: reportPostInput, output: reportPostOutput })
  reportPost(
    @Input() input: ReportPostInput,
    @Ctx() ctx: AuthedTrpcContext,
  ): Promise<ReportPostOutput> {
    return this.postsService.reportPost(ctx.user.id, input);
  }

  /** The saved posts of the user who asks. Takes no user id: they are private. */
  @Query({ input: savedPostsInput, output: postPageSchema })
  getSavedPosts(@Input() input: SavedPostsInput, @Ctx() ctx: AuthedTrpcContext): Promise<PostPage> {
    return this.postsService.getSavedPosts(ctx.user.id, input?.cursor);
  }
}

import {
  commentListSchema,
  commentSchema,
  createCommentInput,
  deleteCommentInput,
  deleteCommentOutput,
  findCommentsInput,
  type Comment,
  type CreateCommentInput,
  type DeleteCommentInput,
  type DeleteCommentOutput,
  type FindCommentsInput,
} from '@repo/trpc/schemas';
import { Ctx, Input, Mutation, Query, Router, UseMiddlewares } from 'nestjs-trpc';

import { TrpcAuthMiddleware } from '../auth/trpc-auth.middleware.js';
import type { AuthedTrpcContext } from '../trpc/app-context.js';
import { CommentsService } from './comments.service.js';

/** `comments.*`, for signed-in users only: a thin layer that hands the call to `CommentsService`. */
@Router({ alias: 'comments' })
@UseMiddlewares(TrpcAuthMiddleware)
export class CommentsRouter {
  constructor(private readonly commentsService: CommentsService) {}

  @Mutation({ input: createCommentInput, output: commentSchema })
  create(@Input() input: CreateCommentInput, @Ctx() ctx: AuthedTrpcContext): Promise<Comment> {
    return this.commentsService.create(ctx.user, input);
  }

  @Query({ input: findCommentsInput, output: commentListSchema })
  findByPostId(@Input() input: FindCommentsInput): Promise<Comment[]> {
    return this.commentsService.findByPostId(input.postId);
  }

  /** Only the author can delete a comment. */
  @Mutation({ input: deleteCommentInput, output: deleteCommentOutput })
  delete(
    @Input() input: DeleteCommentInput,
    @Ctx() ctx: AuthedTrpcContext,
  ): Promise<DeleteCommentOutput> {
    return this.commentsService.delete(ctx.user.id, input.commentId);
  }
}

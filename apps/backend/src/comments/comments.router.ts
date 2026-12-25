import {
  commentPageSchema,
  createCommentInput,
  createCommentOutput,
  deleteCommentInput,
  deleteCommentOutput,
  findCommentsInput,
  type CommentPage,
  type CreateCommentInput,
  type CreateCommentOutput,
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

  @Mutation({ input: createCommentInput, output: createCommentOutput })
  create(
    @Input() input: CreateCommentInput,
    @Ctx() ctx: AuthedTrpcContext,
  ): Promise<CreateCommentOutput> {
    return this.commentsService.create(ctx.user, input);
  }

  @Query({ input: findCommentsInput, output: commentPageSchema })
  findByPostId(@Input() input: FindCommentsInput): Promise<CommentPage> {
    return this.commentsService.findByPostId(input);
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

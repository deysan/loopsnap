import {
  createStoryInput,
  storyGroupListSchema,
  storySchema,
  type CreateStoryInput,
  type Story,
  type StoryGroup,
} from '@repo/trpc/schemas';
import { Ctx, Input, Mutation, Query, Router, UseMiddlewares } from 'nestjs-trpc';

import { TrpcAuthMiddleware } from '../auth/trpc-auth.middleware.js';
import type { AuthedTrpcContext } from '../trpc/app-context.js';
import { StoriesService } from './stories.service.js';

/** `stories.*`, for signed-in users only: a thin layer that hands the call to `StoriesService`. */
@Router({ alias: 'stories' })
@UseMiddlewares(TrpcAuthMiddleware)
export class StoriesRouter {
  constructor(private readonly storiesService: StoriesService) {}

  @Mutation({ input: createStoryInput, output: storySchema })
  create(@Input() input: CreateStoryInput, @Ctx() ctx: AuthedTrpcContext): Promise<Story> {
    return this.storiesService.create(ctx.user.id, input);
  }

  /** The active stories of the users whom the one who asks follows, and their own. */
  @Query({ output: storyGroupListSchema })
  getStories(@Ctx() ctx: AuthedTrpcContext): Promise<StoryGroup[]> {
    return this.storiesService.getStories(ctx.user.id);
  }
}

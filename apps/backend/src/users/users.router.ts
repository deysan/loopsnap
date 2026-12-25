import {
  followListInput,
  followOutput,
  updateProfileInput,
  userIdInput,
  userListSchema,
  userPageSchema,
  userProfileSchema,
  type FollowListInput,
  type FollowOutput,
  type ListedUser,
  type UpdateProfileInput,
  type UserIdInput,
  type UserPage,
  type UserProfile,
} from '@repo/trpc/schemas';
import { Ctx, Input, Mutation, Query, Router, UseMiddlewares } from 'nestjs-trpc';

import { TrpcAuthMiddleware } from '../auth/trpc-auth.middleware.js';
import type { AuthedTrpcContext } from '../trpc/app-context.js';
import { UsersService } from './users.service.js';

/** `users.*`, for signed-in users only: a thin layer that hands the call to `UsersService`. */
@Router({ alias: 'users' })
@UseMiddlewares(TrpcAuthMiddleware)
export class UsersRouter {
  constructor(private readonly usersService: UsersService) {}

  /** The follower is always the user who asks. */
  @Mutation({ input: userIdInput, output: followOutput })
  follow(@Input() input: UserIdInput, @Ctx() ctx: AuthedTrpcContext): Promise<FollowOutput> {
    return this.usersService.follow(ctx.user.id, input.userId);
  }

  @Mutation({ input: userIdInput, output: followOutput })
  unfollow(@Input() input: UserIdInput, @Ctx() ctx: AuthedTrpcContext): Promise<FollowOutput> {
    return this.usersService.unfollow(ctx.user.id, input.userId);
  }

  @Query({ input: followListInput, output: userPageSchema })
  getFollowers(@Input() input: FollowListInput, @Ctx() ctx: AuthedTrpcContext): Promise<UserPage> {
    return this.usersService.getFollowers(input, ctx.user.id);
  }

  @Query({ input: followListInput, output: userPageSchema })
  getFollowing(@Input() input: FollowListInput, @Ctx() ctx: AuthedTrpcContext): Promise<UserPage> {
    return this.usersService.getFollowing(input, ctx.user.id);
  }

  /** Users whom the one who asks does not follow yet. */
  @Query({ output: userListSchema })
  getSuggestedUsers(@Ctx() ctx: AuthedTrpcContext): Promise<ListedUser[]> {
    return this.usersService.getSuggestedUsers(ctx.user.id);
  }

  @Query({ input: userIdInput, output: userProfileSchema })
  getUserProfile(@Input() input: UserIdInput, @Ctx() ctx: AuthedTrpcContext): Promise<UserProfile> {
    return this.usersService.getUserProfile(input.userId, ctx.user.id);
  }

  /** Always the profile of the user who asks. */
  @Mutation({ input: updateProfileInput, output: userProfileSchema })
  updateProfile(
    @Input() input: UpdateProfileInput,
    @Ctx() ctx: AuthedTrpcContext,
  ): Promise<UserProfile> {
    return this.usersService.updateProfile(ctx.user.id, input);
  }
}

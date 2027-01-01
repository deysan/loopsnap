import {
  animationIdInput,
  animationPageSchema,
  animationSchema,
  createAnimationInput,
  listAnimationsInput,
  motionConsentInput,
  motionConsentOutput,
  motionLimitsSchema,
  withdrawConsentOutput,
  type Animation,
  type AnimationIdInput,
  type AnimationPage,
  type CreateAnimationInput,
  type ListAnimationsInput,
  type MotionConsentInput,
  type MotionConsentOutput,
  type MotionLimits,
  type WithdrawConsentOutput,
} from '@repo/trpc/schemas';
import { Ctx, Input, Mutation, Query, Router, UseMiddlewares } from 'nestjs-trpc';

import { TrpcAuthMiddleware } from '../auth/trpc-auth.middleware.js';
import type { AuthedTrpcContext } from '../trpc/app-context.js';
import { AnimationsService } from './animations.service.js';

/** `animations.*`: Motion, always for the user of the session. Hands the calls to `AnimationsService`. */
@Router({ alias: 'animations' })
@UseMiddlewares(TrpcAuthMiddleware)
export class AnimationsRouter {
  constructor(private readonly animationsService: AnimationsService) {}

  @Mutation({ input: createAnimationInput, output: animationSchema })
  create(@Input() input: CreateAnimationInput, @Ctx() ctx: AuthedTrpcContext): Promise<Animation> {
    return this.animationsService.request(ctx.user.id, input);
  }

  /** The page asks this again and again until the status is a final one. */
  @Query({ input: animationIdInput, output: animationSchema })
  get(@Input() input: AnimationIdInput, @Ctx() ctx: AuthedTrpcContext): Promise<Animation> {
    return this.animationsService.get(ctx.user.id, input.id);
  }

  @Query({ input: listAnimationsInput, output: animationPageSchema })
  list(@Input() input: ListAnimationsInput, @Ctx() ctx: AuthedTrpcContext): Promise<AnimationPage> {
    return this.animationsService.list(ctx.user.id, input?.cursor);
  }

  @Mutation({ input: animationIdInput, output: animationSchema })
  cancel(@Input() input: AnimationIdInput, @Ctx() ctx: AuthedTrpcContext): Promise<Animation> {
    return this.animationsService.cancel(ctx.user.id, input.id);
  }

  @Mutation({ input: animationIdInput, output: animationSchema })
  discard(@Input() input: AnimationIdInput, @Ctx() ctx: AuthedTrpcContext): Promise<Animation> {
    return this.animationsService.discard(ctx.user.id, input.id);
  }

  /** The user agrees that photos go to the companies behind some of the styles. */
  @Mutation({ input: motionConsentInput, output: motionConsentOutput })
  consent(
    @Input() input: MotionConsentInput,
    @Ctx() ctx: AuthedTrpcContext,
  ): Promise<MotionConsentOutput> {
    return this.animationsService.consent(ctx.user.id, input.version);
  }

  /** The user takes that back. Takes no user id: it is always their own consent. */
  @Mutation({ output: withdrawConsentOutput })
  withdrawConsent(@Ctx() ctx: AuthedTrpcContext): Promise<WithdrawConsentOutput> {
    return this.animationsService.withdrawConsent(ctx.user.id);
  }

  @Query({ output: motionLimitsSchema })
  limits(@Ctx() ctx: AuthedTrpcContext): Promise<MotionLimits> {
    return this.animationsService.limits(ctx.user.id);
  }
}

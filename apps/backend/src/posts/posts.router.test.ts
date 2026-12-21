import { describe, expect, it, vi } from 'vitest';

import type { TrpcContext } from '../trpc/app-context.js';
import { PostsRouter } from './posts.router.js';
import type { PostsService } from './posts.service.js';

const input = { image: 'a.webp', caption: 'Hi' };

function routerWith(create = vi.fn()) {
  const service = { create, findAll: vi.fn() } as unknown as PostsService;
  return { router: new PostsRouter(service), create };
}

/** A context as AppContext builds it; only `user` matters to the router. */
function context(user: TrpcContext['user']): TrpcContext {
  return { user } as TrpcContext;
}

describe('PostsRouter.create (unit)', () => {
  it('refuses a call without a user with UNAUTHORIZED, before the service runs', () => {
    const { router, create } = routerWith();

    expect(() => router.create(input, context(null))).toThrow(
      expect.objectContaining({ name: 'TRPCError', code: 'UNAUTHORIZED' }),
    );
    expect(create).not.toHaveBeenCalled();
  });

  it('hands the signed-in user and the input to the service', async () => {
    const user = { id: 'u1', name: 'Ada', image: null };
    const { router, create } = routerWith(vi.fn(() => Promise.resolve('created')));

    await expect(router.create(input, context(user))).resolves.toBe('created');
    expect(create).toHaveBeenCalledWith(user, input);
  });
});

import { describe, expect, it, vi } from 'vitest';

import type { AuthedTrpcContext } from '../trpc/app-context.js';
import { PostsRouter } from './posts.router.js';
import type { PostsService } from './posts.service.js';

// That a call without a session never gets here is TrpcAuthMiddleware's job: see
// test/trpc-auth.int.test.ts.
describe('PostsRouter.create (unit)', () => {
  it('hands the signed-in user and the input to the service', async () => {
    const user = { id: 'u1', name: 'Ada', image: null };
    const input = { image: 'a.webp', caption: 'Hi' };
    const create = vi.fn(() => Promise.resolve('created'));
    const service = { create, findAll: vi.fn() } as unknown as PostsService;

    // A context as TrpcAuthMiddleware leaves it; only `user` matters to the router.
    const ctx = { user } as AuthedTrpcContext;

    await expect(new PostsRouter(service).create(input, ctx)).resolves.toBe('created');
    expect(create).toHaveBeenCalledWith(user, input);
  });
});

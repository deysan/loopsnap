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

describe('PostsRouter likes (unit)', () => {
  it('reads the feed and likes a post as the signed-in user', async () => {
    const findAll = vi.fn(() => Promise.resolve([]));
    const likePost = vi.fn(() => Promise.resolve({ isLiked: true }));
    const router = new PostsRouter({ findAll, likePost } as unknown as PostsService);
    const ctx = { user: { id: 'u1', name: 'Ada', image: null } } as AuthedTrpcContext;

    await router.findAll(undefined, ctx);
    await router.findAll({ userId: 'u2' }, ctx);
    await expect(router.likePost({ postId: 'p1' }, ctx)).resolves.toEqual({ isLiked: true });

    expect(findAll).toHaveBeenNthCalledWith(1, 'u1', undefined);
    expect(findAll).toHaveBeenNthCalledWith(2, 'u1', { userId: 'u2' });
    expect(likePost).toHaveBeenCalledWith('u1', 'p1');
  });
});

describe('PostsRouter saved posts (unit)', () => {
  it('saves a post and reads the saved ones as the signed-in user', async () => {
    const savePost = vi.fn(() => Promise.resolve({ isSaved: true }));
    const getSavedPosts = vi.fn(() => Promise.resolve([]));
    const router = new PostsRouter({ savePost, getSavedPosts } as unknown as PostsService);
    const ctx = { user: { id: 'u1', name: 'Ada', image: null } } as AuthedTrpcContext;

    await expect(router.savePost({ postId: 'p1' }, ctx)).resolves.toEqual({ isSaved: true });
    await expect(router.getSavedPosts({ cursor: 'c' }, ctx)).resolves.toEqual([]);

    expect(savePost).toHaveBeenCalledWith('u1', 'p1');
    expect(getSavedPosts).toHaveBeenCalledWith('u1', 'c');
  });
});

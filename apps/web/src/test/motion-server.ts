import type { Animation, MotionLimits, Post, UploadedImage } from '@repo/trpc/schemas';

import { makeFiles, makeLimits, makeLoop, ready } from './loops';
import { makePost } from './posts';
import { addressOf, pageOf } from './trpc';

type Input = {
  id?: string;
  image?: string;
  animationId?: string;
  caption?: string;
  prompt?: string;
  preset?: Animation['preset'];
  version?: number;
  postId?: string;
  reason?: string;
};
type Rule = 'refuse' | 'drop' | 'lose' | 'hold';
type Refusal = { status: number; message?: string };

class RefusedError extends Error {
  constructor(readonly refusal: Refusal) {
    super(refusal.message ?? 'server text');
  }
}

/**
 * A small backend that remembers its loops and posts, for the tests of the create-post dialog. The next
 * request of a procedure can be refused, held back, lost on its way, or answered into the void: then the
 * change is made, but the page gets no answer.
 */
export class MotionServer {
  loops: Animation[] = [];
  posts: Post[] = [];
  /** The ids of the reported posts, with the first reason. */
  reports = new Map<string, string>();
  limits: MotionLimits = makeLimits();
  /** Every call in the order of arrival, with its input. */
  calls: { name: string; input: Input }[] = [];
  /** No request reaches the server. */
  isOffline = false;
  private uploads = 0;
  private readonly rules: { name: string; rule: Rule; refusal?: Refusal; gate?: Promise<void> }[] =
    [];

  /** The next request of this procedure is refused, and changes nothing. */
  refuse(name: string, status: number, message?: string): void {
    this.rules.push({ name, rule: 'refuse', refusal: { status, message } });
  }

  /** The next request of this procedure never arrives: nothing is done, and there is no answer. */
  drop(name: string): void {
    this.rules.push({ name, rule: 'drop' });
  }

  /** The next request of this procedure is done, but its answer is lost. */
  lose(name: string): void {
    this.rules.push({ name, rule: 'lose' });
  }

  /** The next request of this procedure is done at once, but answered only after `release`. */
  hold(name: string): () => void {
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    this.rules.push({ name, rule: 'hold', gate });
    return release;
  }

  count = (name: string): number => this.calls.filter((call) => call.name === name).length;

  /** The input of the last call of a procedure. */
  last = (name: string): Input | undefined =>
    this.calls.findLast((call) => call.name === name)?.input;

  /** Changes the newest loop, as the worker or the cleanup does it. */
  update(change: Partial<Animation>): void {
    const [newest, ...others] = this.loops;
    if (!newest) throw new Error('There is no loop');
    this.loops = [{ ...newest, ...change }, ...others];
  }

  finish = (): void => this.update(ready());

  fail(failure: Animation['failure'] = 'other'): void {
    this.update({ status: 'failed', failure });
    this.limits = { ...this.limits, loopsLeft: this.limits.loopsLeft + 1 };
  }

  readonly fetch: typeof fetch = async (address, init) => {
    if (this.isOffline) throw new TypeError('Failed to fetch');
    const url = new URL(addressOf(address), 'http://localhost');
    if (url.pathname === '/api/upload/image') return this.upload();
    const inputs = JSON.parse(
      (init?.body as string | undefined) ?? url.searchParams.get('input') ?? '{}',
    ) as Record<string, Input>;
    const names = url.pathname.replace('/api/trpc/', '').split(',');
    const results = await Promise.all(
      names.map((name, index) => this.answer(name, inputs[index] ?? {})),
    );
    return Response.json(results);
  };

  private async upload(): Promise<Response> {
    this.calls.push({ name: 'upload', input: {} });
    await this.takeRule('upload')?.gate;
    this.uploads += 1;
    const key = `photo-${this.uploads}.webp`;
    const image: UploadedImage = { key, url: `/api/uploads/${key}` };
    return Response.json(image, { status: 201 });
  }

  private takeRule(name: string) {
    const index = this.rules.findIndex((rule) => rule.name === name);
    return index === -1 ? undefined : this.rules.splice(index, 1)[0];
  }

  private async answer(name: string, input: Input): Promise<unknown> {
    this.calls.push({ name, input });
    const rule = this.takeRule(name);
    try {
      if (rule?.refusal) throw new RefusedError(rule.refusal);
      if (rule?.rule === 'drop') throw new TypeError('Failed to fetch');
      const data = this.run(name, input);
      if (rule?.rule === 'lose') throw new TypeError('Failed to fetch');
      await rule?.gate;
      return { result: { data } };
    } catch (error) {
      if (!(error instanceof RefusedError)) throw error;
      const { status } = error.refusal;
      const data = { code: 'REFUSED', httpStatus: status };
      return { error: { message: error.message, code: -32000, data } };
    }
  }

  private find(id: string | undefined): Animation {
    const loop = this.loops.find((one) => one.id === id);
    if (!loop) throw new RefusedError({ status: 404 });
    return loop;
  }

  private close(loop: Animation, reason: Animation['closedReason']): Animation {
    const files = reason === 'shared' ? loop.files : null;
    const closed = { ...loop, files, closedReason: reason, expiresAt: null };
    this.loops = this.loops.map((one) => (one.id === loop.id ? closed : one));
    return closed;
  }

  private run(name: string, input: Input): unknown {
    switch (name) {
      case 'animations.list':
        return pageOf(this.loops);
      case 'animations.limits':
        return this.limits;
      case 'animations.get':
        return this.find(input.id);
      case 'animations.consent':
        this.limits = { ...this.limits, hasConsent: true };
        return { version: input.version };
      case 'animations.withdrawConsent':
        this.limits = { ...this.limits, hasConsent: false };
        return { hasConsent: false };
      case 'posts.reportPost': {
        const { postId = '', reason = '' } = input;
        const wasReported = this.reports.has(postId);
        if (!wasReported) this.reports.set(postId, reason);
        return { wasReported };
      }
      case 'animations.create': {
        const { image, preset, prompt = null } = input;
        const open = this.loops.some(
          ({ status, closedReason }) =>
            ['queued', 'processing', 'succeeded'].includes(status) && closedReason === null,
        );
        if (open) throw new RefusedError({ status: 409, message: 'One loop at a time' });
        const loop = makeLoop({ imageKey: image, preset, prompt });
        this.loops = [loop, ...this.loops];
        this.limits = { ...this.limits, loopsLeft: this.limits.loopsLeft - 1 };
        return loop;
      }
      case 'animations.cancel': {
        const loop = this.find(input.id);
        if (loop.status === 'queued' || loop.status === 'processing') {
          this.loops = this.loops.map((one) =>
            one.id === loop.id ? { ...one, status: 'canceled' } : one,
          );
        }
        return this.find(input.id);
      }
      case 'animations.discard':
        return this.close(this.find(input.id), 'discarded');
      case 'posts.create': {
        const { animationId, caption } = input;
        let post = makePost({ caption });
        if (animationId !== undefined) {
          const loop = this.find(animationId);
          if (loop.closedReason) throw new RefusedError({ status: 409, message: 'Shared before' });
          this.close(loop, 'shared');
          post = { ...post, animation: loop.files ?? makeFiles() };
        }
        this.posts = [post, ...this.posts];
        return post;
      }
      case 'posts.findAll':
        return pageOf(this.posts);
      default:
        throw new Error(`Unexpected call: ${name}`);
    }
  }
}

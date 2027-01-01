'use client';

import type { Animation, AnimationPreset, UploadedImage } from '@repo/trpc/schemas';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { useShowNewPost } from '@/components/posts/use-show-new-post';
import {
  isClientError,
  isConflict,
  isNotFound,
  isOverLimit,
  isRefusal,
  isUnanswered,
  isUnauthorized,
  refusalMessage,
} from '@/lib/api-errors';
import { isBeingMade, isOpenLoop, laterOf } from '@/lib/motion/loops';
import { isOnlyWaiting, motionNotice, START_FAILED } from '@/lib/motion/messages';
import { uploadImage } from '@/lib/photo/upload-image';
import { useTRPC, useTRPCClient } from '@/lib/trpc/client';

import { useLimitsCache } from './use-motion-limits';

/** How often the page asks for a loop that is being made. */
const POLL_MS = 2_000;

/** How often a request to start a loop is sent again without an answer, and how long it waits before. */
const MAX_RETRIES = 5;
const RETRY_MS = 2_000;

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The loop cannot be shared any more: it was discarded in another tab, or its 24 hours are over. */
export class LoopGoneError extends Error {}

/** No loop was started, because the user has another one that is open. */
class OtherLoopError extends Error {}

/** Waits for a lost connection to come back, but not for ever. */
async function withRetries<T>(send: () => Promise<T>): Promise<T> {
  for (let retries = 0; ; retries += 1) {
    try {
      return await send();
    } catch (error) {
      if (!isUnanswered(error) || retries === MAX_RETRIES) throw error;
    }
    await delay(RETRY_MS);
  }
}

export type LoopRequest = {
  photo: File | UploadedImage;
  preset: AnimationPreset;
  prompt: string;
  /** The photo is stored now, so nobody has to upload it again. */
  onUploaded: (image: UploadedImage) => void;
};

/**
 * The user's newest loop, and everything they can do with it. While `isActive`, it follows a loop that
 * is being made. Nothing is read before `read` is called.
 *
 * The answers of the server live in two caches, the list and the single loop. Every change writes both
 * and first stops the requests on their way, so an older answer never brings a closed loop back.
 */
export function useLoop(isActive: boolean) {
  const trpc = useTRPC();
  const client = useTRPCClient();
  const queryClient = useQueryClient();
  const newPost = useShowNewPost();
  const limits = useLimitsCache();

  const list = trpc.animations.list.queryOptions(undefined, {
    staleTime: 0,
    // Offline it fails at once: nobody has to wait for it.
    networkMode: 'always',
  });
  // Only `read` asks for the list.
  const first = useQuery({ ...list, enabled: false }).data?.items[0];
  const followed = useQuery(
    trpc.animations.get.queryOptions(
      { id: first?.id ?? '' },
      {
        enabled: isActive && first !== undefined && isBeingMade(first),
        staleTime: 0,
        // The next round is the retry. After an error it goes on, except when the loop is gone.
        retry: false,
        refetchInterval: ({ state }) => {
          const current = state.data ?? first;
          const isOver = isNotFound(state.error) || !current || !isBeingMade(current);
          return isOver ? false : POLL_MS;
        },
      },
    ),
  );
  const isGone = isNotFound(followed.error);
  const latest = first && followed.data ? laterOf(first, followed.data) : first;

  const write = async (loop: Animation): Promise<void> => {
    const single = trpc.animations.get.queryKey({ id: loop.id });
    await Promise.all(
      [list.queryKey, single].map((queryKey) => queryClient.cancelQueries({ queryKey })),
    );
    queryClient.setQueryData(single, loop);
    queryClient.setQueryData(list.queryKey, (page) => ({
      items: [loop, ...(page?.items ?? []).filter(({ id }) => id !== loop.id)],
      nextCursor: page?.nextCursor ?? null,
    }));
  };

  /** Asks for the newest loop. Undefined also when that fails, or when a change came in between. */
  const read = async (): Promise<Animation | undefined> => {
    const page = await queryClient.fetchQuery(list).catch(() => undefined);
    return page?.items[0];
  };

  const start = useMutation({
    mutationFn: async ({ photo, preset, prompt, onUploaded }: LoopRequest) => {
      // A photo that is stored twice does no harm: nobody sees the first one.
      const image = photo instanceof File ? await withRetries(() => uploadImage(photo)) : photo;
      if (photo instanceof File) onUploaded(image);

      const newestLoop = async () => (await client.animations.list.query()).items[0];
      // Asked now: the cache may be empty, or older than a loop from another tab. A photo that was
      // uploaded just now has a new key, so no older loop can have it.
      const before = photo instanceof File ? undefined : (await withRetries(newestLoop))?.id;
      const input =
        preset === 'custom_prompt'
          ? { preset, prompt, image: image.key }
          : { preset, image: image.key };
      const isNew = (loop: Animation) => loop.imageKey === image.key && loop.id !== before;
      /** An earlier click has started it, and its answer never came. */
      const isSameRequest = (loop: Animation) =>
        isOpenLoop(loop) &&
        loop.imageKey === image.key &&
        loop.preset === preset &&
        loop.prompt === (preset === 'custom_prompt' ? prompt.trim() : null);

      /** The last try that got no answer. */
      let unanswered: unknown;
      const createOnce = async (): Promise<Animation> => {
        if (unanswered !== undefined) {
          // That try may have started a loop that is over by now. Then the server would take the same
          // request as a new attempt, so nothing is sent before the list was read.
          const newest = await newestLoop().catch((error: unknown) => {
            throw isClientError(error) ? error : unanswered;
          });
          if (newest && isNew(newest)) return newest;
        }
        try {
          return await client.animations.create.mutate(input);
        } catch (error) {
          if (isClientError(error) && !isConflict(error)) throw error;
          if (isUnanswered(error)) unanswered = error;
          // The loop may have been started and only the answer was lost.
          const newest = await newestLoop().catch(() => undefined);
          if (newest && (isNew(newest) || isSameRequest(newest))) return newest;
          // Another loop is open, for example from another tab. Now the page knows it.
          if (newest && isOpenLoop(newest)) {
            await write(newest);
            throw new OtherLoopError('Another loop is open', { cause: error });
          }
          throw error;
        }
      };
      return withRetries(createOnce);
    },
    onSuccess: write,
    onSettled: limits.reset,
  });

  /** What to tell the user after `start` has failed. */
  const explain = async (error: unknown): Promise<string> => {
    const now = await limits.read();
    const hasOpenLoop = error instanceof OtherLoopError;
    // The same words as for a user who has only opened the Motion step. Not for a conflict without a
    // loop that we know: then the limits say nothing about the reason.
    // Nor after too many attempts: only the server says for how long to wait.
    const isTooFast = isOverLimit(error) && now !== undefined && isOnlyWaiting(now);
    const isExplained = hasOpenLoop || (isRefusal(error) && !isConflict(error) && !isTooFast);
    const notice = now && isExplained ? motionNotice(now, hasOpenLoop) : null;
    return notice ?? refusalMessage(hasOpenLoop ? error.cause : error, START_FAILED);
  };

  // The answer can be `succeeded`, when the click came too late. The page then shows the loop.
  const cancel = useMutation({
    mutationFn: (id: string) => client.animations.cancel.mutate({ id }),
    onSuccess: write,
    onSettled: limits.reset,
  });

  const discard = useMutation({
    mutationFn: async (id: string) => {
      try {
        return await client.animations.discard.mutate({ id });
      } catch (error) {
        // Shared in another tab: nothing is left to discard.
        if (isConflict(error)) return client.animations.get.query({ id });
        throw error;
      }
    },
    onSuccess: write,
    onSettled: limits.reset,
  });

  const share = useMutation({
    mutationFn: async ({ loop, caption }: { loop: Animation; caption: string }) => {
      try {
        const post = await client.posts.create.mutate({ animationId: loop.id, caption });
        await newPost.show(post);
        await write({ ...loop, closedReason: 'shared', expiresAt: null });
      } catch (error) {
        if (isUnauthorized(error)) throw error;
        const now = await client.animations.get.query({ id: loop.id }).catch(() => undefined);
        if (now) await write(now);
        if (now?.closedReason === 'shared') {
          // The post exists, and only the answer was lost.
          newPost.refresh();
          return;
        }
        if (now?.closedReason) throw new LoopGoneError('The loop is closed', { cause: error });
        throw error;
      }
    },
  });

  // However a loop ends, a failed or canceled one may not count for the day.
  const isMaking = latest !== undefined && !isGone && isBeingMade(latest);
  const { reset: resetLimits } = limits;
  useEffect(() => {
    if (isMaking) return resetLimits;
  }, [isMaking, resetLimits]);

  return {
    latest: isGone ? undefined : latest,
    /** The loop that no longer exists on the server. */
    goneId: isGone ? first?.id : undefined,
    read,
    start,
    explain,
    cancel,
    discard,
    share,
  };
}

import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';

import { FfmpegError, type RunFfmpeg } from '../../src/animations/providers/run-ffmpeg.js';

const exec = promisify(execFile);

/**
 * ffmpeg 7.1 for amd64 and arm64, without anything else in it. In a container, because the CI runners
 * have no ffmpeg, and so that every machine tests the same version. Pinned by its content.
 */
const IMAGE =
  'mwader/static-ffmpeg:7.1.1@sha256:11a44711684c0b9f754c047dcd64235b8b52deab251bd0e0a86f22faa160749c';

export async function pullFfmpeg(): Promise<void> {
  const isHere = await exec('docker', ['image', 'inspect', IMAGE]).then(
    () => true,
    () => false,
  );
  if (!isHere) await exec('docker', ['pull', '--quiet', IMAGE]);
}

/** Runs a program of the image. It sees only `dir`, under the same path as here, and no network. */
async function runInContainer(
  dir: string,
  program: 'ffmpeg' | 'ffprobe',
  args: string[],
  signal?: AbortSignal,
): Promise<string> {
  const name = `loopsnap-ffmpeg-${randomUUID()}`;
  // Its files must belong to us, or we cannot delete them. Windows has no such ids.
  const user = process.getuid ? ['--user', `${process.getuid()}:${process.getgid?.() ?? 0}`] : [];
  const running = exec('docker', [
    ...['run', '--rm', '--name', name, '--network', 'none', ...user],
    ...['--volume', `${dir}:${dir}`, '--entrypoint', `/${program}`, IMAGE],
    ...args,
  ]);
  let isRunning = true;
  const stop = async () => {
    // Again and again: right after the start there is no container yet that could be killed.
    while (isRunning) {
      await exec('docker', ['kill', name]).catch(() => undefined);
      await delay(50);
    }
  };
  const onAbort = () => void stop();
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    return (await running).stdout;
  } finally {
    isRunning = false;
    signal?.removeEventListener('abort', onAbort);
  }
}

/** For the ffmpeg adapter: the same as `ffmpegRunner`, but in a container. */
export function containerRunner(dir: string): RunFfmpeg {
  return async (args, signal) => {
    try {
      await runInContainer(dir, 'ffmpeg', args, signal);
    } catch (error) {
      const { stderr } = error as { stderr?: string };
      throw new FfmpegError('ffmpeg_failed', stderr);
    }
  };
}

interface Streams {
  streams: Record<string, string | number>[];
  format: { duration: string };
}

/** What ffprobe says about a file in `dir`. */
export async function probe(dir: string, file: string): Promise<Streams> {
  const args = ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file];
  return JSON.parse(await runInContainer(dir, 'ffprobe', args)) as Streams;
}

/** Every frame of a clip in `dir` as a grey picture of 90 × 90. */
export async function readFrames(dir: string, clip: string): Promise<Buffer[]> {
  const side = 90;
  const raw = join(dir, `${randomUUID()}.raw`);
  const filter = `scale=${side}:${side}:flags=area,format=gray`;
  await runInContainer(dir, 'ffmpeg', [
    ...['-loglevel', 'error', '-i', clip, '-vf', filter, '-f', 'rawvideo', raw],
  ]);
  const pixels = await readFile(raw);
  await rm(raw);
  const size = side * side;
  return Array.from({ length: pixels.length / size }, (_, index) =>
    pixels.subarray(index * size, (index + 1) * size),
  );
}

/** The first frame in RGB, read as a player does that takes every clip as BT.709. */
export async function readFirstFrameAsBt709(dir: string, clip: string): Promise<Buffer> {
  const raw = join(dir, `${randomUUID()}.raw`);
  const filter = 'scale=in_color_matrix=bt709:in_range=tv,format=rgb24';
  await runInContainer(dir, 'ffmpeg', [
    ...['-loglevel', 'error', '-i', clip, '-frames:v', '1', '-vf', filter, '-f', 'rawvideo', raw],
  ]);
  const pixels = await readFile(raw);
  await rm(raw);
  return pixels;
}

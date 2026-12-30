import { spawn } from 'node:child_process';
import type { Readable } from 'node:stream';

/** Runs ffmpeg to its end. Rejects with an `FfmpegError`, also when `signal` stopped it. */
export type RunFfmpeg = (args: string[], signal: AbortSignal) => Promise<void>;

export class FfmpegError extends Error {
  constructor(
    readonly reason: 'ffmpeg_failed' | 'ffmpeg_missing' | 'ffmpeg_timeout',
    /** The end of what ffmpeg wrote, for the log. */
    readonly output = '',
  ) {
    super(reason);
    this.name = 'FfmpegError';
  }
}

/** How much of the error output is kept: the end, where the cause stands. */
export const MAX_OUTPUT = 2_000;

/**
 * Starts a program from `PATH`, without a shell. It gets nothing but `PATH` from our environment:
 * ffmpeg reads files that users have sent, so it must not know our secrets.
 *
 * The promise settles only when the process is gone, so its files can be deleted afterwards.
 */
export function ffmpegRunner(command = 'ffmpeg', env = process.env): RunFfmpeg {
  return (args, signal) =>
    new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(new FfmpegError('ffmpeg_failed', 'stopped before it started'));
        return;
      }
      const child = spawn(command, args, {
        stdio: ['ignore', 'ignore', 'pipe'],
        env: { PATH: env.PATH },
      });
      const stop = () => child.kill('SIGKILL');
      signal.addEventListener('abort', stop, { once: true });

      let output = '';
      // First of all: an `error` that nobody listens to ends our whole process.
      child.on('error', (error: NodeJS.ErrnoException) => {
        // A process that did start still ends with `close`.
        if (child.pid !== undefined) return;
        signal.removeEventListener('abort', stop);
        reject(new FfmpegError(error.code === 'ENOENT' ? 'ffmpeg_missing' : 'ffmpeg_failed'));
      });
      child.on('close', (code) => {
        signal.removeEventListener('abort', stop);
        if (code === 0) resolve();
        else reject(new FfmpegError('ffmpeg_failed', output));
      });

      // Missing, against its type, when we have no file descriptor left for the pipe (EMFILE).
      const stderr = child.stderr as Readable | undefined;
      stderr?.setEncoding('utf8');
      stderr?.on('data', (text: string) => {
        output = (output + text).slice(-MAX_OUTPUT);
      });
    });
}

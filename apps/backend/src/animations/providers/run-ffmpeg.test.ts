import { ChildProcess, spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ffmpegRunner, MAX_OUTPUT } from './run-ffmpeg.js';

// The real `spawn`, unless a test replaces it.
vi.mock('node:child_process', { spy: true });

/** Node plays ffmpeg: `args` is a script for `node -e`. */
const run = (script: string, signal = new AbortController().signal, ...args: string[]) =>
  ffmpegRunner(process.execPath)(['-e', script, ...args], signal);

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

describe('ffmpegRunner', () => {
  let dir: string;
  let file: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'loopsnap-run-'));
    file = join(dir, 'out');
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('resolves when the program ends well', async () => {
    await expect(run('process.exit(0)')).resolves.toBeUndefined();
  });

  it('rejects with the output when the program fails', async () => {
    await expect(
      run('console.error("no such filter"); process.exitCode = 1'),
    ).rejects.toMatchObject({ reason: 'ffmpeg_failed', output: 'no such filter\n' });
  });

  it('keeps only the end of a long output', async () => {
    const script = 'process.stderr.write("x".repeat(100_000) + "the end"); process.exitCode = 1';

    await expect(run(script)).rejects.toMatchObject({
      output: `${'x'.repeat(MAX_OUTPUT - 7)}the end`,
    });
  });

  it('says that the program is missing', async () => {
    const missing = ffmpegRunner(join(dir, 'ffmpeg'))([], new AbortController().signal);

    await expect(missing).rejects.toMatchObject({ reason: 'ffmpeg_missing' });
  });

  it('fails, and does not end our process, when no file descriptor is left', async () => {
    // What Node does then: no pipes, no process id, and an `error` a moment later.
    vi.mocked(spawn).mockImplementationOnce(() => {
      const child = new ChildProcess();
      process.nextTick(() =>
        child.emit('error', Object.assign(new Error('spawn EMFILE'), { code: 'EMFILE' })),
      );
      return child;
    });

    await expect(run('')).rejects.toMatchObject({ name: 'FfmpegError', reason: 'ffmpeg_failed' });
  });

  it('kills the program when it is stopped, and settles after its end', async () => {
    const controller = new AbortController();
    const script = `require('fs').writeFileSync(process.argv[1], String(process.pid)); setInterval(() => {}, 1000)`;
    const running = run(script, controller.signal, file);
    const pid = await vi.waitFor(async () => {
      const text = await readFile(file, 'utf8');
      expect(text).not.toBe('');
      return Number(text);
    });
    expect(isRunning(pid)).toBe(true);

    controller.abort();

    await expect(running).rejects.toMatchObject({ reason: 'ffmpeg_failed' });
    expect(isRunning(pid)).toBe(false);
  });

  it('does not start the program when it is stopped already', async () => {
    const script = `require('fs').writeFileSync(process.argv[1], 'started')`;

    await expect(run(script, AbortSignal.abort(), file)).rejects.toMatchObject({
      reason: 'ffmpeg_failed',
    });
    await expect(readFile(file)).rejects.toThrow(/ENOENT/);
  });

  it('gives the program PATH and no other variable of ours', async () => {
    const ours = { PATH: '/usr/bin:/bin', FAL_KEY: 'test-key-id:0123456789abcdef' };
    const script = `require('fs').writeFileSync(process.argv[1], JSON.stringify(process.env))`;

    const start = ffmpegRunner(process.execPath, ours);
    await start(['-e', script, file], new AbortController().signal);

    const env = JSON.parse(await readFile(file, 'utf8')) as Record<string, string>;
    expect(env.PATH).toBe(ours.PATH);
    expect(Object.keys(env)).not.toContain('FAL_KEY');
  });
});

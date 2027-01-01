// `node dist/animations/loop-check/main.js <slow_zoom|parallax>`: see `loop-check.ts`.
// `scripts/images/check.mjs` runs it in the image of the worker.
import { readFile } from 'node:fs/promises';

import { LoopMedia } from '../media/loop-media.js';
import { FfmpegAnimationProvider } from '../providers/ffmpeg-animation.provider.js';
import { runLoopCheck } from './loop-check.js';

/** Linux counts it for each container (cgroup v2). Other systems have no such file. */
const PEAK_MEMORY_FILE = '/sys/fs/cgroup/memory.peak';

try {
  await runLoopCheck(process.argv.slice(2), {
    provider: new FfmpegAnimationProvider(),
    media: new LoopMedia(),
    readPeakMemory: () => readFile(PEAK_MEMORY_FILE, 'utf8').then(Number, () => null),
    now: () => performance.now(),
    log: (line) => process.stdout.write(`${line}\n`),
  });
} catch (error) {
  process.stderr.write(`loop check: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}

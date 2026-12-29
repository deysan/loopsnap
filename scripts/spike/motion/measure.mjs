// How well each clip of the Motion spike closes as a loop. Reads the clips, sends nothing.
//
//   node scripts/spike/motion/measure.mjs      writes ~/motion-spike/measures.json
import { execFileSync } from 'node:child_process';
import { readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const WIDTH = 180;
const HEIGHT = 320;

/**
 * The mean difference of two grey pictures, in percent of the way from black to white.
 * @param {Uint8Array} a
 * @param {Uint8Array} b
 */
export function difference(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) sum += Math.abs((a[i] ?? 0) - (b[i] ?? 0));
  return (100 * sum) / (255 * a.length);
}

/**
 * `seam` is the step from the last frame back to the first, `step` the biggest one between two frames.
 * `jump` compares them: at 1 or less, the clip itself has bigger steps than its seam. `movement` is the
 * biggest distance from the first frame: a still picture closes perfectly, too.
 * @param {Uint8Array[]} frames
 */
export function measureLoop(frames) {
  const [first, ...rest] = frames;
  const last = rest.at(-1);
  if (!first || !last) throw new Error('a loop needs two frames');
  const steps = rest.map((frame, index) => difference(frame, frames[index] ?? frame));
  const step = Math.max(...steps);
  const seam = difference(last, first);
  const movement = Math.max(...rest.map((frame) => difference(frame, first)));
  return { seam, step, jump: step > 0 ? seam / step : Infinity, movement, frames: frames.length };
}

/** @param {string} clip */
function readFrames(clip) {
  const filter = `scale=${WIDTH}:${HEIGHT}:flags=area,format=gray`;
  const pixels = execFileSync(
    'ffmpeg',
    ['-loglevel', 'error', '-i', clip, '-an', '-vf', filter, '-f', 'rawvideo', '-'],
    { maxBuffer: 1024 ** 3 },
  );
  const size = WIDTH * HEIGHT;
  return Array.from({ length: pixels.length / size }, (_, index) =>
    pixels.subarray(index * size, (index + 1) * size),
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const dir = join(homedir(), 'motion-spike');
  const clips = readdirSync(join(dir, 'clips')).filter((name) => name.endsWith('.mp4'));
  const measures = Object.fromEntries(
    clips.toSorted().map((name) => [name, measureLoop(readFrames(join(dir, 'clips', name)))]),
  );
  writeFileSync(join(dir, 'measures.json'), `${JSON.stringify(measures, null, 2)}\n`);
  for (const [name, { seam, step, jump, movement }] of Object.entries(measures)) {
    const numbers = [seam, step, jump, movement].map((value) => value.toFixed(2).padStart(6));
    process.stdout.write(`${name.padEnd(22)} seam step jump movement ${numbers.join(' ')}\n`);
  }
}

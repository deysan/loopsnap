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
 * The steps of an endless loop: from each frame to the next, and at the end back to the first one.
 * The last step is the seam. A step is sudden when it is much bigger than the three before and after
 * it: `ratio` says how much. `jump` is the most sudden step inside the clip, because a model can also
 * cut back to the first picture early. `movement` is the biggest distance from the first frame: a still
 * picture closes perfectly, too.
 * @param {Uint8Array[]} frames
 */
export function measureLoop(frames) {
  const [first] = frames;
  if (!first || frames.length < 8) throw new Error('a loop needs eight frames');
  const count = frames.length;
  const steps = frames.map((frame, index) =>
    difference(frame, frames[(index + 1) % count] ?? first),
  );
  const describeStep = (/** @type {number} */ index) => {
    const size = steps[index] ?? 0;
    const around = [-3, -2, -1, 1, 2, 3].map((by) => steps[(index + by + count) % count] ?? 0);
    // Under 0.02 % is noise of the compression, not movement.
    return { frame: index + 1, size, ratio: size / Math.max(0.02, ...around) };
  };
  const all = steps.map((_, index) => describeStep(index));
  const seam = describeStep(count - 1);
  const jump = all.slice(0, -1).reduce((a, b) => {
    const excess = (/** @type {typeof a} */ { size, ratio }) => size - size / ratio;
    return excess(b) > excess(a) ? b : a;
  });
  const movement = Math.max(...frames.map((frame) => difference(frame, first)));
  return { seam, jump, movement, steps };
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
  for (const [name, { seam, jump, movement }] of Object.entries(measures)) {
    const text = [seam, jump].map(
      ({ frame, size, ratio }) => `${size.toFixed(2)} % (${ratio.toFixed(1)}x) at ${frame}`,
    );
    process.stdout.write(
      `${name.padEnd(22)} seam ${text[0]}, jump ${text[1]}, movement ${movement.toFixed(1)} %\n`,
    );
  }
}

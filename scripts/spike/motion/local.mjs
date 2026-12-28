// The free candidate of the Motion spike: a slow zoom in and out with ffmpeg, on this machine.
//
//   node scripts/spike/motion/local.mjs      one loop for every photo in ~/motion-spike/photos
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PHOTOS } from './models.mjs';

const FPS = 24;
const FRAMES = 3 * FPS;

/**
 * The zoom follows a full cosine wave, so the frame after the last one is the first one: no jump.
 * @param {string} photo
 * @param {string} clip
 */
export function zoomArguments(photo, clip) {
  const zoom = `1+0.06*(1-cos(2*PI*on/${FRAMES}))`;
  const filter = [
    'scale=2880:-2:flags=lanczos', // zoompan moves in whole pixels: small ones, or the picture shakes
    `zoompan=z='${zoom}':x='(iw-iw/zoom)/2':y='(ih-ih/zoom)/2':d=${FRAMES}:s=720x1280:fps=${FPS}`,
    'format=yuv420p',
  ].join(',');
  const input = ['-loglevel', 'error', '-y', '-i', photo, '-vf', filter];
  const output = ['-frames:v', String(FRAMES), '-an', '-c:v', 'libx264', '-crf', '20'];
  return [...input, ...output, '-movflags', '+faststart', clip];
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const dir = join(homedir(), 'motion-spike');
  mkdirSync(join(dir, 'clips'), { recursive: true });
  for (const name of Object.keys(PHOTOS)) {
    const photo = join(dir, 'photos', `${name}.jpg`);
    if (!existsSync(photo)) {
      process.stdout.write(`${name}: no photo yet\n`);
      continue;
    }
    const start = performance.now();
    const clip = join(dir, 'clips', `${name}-ffmpeg.mp4`);
    execFileSync('ffmpeg', zoomArguments(photo, clip), { stdio: 'inherit' });
    process.stdout.write(`${name}: ${((performance.now() - start) / 1000).toFixed(1)} s\n`);
  }
}

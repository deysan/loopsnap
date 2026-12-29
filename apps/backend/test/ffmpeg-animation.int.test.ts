import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Logger } from '@nestjs/common';
import sharp from 'sharp';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AnimationRequest } from '../src/animations/providers/animation.provider.js';
import { FfmpegAnimationProvider } from '../src/animations/providers/ffmpeg-animation.provider.js';
import { MAX_CLIP, type Size } from '../src/animations/providers/ffmpeg-recipes.js';
import type { RunFfmpeg } from '../src/animations/providers/run-ffmpeg.js';
import {
  type ContractScenario,
  describeAnimationProvider,
} from '../src/animations/providers/testing/animation-provider.contract.js';
import {
  containerRunner,
  probe,
  pullFfmpeg,
  readFirstFrameAsBt709,
  readFrames,
} from './support/ffmpeg-container.js';

/** Small clips: the same recipes, but in a fraction of the time. */
const SMALL: Size = { width: 90, height: 160 };
const TIMEOUT_MS = 30_000;

/** A photo with details everywhere, so that every movement can be seen. */
async function drawPhoto(width: number, height: number): Promise<Buffer> {
  const dots = Array.from({ length: 60 }, (_, i) => {
    const [x, y] = [(i * 37) % 100, (i * 61) % 100];
    return `<circle cx="${x}%" cy="${y}%" r="${2 + (i % 5)}%" fill="hsl(${i * 47}, 70%, ${20 + ((i * 13) % 60)}%)"/>`;
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#456"/>${dots.join('')}</svg>`;
  return sharp(Buffer.from(svg)).webp().toBuffer();
}

const QUARTERS = [
  [30, 180, 60],
  [200, 40, 40],
  [40, 70, 200],
  [230, 180, 40],
];

/** A photo of four plain colours. */
async function drawQuarters(width: number, height: number): Promise<Buffer> {
  const rects = QUARTERS.map(
    (colour, i) =>
      `<rect x="${50 * (i % 2)}%" y="${50 * Math.floor(i / 2)}%" width="50%" height="50%" fill="rgb(${colour.join()})"/>`,
  );
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${rects.join('')}</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

/** The mean difference of two grey pictures, in percent of the way from black to white. */
function difference(a: Buffer, b: Buffer): number {
  return (
    (100 * a.reduce((sum, value, i) => sum + Math.abs(value - (b[i] ?? 0)), 0)) / 255 / a.length
  );
}

/** That the clip moves, and that the step from its last frame to the first one is like the others. */
async function expectLoop(clip: string): Promise<void> {
  const frames = await readFrames(root, clip);
  expect(frames).toHaveLength(72);
  // The steps of an endless loop. The last one is the seam.
  const steps = frames.map((frame, i) => difference(frame, frames[(i + 1) % 72] ?? frame));
  const around = [...steps.slice(-4, -1), ...steps.slice(0, 3)];
  // Under 0.02 % is noise of the compression.
  expect(steps.at(-1)).toBeLessThanOrEqual(2 * Math.max(0.02, ...around));

  // A still picture would close perfectly, too.
  const [first = Buffer.alloc(0)] = frames;
  expect(Math.max(...frames.map((frame) => difference(frame, first)))).toBeGreaterThan(1);
}

let root: string;
let provider: FfmpegAnimationProvider;

function create(options: { run?: RunFfmpeg; maxSize?: Size } = {}): FfmpegAnimationProvider {
  provider = new FfmpegAnimationProvider({
    root,
    run: containerRunner(root),
    maxSize: SMALL,
    ...options,
  });
  return provider;
}

/**
 * Without the loss of the compression. In a clip as small as `SMALL` that loss is bigger than the
 * movement around the seam, so it would hide what the recipe does. Full-size clips keep their quality.
 */
const lossless: RunFfmpeg = (args, signal) =>
  containerRunner(root)(args.with(args.indexOf('-crf') + 1, '0'), signal);

/** Makes a clip and stores it where the container can read it. */
async function makeClip(
  request: Pick<AnimationRequest, 'image' | 'preset'>,
  options: { run?: RunFfmpeg; maxSize?: Size } = {},
): Promise<string> {
  const job = await create(options).submit({ ...request, prompt: null, model: null });
  await vi.waitFor(
    async () => expect(await provider.getStatus(job)).toEqual({ state: 'completed' }),
    { timeout: 60_000, interval: 50 },
  );
  const file = join(root, 'result.mp4');
  await writeFile(file, (await provider.fetchResult(job)).video);
  return file;
}

beforeAll(pullFfmpeg, 5 * 60_000);

beforeEach(async () => {
  // On macOS the temp folder is a link, which Docker does not follow.
  root = await realpath(await mkdtemp(join(tmpdir(), 'loopsnap-ffmpeg-int-')));
  vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
});

afterEach(async () => {
  await provider.close();
  await rm(root, { recursive: true, force: true });
  vi.restoreAllMocks();
});

const endless = ['-re', '-f', 'lavfi', '-i', 'testsrc=size=64x64', '-f', 'null', '-'];
/** What the container really runs in each scenario. */
const ARGUMENTS: Record<ContractScenario, (args: string[]) => string[]> = {
  works: (args) => args,
  fails: (args) => args.with(-1, join(root, 'missing-folder', 'clip.mp4')),
  'no-result': () => ['-version'],
  runs: () => endless,
};

describeAnimationProvider(
  'FfmpegAnimationProvider with ffmpeg 7.1',
  {
    setup: async (scenario) => ({
      provider: create({
        run: (args, signal) => containerRunner(root)(ARGUMENTS[scenario](args), signal),
      }),
      request: {
        image: await drawPhoto(90, 160),
        preset: 'slow_zoom',
        prompt: 'my secret garden',
        model: null,
      },
    }),
  },
  TIMEOUT_MS,
);

describe('the clips of ffmpeg', () => {
  const photos = new Map<string, Buffer>();

  beforeAll(async () => {
    photos.set('tall', await drawPhoto(1080, 1920));
    photos.set('wide', await drawPhoto(1920, 1080));
    photos.set('square', await drawPhoto(1000, 1000));
    photos.set('extremely wide', await drawPhoto(2000, 40));
  });

  afterAll(() => photos.clear());

  describe.each(['slow_zoom', 'parallax'] as const)('%s', (preset) => {
    it.each([
      ['tall', 90, 160],
      ['wide', 90, 50],
      ['square', 90, 90],
      ['extremely wide', 90, 32],
    ])(
      'makes a loop in the shape of a %s photo',
      async (shape, width, height) => {
        const image = photos.get(shape) ?? Buffer.alloc(0);

        const clip = await makeClip({ image, preset }, { run: lossless });

        const { streams, format } = await probe(root, clip);
        // One stream: no sound.
        expect(streams).toHaveLength(1);
        expect(streams[0]).toMatchObject({
          codec_name: 'h264',
          pix_fmt: 'yuv420p',
          r_frame_rate: '24/1',
          nb_frames: '72',
          width,
          height,
        });
        expect(Number(format.duration)).toBeCloseTo(3, 2);

        await expectLoop(clip);
      },
      TIMEOUT_MS,
    );

    it('shows the colours of the photo, as BT.709', { timeout: TIMEOUT_MS }, async () => {
      const image = await drawQuarters(720, 1280);

      const clip = await makeClip({ image, preset });

      expect((await probe(root, clip)).streams[0]).toMatchObject({
        color_space: 'bt709',
        color_primaries: 'bt709',
        color_transfer: 'bt709',
        color_range: 'tv',
      });
      const { width, height } = SMALL;
      const frame = await readFirstFrameAsBt709(root, clip);
      QUARTERS.forEach((colour, i) => {
        // The middle of each quarter: in "Parallax" it is on the card.
        const [x, y] = [width * (0.25 + 0.5 * (i % 2)), height * (0.25 + 0.5 * Math.floor(i / 2))];
        const start = 3 * (Math.floor(y) * width + Math.floor(x));
        const seen = [...frame.subarray(start, start + 3)];
        // BT.601 would be off by more than 20 in the green.
        const off = Math.max(...colour.map((value, c) => Math.abs(value - (seen[c] ?? 0))));
        expect(off, `${colour.join()} became ${seen.join()}`).toBeLessThanOrEqual(6);
      });
    });

    it('closes in its full size and real quality', { timeout: 70_000 }, async () => {
      const image = photos.get('tall') ?? Buffer.alloc(0);

      const clip = await makeClip({ image, preset }, { maxSize: MAX_CLIP });

      expect((await probe(root, clip)).streams[0]).toMatchObject({ width: 720, height: 1280 });
      await expectLoop(clip);
    });
  });
});

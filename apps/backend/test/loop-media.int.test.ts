import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Logger } from '@nestjs/common';
import sharp, { type Sharp } from 'sharp';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { markPlace } from '../src/animations/media/ai-mark.js';
import {
  LoopMedia,
  type LoopMediaOptions,
  type MediaFiles,
} from '../src/animations/media/loop-media.js';
import { difference, MEASURE } from '../src/animations/media/measure-loop.js';
import { MAX_GIF_BYTES, MAX_MP4_BYTES } from '../src/animations/media/media-recipes.js';
import {
  clipSize,
  MAX_CLIP,
  RECIPES,
  type Size,
} from '../src/animations/providers/ffmpeg-recipes.js';
import { fillFrame } from '../src/animations/providers/fill-frame.js';
import { openPhoto } from '../src/animations/providers/photo.js';
import type { RunFfmpeg } from '../src/animations/providers/run-ffmpeg.js';
import { drawPhoto, drawQuarters, expectLoop, expectQuarters } from './support/clips.js';
import {
  containerRunner,
  probe,
  pullFfmpeg,
  readFirstFrameAsBt709,
  readFrames,
} from './support/ffmpeg-container.js';

// The three files of a loop, made by a real ffmpeg from clips that are drawn here or lie in the repo.

const TALL: Size = { width: 1080, height: 1920 };
/** Small files: the same recipes, but in a fraction of the time. */
const SMALL: Size = { width: 90, height: 160 };
const never = new AbortController().signal;

let root: string;
const fileOf = (type: string) => join(root, `${randomUUID()}.${type}`);
const ffmpeg = (args: string[]) => containerRunner(root)(['-loglevel', 'error', ...args], never);

/** In a clip as small as `SMALL` the loss of the compression is bigger than the movement at the seam. */
const lossless: RunFfmpeg = (args, signal) =>
  containerRunner(root)(
    args.includes('-crf') ? args.with(args.indexOf('-crf') + 1, '0') : args,
    signal,
  );

const make = (
  clip: Buffer,
  photo: Size,
  { isLoop = false, ...options }: LoopMediaOptions & { isLoop?: boolean } = {},
): Promise<MediaFiles> =>
  new LoopMedia({ root, run: containerRunner(root), ...options }).make(
    clip,
    photo,
    { isLoop },
    never,
  );

/** Puts a file where the container can read it. */
async function store(file: Buffer, type = 'mp4'): Promise<string> {
  const path = fileOf(type);
  await writeFile(path, file);
  return path;
}

/** A clip of 24 frames a second from pictures or anything else that ffmpeg can read. */
async function encode(input: string[], seconds = 3, more: string[] = []): Promise<Buffer> {
  const out = fileOf('mp4');
  const quality = ['-r', '24', '-pix_fmt', 'yuv420p', '-preset', 'ultrafast', '-crf', '4'];
  await ffmpeg([...input, '-t', String(seconds), ...quality, ...more, out]);
  return readFile(out);
}

/** A clip in which nothing moves, as a model with BT.601 would make it. */
const still = async (picture: Buffer) =>
  encode(['-loop', '1', '-framerate', '24', '-i', await store(picture, 'png')]);

/** A clip that slides over a photo and never comes back, so that it does not close. */
async function slide({ width, height }: Size, seconds = 3): Promise<Buffer> {
  // Whole pixels in every frame, or it would stop and jump.
  const speed = Math.ceil(width / 240);
  const picture = await store(await drawPhoto(3 * width, height), 'webp');
  const crop = `crop=${width}:${height}:x='${speed}*n':y=0`;
  return encode(['-loop', '1', '-framerate', '24', '-i', picture, '-vf', crop], seconds);
}

const plain = (size: Size, background: string) =>
  sharp({ create: { ...size, channels: 3, background } })
    .png()
    .toBuffer();

beforeAll(pullFfmpeg, 5 * 60_000);

beforeAll(async () => {
  // On macOS the temp folder is a link, which Docker does not follow.
  root = await realpath(await mkdtemp(join(tmpdir(), 'loopsnap-media-int-')));
});

beforeEach(() => {
  vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
});

afterEach(() => vi.restoreAllMocks());
afterAll(() => rm(root, { recursive: true, force: true }));

describe('LoopMedia with ffmpeg 7.1', { timeout: 60_000 }, () => {
  describe('the clips of T-B.1', () => {
    const fixture = (name: string) =>
      readFile(join(import.meta.dirname, 'fixtures', 'motion', `${name}.mp4`));

    it('refuses the hard cut of H3', async () => {
      await expect(make(await fixture('coffee-h3'), TALL)).rejects.toMatchObject({
        reason: 'hard_cut',
      });
    });

    it.each(['coffee-omni', 'cat-omni'])('accepts %s, and closes it', async (name) => {
      const { mp4 } = await make(await fixture(name), TALL);

      await expectLoop(root, await store(mp4), 60);
    });
  });

  it('accepts a good clip with high numbers, like the lake of T-B.1', async () => {
    // In each step a few more pixels get lighter: 0.05 %, and once six times as many.
    const { width, height } = MEASURE;
    const frame = Buffer.alloc(width * height, 100);
    let lit = 0;
    const frames = Array.from({ length: 72 }, (_, index) => {
      const count = index === 0 ? 0 : index === 32 ? 6 * 147 : 147;
      frame.fill(150, lit, (lit += count));
      return Buffer.from(frame);
    });
    const steps = frames.slice(1).map((next, i) => difference(frames[i] ?? next, next));
    expect(Math.max(...steps) / (steps[0] ?? 0)).toBeCloseTo(6, 1);
    const raw = await store(Buffer.concat(frames), 'raw');
    const input = ['-f', 'rawvideo', '-pix_fmt', 'gray', '-s', `${width}x${height}`];
    const clip = await encode([...input, '-r', '24', '-i', raw]);

    await expect(make(clip, TALL, { maxSize: SMALL })).resolves.toBeDefined();
  });

  describe('the seam', () => {
    it('of a clip that does not close is like the steps around it', async () => {
      const clip = await slide(SMALL);
      await expect(expectLoop(root, await store(clip))).rejects.toThrow();

      const { mp4 } = await make(clip, TALL, { maxSize: SMALL, run: lossless });

      // The last half second has gone into the first one.
      await expectLoop(root, await store(mp4), 60);
    });

    it('is as good in the full size and real quality', async () => {
      const { mp4, gif } = await make(await slide(MAX_CLIP), TALL);

      await expectLoop(root, await store(mp4), 60);
      expect(mp4.length).toBeLessThan(MAX_MP4_BYTES);
      expect(gif.length).toBeLessThan(MAX_GIF_BYTES);
    });

    it.each([0.125, 0.25])(
      'is the same when the video starts %f s later than the sound',
      async (delay) => {
        const clip = await slide(SMALL);
        const late = fileOf('mp4');
        await ffmpeg([
          ...['-itsoffset', String(delay), '-i', await store(clip), '-f', 'lavfi', '-i', 'sine'],
          ...['-map', '0:v', '-map', '1:a', '-t', '3.5', '-c:v', 'copy', late],
        ]);
        const { streams } = await probe(root, late);
        expect(streams.map(({ start_time }) => Number(start_time))).toEqual([delay, 0]);
        const options = { maxSize: SMALL, run: lossless };

        const { mp4 } = await make(await readFile(late), TALL, options);

        const file = await store(mp4);
        await expectLoop(root, file, 60);
        // The same pictures as without the delay, so nothing is repeated or left out.
        const expected = await store((await make(clip, TALL, options)).mp4);
        expect(await readFrames(root, file)).toEqual(await readFrames(root, expected));
      },
    );

    it('of a clip of ffmpeg stays as it is, with all its frames', async () => {
      const out = fileOf('mp4');
      const photo = await store(await drawPhoto(720, 1280), 'webp');
      await containerRunner(root)(RECIPES.slow_zoom({ photo, clip: out, ...MAX_CLIP }), never);

      const { mp4 } = await make(await readFile(out), TALL, { isLoop: true });

      await expectLoop(root, await store(mp4), 72);
      // Not blended and not moved: the same pictures.
      const [before, after] = [
        await readFrames(root, out),
        await readFrames(root, await store(mp4)),
      ];
      const off = before.map((frame, i) => difference(frame, after[i] ?? Buffer.alloc(0)));
      expect(Math.max(...off)).toBeLessThan(0.5);
    });
  });

  describe('the shape', () => {
    it.each([
      ['square', 1000, 1000, [720, 720]],
      ['4:5', 1080, 1350, [720, 900]],
      ['3:2', 1500, 1000, [720, 480]],
      ['16:9', 1920, 1080, [720, 404]],
      ['uneven', 1333, 777, [720, 418]],
      ['taller than 9:16', 700, 2000, [448, 1280]],
      ['extremely wide', 4000, 40, [720, 32]],
    ])('of a filled %s photo comes back without the filling', async (_name, w, h, size) => {
      const photo = { width: w, height: h };
      const frame = w > h ? { width: 1280, height: 720 } : MAX_CLIP;
      const inside = clipSize(photo, frame);
      // Magenta around a green photo, so that every trace of the filling shows.
      const filled = await sharp(await plain(frame, '#ff00ff'))
        .composite([{ input: await plain(inside, '#208040'), gravity: 'centre' }])
        .png()
        .toBuffer();

      const { mp4, gif, poster } = await make(await still(filled), photo);

      const [width = 0, height = 0] = size;
      const file = await store(mp4);
      expect((await probe(root, file)).streams[0]).toMatchObject({ width, height });
      expect(await sharp(poster).metadata()).toMatchObject({ width, height });
      const small = await sharp(gif).metadata();
      expect(small.width).toBe(Math.min(480, width));
      expect(Math.abs(small.height - (small.width * height) / width)).toBeLessThanOrEqual(1);

      const pixels = await readFirstFrameAsBt709(root, file);
      let reddest = -255;
      for (let i = 0; i < pixels.length; i += 3) {
        reddest = Math.max(reddest, (pixels[i] ?? 0) - (pixels[i + 1] ?? 0));
      }
      // The green photo has -96 everywhere.
      expect(reddest).toBeLessThan(-80);
    });

    it.each([
      ['square', 1000, 1000],
      ['4:5', 1080, 1350],
      ['3:2', 1500, 1000],
      ['9:16, not filled', 1080, 1920],
    ])('of a %s photo has its corners where the photo has them', async (_name, w, h) => {
      const photo = { width: w, height: h };
      const image = await drawQuarters(w, h);
      const filled = (await fillFrame(await openPhoto(image), w > h)) ?? image;

      const { mp4 } = await make(await still(filled), photo);

      const file = await store(mp4);
      await expectQuarters(root, file, clipSize(photo));
      await expectQuarters(root, file, clipSize(photo), 0.02);
    });

    it('does not get wider or narrower', async () => {
      // A circle stays a circle.
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="1280"><rect width="100%" height="100%" fill="#222"/><circle cx="360" cy="640" r="200" fill="#ddd"/></svg>`;
      const clip = await still(await sharp(Buffer.from(svg)).png().toBuffer());

      const { poster } = await make(clip, { width: 1000, height: 1000 });

      const { data, info } = await sharp(poster)
        .greyscale()
        .raw()
        .toBuffer({ resolveWithObject: true });
      const isLight = (x: number, y: number) =>
        (data[info.channels * (y * info.width + x)] ?? 0) > 128;
      const line = Array.from({ length: 720 }, (_, i) => i);
      const across = line.filter((x) => isLight(x, 360)).length;
      const down = line.filter((y) => isLight(360, y)).length;
      expect(Math.abs(across - down)).toBeLessThanOrEqual(2);
      expect(across).toBeGreaterThan(395);
    });
  });

  describe('the files', () => {
    const SECRET = 'my secret garden';
    let made: MediaFiles;
    let mp4: string;

    beforeAll(async () => {
      const picture = await store(await drawQuarters(720, 1280), 'png');
      const clip = await encode(
        ['-loop', '1', '-framerate', '24', '-i', picture, '-f', 'lavfi', '-i', 'sine'],
        3,
        [
          '-metadata',
          `title=${SECRET}`,
          '-metadata',
          'location=+48.2082+016.3738/',
          '-movflags',
          'use_metadata_tags',
        ],
      );
      expect(clip.includes(SECRET)).toBe(true);
      expect(clip.includes('+48.2082')).toBe(true);
      const { streams } = await probe(root, await store(clip));
      expect(streams.map((stream) => stream.codec_type)).toEqual(['video', 'audio']);
      made = await make(clip, TALL);
      mp4 = await store(made.mp4);
    }, 60_000);

    it('are an MP4 for the web: H.264, no sound, and its index first', async () => {
      const { streams, format } = await probe(root, mp4);

      expect(streams).toHaveLength(1);
      expect(streams[0]).toMatchObject({
        codec_name: 'h264',
        pix_fmt: 'yuv420p',
        r_frame_rate: '24/1',
        nb_frames: '60',
        color_space: 'bt709',
        color_primaries: 'bt709',
        color_transfer: 'bt709',
        color_range: 'tv',
      });
      expect(Number(format.duration)).toBeCloseTo(2.5, 2);
      expect(made.mp4.indexOf('moov')).toBeGreaterThan(0);
      expect(made.mp4.indexOf('moov')).toBeLessThan(made.mp4.indexOf('mdat'));
    });

    it('have the colours of the photo', () => expectQuarters(root, mp4, MAX_CLIP));

    it('have no metadata', () => {
      for (const file of Object.values(made) as Buffer[]) {
        expect(file.includes(SECRET)).toBe(false);
        expect(file.includes('+48.2082')).toBe(false);
      }
    });

    it('are a still picture that is the first frame of the MP4', async () => {
      const { data, info } = await sharp(made.poster).raw().toBuffer({ resolveWithObject: true });

      expect((await sharp(made.poster).metadata()).format).toBe('jpeg');
      expect(info).toMatchObject({ ...MAX_CLIP, channels: 3 });
      expect(difference(data, await readFirstFrameAsBt709(root, mp4))).toBeLessThan(1);
    });

    it('are a GIF that repeats for ever, with 12 pictures a second', async () => {
      const { format, width, pages, loop, delay } = await sharp(made.gif).metadata();

      expect({ format, width, pages, loop }).toEqual({
        format: 'gif',
        width: 480,
        pages: 30,
        loop: 0,
      });
      expect(delay?.reduce((sum, ms) => sum + ms, 0)).toBeCloseTo(2_500, -2);
    });
  });

  it.each([
    ['light', '#f8f8f8'],
    ['dark', '#080808'],
  ])('has the mark "AI" in every picture of a %s GIF, and nowhere else', async (name, colour) => {
    const photo = { width: 1000, height: 1000 };

    const { gif, poster } = await make(await still(await plain(photo, colour)), photo);

    /** How much of the corner is light and how much dark. */
    const look = async (picture: Sharp, size: number) => {
      const { x: left, y: top, width, height } = markPlace({ width: size, height: size });
      const grey = await picture
        .extract({ left, top, width, height })
        .flatten()
        .greyscale()
        .raw()
        .toBuffer();
      const share = (test: (value: number) => boolean) =>
        [...grey].filter(test).length / grey.length;
      return { light: share((value) => value > 200), dark: share((value) => value < 110) };
    };
    const { pages = 0 } = await sharp(gif).metadata();
    expect(pages).toBe(30);
    for (let page = 0; page < pages; page += 1) {
      const { light, dark } = await look(sharp(gif, { page }), 480);
      expect(light).toBeGreaterThan(0.08);
      expect(dark).toBeGreaterThan(0.4);
    }
    // The still picture is the first frame of the MP4.
    const { light, dark } = await look(sharp(poster), 720);
    expect([light, dark]).toEqual(name === 'light' ? [1, 0] : [0, 1]);
  });

  describe('the length', () => {
    it('of one second is too short', async () => {
      await expect(make(await slide(SMALL, 1), TALL, { maxSize: SMALL })).rejects.toMatchObject({
        reason: 'too_short',
      });
    });

    it('is 4 seconds at most', async () => {
      const clip = await slide(SMALL, 6);

      const { mp4 } = await make(clip, TALL, { maxSize: SMALL, run: lossless });

      await expectLoop(root, await store(mp4), 96);
    });
  });

  it('does not blame a clip that ffmpeg cannot read', async () => {
    const broken = Buffer.concat([Buffer.from('\0\0\0\x20ftypisom'), Buffer.alloc(200)]);

    await expect(make(broken, TALL)).rejects.toMatchObject({
      name: 'FfmpegError',
      reason: 'ffmpeg_failed',
    });
  });
});

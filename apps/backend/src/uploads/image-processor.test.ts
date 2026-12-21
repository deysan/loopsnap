import { deflateSync } from 'node:zlib';

import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import sharp, { type Sharp } from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { IMAGE_TOO_LARGE, ImageProcessor, MAX_EDGE, UNSUPPORTED_IMAGE } from './image-processor.js';

const processor = new ImageProcessor();
const EXIF_HEADER = Buffer.from('Exif\0\0', 'latin1');

function solid(width: number, height: number): Sharp {
  return sharp({ create: { width, height, channels: 3, background: '#c33' } });
}

/** A PNG whose header claims `size` × `size` pixels but whose data is a few bytes. */
function hugeHeaderPng(size: number): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    // The CRC is not checked before the pixel limit is, so zeros are enough here.
    return Buffer.concat([length, Buffer.from(type, 'latin1'), data, Buffer.alloc(4)]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.writeUInt8(8, 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.alloc(1024))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

async function rejection(input: Buffer): Promise<BadRequestException> {
  const error: unknown = await processor.toWebp(input).catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(BadRequestException);
  return error as BadRequestException;
}

describe('ImageProcessor.toWebp', () => {
  it.each([
    ['JPEG', () => solid(8, 6).jpeg().toBuffer()],
    ['PNG', () => solid(8, 6).png().toBuffer()],
    ['WebP', () => solid(8, 6).webp().toBuffer()],
    ['GIF', () => solid(8, 6).gif().toBuffer()],
  ])('turns a %s into a WebP of the same size', async (_name, make) => {
    const output = await processor.toWebp(await make());
    const meta = await sharp(output).metadata();
    expect(meta).toMatchObject({ format: 'webp', width: 8, height: 6 });
  });

  it.each([
    ['a text file', Buffer.from('This is a text file, not a photo.\n')],
    ['an empty file', Buffer.alloc(0)],
    [
      'an SVG drawing',
      Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>1</script></svg>',
      ),
    ],
  ])('refuses %s as not a supported image', async (_name, input) => {
    expect((await rejection(input)).message).toBe(UNSUPPORTED_IMAGE);
  });

  it.each([
    ['JPEG', (image: Sharp) => image.jpeg()],
    ['PNG', (image: Sharp) => image.png()],
    ['WebP', (image: Sharp) => image.webp()],
    ['GIF', (image: Sharp) => image.gif()],
  ])('refuses a truncated %s, early or late in the file', async (_name, encode) => {
    const whole = await encode(solid(300, 200)).toBuffer();
    for (const length of [20, Math.floor(whole.length / 2)]) {
      expect((await rejection(whole.subarray(0, length))).message, `${length} bytes`).toBe(
        UNSUPPORTED_IMAGE,
      );
    }
  });

  it('refuses a TIFF, a real image of a format we do not take', async () => {
    const tiff = await solid(8, 6).tiff().toBuffer();
    expect((await rejection(tiff)).message).toBe(UNSUPPORTED_IMAGE);
  });

  it('refuses a small file that claims 30 000 × 30 000 pixels, without decoding it', async () => {
    const started = performance.now();
    expect((await rejection(hugeHeaderPng(30_000))).message).toBe(IMAGE_TOO_LARGE);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it('drops EXIF data, GPS included', async () => {
    const jpeg = await solid(20, 10)
      .jpeg()
      .withExif({
        IFD0: { Copyright: 'Ada' },
        IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '51/1 30/1 0/1' },
      })
      .toBuffer();
    expect(jpeg.includes(EXIF_HEADER)).toBe(true);

    const output = await processor.toWebp(jpeg);
    expect(output.includes(EXIF_HEADER)).toBe(false);
    const meta = await sharp(output).metadata();
    expect(meta.exif).toBeUndefined();
    expect(meta.xmp).toBeUndefined();
  });

  it('turns an image upright from its EXIF orientation', async () => {
    // Stored 20 wide and 10 high; orientation 6 means "rotate 90° clockwise to view".
    const jpeg = await solid(20, 10).jpeg().withMetadata({ orientation: 6 }).toBuffer();
    expect((await sharp(jpeg).metadata()).orientation).toBe(6);

    const meta = await sharp(await processor.toWebp(jpeg)).metadata();
    expect(meta).toMatchObject({ width: 10, height: 20 });
    expect(meta.orientation).toBeUndefined();
  });

  it(`shrinks a large image to ${MAX_EDGE} px on its longest edge`, async () => {
    const meta = await sharp(
      await processor.toWebp(await solid(4000, 1000).png().toBuffer()),
    ).metadata();
    expect(meta).toMatchObject({ width: MAX_EDGE, height: 512 });
  });

  it('keeps an animated GIF animated', async () => {
    const frames = await Promise.all(
      ['#c33', '#3c3', '#33c'].map((colour) =>
        sharp({ create: { width: 6, height: 6, channels: 3, background: colour } })
          .png()
          .toBuffer(),
      ),
    );
    const gif = await sharp(frames, { join: { animated: true } })
      .gif({ loop: 0 })
      .toBuffer();
    expect((await sharp(gif, { animated: true }).metadata()).pages).toBe(3);

    const meta = await sharp(await processor.toWebp(gif), { animated: true }).metadata();
    expect(meta).toMatchObject({ format: 'webp', pages: 3, width: 6 });
  });

  describe('failures that are not the file', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    /** Makes the WebP encoding step fail with `message`, as a libvips fault would. */
    function failEncodingWith(message: string): void {
      vi.spyOn(sharp.prototype, 'toBuffer').mockRejectedValue(new Error(message));
    }

    it('answers a time-out with 503, not "not an image"', async () => {
      const input = await solid(8, 6).png().toBuffer();
      failEncodingWith('timeout: 42% complete');
      const error: unknown = await processor.toWebp(input).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(ServiceUnavailableException);
    });

    it('rethrows a server-side fault unchanged, so it becomes a logged 500', async () => {
      const input = await solid(8, 6).png().toBuffer();
      failEncodingWith('vips_region_buffer: out of memory');
      await expect(processor.toWebp(input)).rejects.toThrow('out of memory');
      await expect(processor.toWebp(input)).rejects.not.toBeInstanceOf(BadRequestException);
    });
  });
});

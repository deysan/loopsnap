import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import sharp from 'sharp';

/** Formats we accept, as sharp names them after reading the file's own bytes. */
const ACCEPTED_FORMATS = new Set(['jpeg', 'png', 'webp', 'gif']);

/** Most pixels we decode (all frames of an animation together); about 7700 × 5200. */
export const MAX_INPUT_PIXELS = 40_000_000;
/** Longest edge of a stored image. Smaller images keep their size. */
export const MAX_EDGE = 2048;
const WEBP_QUALITY = 82;
const TIMEOUT_SECONDS = 10;

export const UNSUPPORTED_IMAGE = 'The file is not a supported image (JPEG, PNG, WebP or GIF)';
export const IMAGE_TOO_LARGE = `The image is too large (at most ${MAX_INPUT_PIXELS / 1_000_000} megapixels)`;
export const PROCESSING_BUSY = 'The image could not be processed in time, please try again';

/**
 * How sharp (libvips) reports input it cannot read: an unknown format, a corrupt or truncated
 * header, or a decoder error of one of the accepted formats. sharp has no error codes, only
 * messages, so these patterns come from its real answers to broken files (tests cover each one).
 */
const BAD_INPUT =
  /^Input (buffer|Buffer|file)|unsupported image format|corrupt|premature end|unexpected end|VipsJpeg|vipspng|libpng|gifload|webpload|webp: /i;
const PIXEL_LIMIT = /pixel limit/i;
const TIMEOUT = /^timeout/i;

/**
 * Turns an uploaded file into the image we store (ADR 0006): the format is read from the bytes,
 * never from the file name or the client's `Content-Type`; the image is decoded under a pixel
 * limit, turned upright, shrunk to `MAX_EDGE` and encoded as WebP without any metadata (EXIF,
 * GPS, XMP, ICC), so every stored file is one we wrote. Animated GIFs stay animated.
 *
 * sharp works on libuv's thread pool, so this does not block the event loop.
 *
 * @throws BadRequestException (400) when the bytes are not an accepted image or are too large.
 * @throws ServiceUnavailableException (503) when encoding takes longer than the time limit
 *   (a busy server more than a bad file: at most 5 MiB and 40 MP get here).
 * Any other sharp failure is ours, not the client's: it is rethrown, so Nest logs it as a 500.
 */
@Injectable()
export class ImageProcessor {
  private readonly logger = new Logger(ImageProcessor.name);

  async toWebp(input: Buffer): Promise<Buffer> {
    if (input.length === 0) throw new BadRequestException(UNSUPPORTED_IMAGE);

    // `limitInputPixels` is checked from the header, before any pixel is decoded, so a small
    // file that claims huge dimensions fails here without allocating them.
    const image = sharp(input, {
      animated: true,
      limitInputPixels: MAX_INPUT_PIXELS,
      failOn: 'error',
    });

    try {
      const { format } = await image.metadata();
      // SVG is refused on purpose: it is XML and can carry scripts.
      if (!ACCEPTED_FORMATS.has(format)) throw new BadRequestException(UNSUPPORTED_IMAGE);

      return await image
        .rotate()
        .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: WEBP_QUALITY })
        .timeout({ seconds: TIMEOUT_SECONDS })
        .toBuffer();
    } catch (error) {
      if (error instanceof BadRequestException || !(error instanceof Error)) throw error;
      if (PIXEL_LIMIT.test(error.message)) throw new BadRequestException(IMAGE_TOO_LARGE);
      if (BAD_INPUT.test(error.message)) throw new BadRequestException(UNSUPPORTED_IMAGE);
      if (TIMEOUT.test(error.message)) {
        this.logger.warn(
          `Image encoding timed out after ${TIMEOUT_SECONDS} s (${input.length} bytes)`,
        );
        throw new ServiceUnavailableException(PROCESSING_BUSY);
      }
      throw error;
    }
  }
}

import sharp from 'sharp';

import { clipSize, type Size } from './ffmpeg-recipes.js';
import type { Photo } from './photo.js';

const TALL: Size = { width: 720, height: 1280 };
const WIDE: Size = { width: 1280, height: 720 };
/** Strong enough that the filling shows no second copy of the subject. */
const BLUR = 60;

/**
 * The photo in the middle of the frame of a model that makes only 9:16 and 16:9. Around it is the photo
 * itself, mirrored at its edges and blurred, so that there is no hard line. `LoopMedia` cuts the filling
 * off the clip again.
 *
 * Undefined when the photo has the shape of the frame already.
 */
export async function fillFrame(photo: Photo, isWide: boolean): Promise<Buffer | undefined> {
  const frame = isWide ? WIDE : TALL;
  const size = clipSize(photo, frame);
  if (size.width === frame.width && size.height === frame.height) return undefined;

  const middle = await photo.picture
    .clone()
    .resize({ ...size, fit: 'cover' })
    .png()
    .toBuffer();
  // Whole numbers: all sides are even.
  const left = (frame.width - size.width) / 2;
  const top = (frame.height - size.height) / 2;
  // In two steps: sharp blurs before it extends, whatever the order of the calls.
  const mirrored = await sharp(middle)
    .extend({ left, right: left, top, bottom: top, extendWith: 'mirror' })
    .png()
    .toBuffer();
  return sharp(mirrored)
    .blur(BLUR)
    .composite([{ input: middle, left, top }])
    .png()
    .toBuffer();
}

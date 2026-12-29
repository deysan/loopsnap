import sharp, { type Sharp } from 'sharp';

import { MAX_INPUT_PIXELS } from '../../uploads/image-processor.js';

export interface Photo {
  /** The first frame, upright, without metadata, and white where it was transparent. */
  picture: Sharp;
  width: number;
  height: number;
}

/** Opens a stored photo for a provider. Rejects when the bytes are not a picture. */
export async function openPhoto(image: Buffer): Promise<Photo> {
  const source = sharp(image, { limitInputPixels: MAX_INPUT_PIXELS });
  const { autoOrient } = await source.metadata();
  return { picture: source.autoOrient().flatten({ background: 'white' }), ...autoOrient };
}

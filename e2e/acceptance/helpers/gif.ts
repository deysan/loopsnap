// Code inside evaluate() runs in the browser, so this file needs the DOM types.
/// <reference lib="dom" />

import type { Page } from '@playwright/test';

export interface PictureFacts {
  width: number;
  height: number;
  /** How often it plays; `Infinity` for ever. */
  repetitions: number;
  /** For each picture in the file: which corners have white in them, and whether the middle has. */
  white: { corners: string[]; isInMiddle: boolean }[];
}

/**
 * Decodes every picture of a GIF, or the one of a still picture, and looks for the mark "AI". The clip
 * of the fake provider is a yellow square on blue, so white can only be the mark.
 *
 * The page must be one of the app: an empty one may not decode pictures.
 */
export const readPictures = (page: Page, file: Buffer, type: string): Promise<PictureFacts> =>
  page.evaluate(
    async ({ base64, type }) => {
      const data = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
      const decoder = new ImageDecoder({ data, type });
      await Promise.all([decoder.completed, decoder.tracks.ready]);
      const track = decoder.tracks.selectedTrack;
      if (!track) throw new Error('the file has no pictures');
      const facts: PictureFacts = {
        width: 0,
        height: 0,
        repetitions: track.repetitionCount,
        white: [],
      };
      for (let frameIndex = 0; frameIndex < track.frameCount; frameIndex += 1) {
        const { image } = await decoder.decode({ frameIndex });
        const { displayWidth: width, displayHeight: height } = image;
        const context = new OffscreenCanvas(width, height).getContext('2d');
        if (!context) throw new Error('no 2d canvas');
        context.drawImage(image, 0, 0);
        image.close();
        /** Looks at one of nine equal parts of the picture. */
        const hasWhite = (column: number, row: number) => {
          const [w, h] = [Math.floor(width / 3), Math.floor(height / 3)];
          const pixels = context.getImageData(column * w, row * h, w, h).data;
          for (let at = 0; at < pixels.length; at += 4) {
            if (pixels.subarray(at, at + 3).every((colour) => colour > 200)) return true;
          }
          return false;
        };
        const corners = {
          'top left': [0, 0],
          'top right': [2, 0],
          'bottom left': [0, 2],
          'bottom right': [2, 2],
        };
        facts.width = width;
        facts.height = height;
        facts.white.push({
          corners: Object.entries(corners)
            .filter(([, [column = 0, row = 0]]) => hasWhite(column, row))
            .map(([name]) => name),
          isInMiddle: hasWhite(1, 1),
        });
      }
      return facts;
    },
    { base64: file.toString('base64'), type },
  );

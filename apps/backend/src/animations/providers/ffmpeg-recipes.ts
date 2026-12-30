import type { FfmpegPreset } from './animation-presets.js';

/** What a recipe needs. `width` and `height` are the size of the clip, both even. */
export interface RecipeInput {
  /** Path of a picture that already has the size of the clip. */
  photo: string;
  /** Path of the MP4 to write. */
  clip: string;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

export const FPS = 24;
/** One full wave of the movement, so the frame after the last one is the first one: no jump. */
const FRAMES = 3 * FPS;

/** The clip fits into this. */
export const MAX_CLIP: Size = { width: 720, height: 1280 };
/** Below this the edge and the blur of "Parallax" have no room. Only for extremely long photos. */
export const MIN_EDGE = 32;

/**
 * Players take HD video as BT.709, but ffmpeg converts RGB with BT.601 and writes neither into the
 * file, so greens would look too dark. `TO_BT709` belongs to the `scale` that leaves RGB, and
 * `YUV_BT709` ends the chain with the tags.
 */
export const TO_BT709 = 'out_color_matrix=bt709:out_range=tv';
export const YUV_BT709 =
  'format=yuv420p,setparams=range=tv:colorspace=bt709:color_primaries=bt709:color_trc=bt709';

const OUTPUT = ['-an', '-c:v', 'libx264', '-crf', '20', '-movflags', '+faststart'];

/**
 * The size of the clip: the shape of the photo, as large as `max` allows. Small photos are scaled
 * up, so that the edge and the blur look the same on every photo. H.264 with 4:2:0 needs even sides.
 */
export function clipSize(photo: Size, max: Size = MAX_CLIP): Size {
  const scale = Math.min(max.width / photo.width, max.height / photo.height);
  const side = (length: number) => Math.max(MIN_EDGE, 2 * Math.floor((length * scale) / 2 + 1e-6));
  return { width: side(photo.width), height: side(photo.height) };
}

/** "Slow zoom": in and out by up to 12 %. */
function slowZoom({ photo, clip, width, height }: RecipeInput): string[] {
  const zoom = `1+0.06*(1-cos(2*PI*on/${FRAMES}))`;
  const filter = [
    // zoompan moves in whole pixels: they must be small, or the picture shakes.
    `scale=${4 * width}:-2:flags=lanczos:${TO_BT709}`,
    `zoompan=z='${zoom}':x='(iw-iw/zoom)/2':y='(ih-ih/zoom)/2':d=${FRAMES}:s=${width}x${height}:fps=${FPS}`,
    YUV_BT709,
  ].join(',');
  return [
    ...['-loglevel', 'error', '-y', '-i', photo, '-vf', filter],
    ...['-frames:v', String(FRAMES), ...OUTPUT, clip],
  ];
}

/**
 * "Parallax": the photo as a card that tilts in front of a large blurred copy of itself. The light
 * edge keeps the card visible on dark photos. The human chose these numbers from test clips (ADR 0011).
 */
function parallax({ photo, clip, width, height }: RecipeInput): string[] {
  // Drawn at twice the size and scaled down at the end: smooth edges.
  const w = 2 * width;
  const h = 2 * height;
  const wave = (name: 'sin' | 'cos', frame: string) => `${name}(2*PI*${frame}/${FRAMES})`;
  const sin = wave('sin', 'on');
  const cos = wave('cos', 'on');

  const corners = [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ].map(
    ([x, y], i) =>
      `x${i}='W/2+(${x})*W*0.405*(1+(${y})*0.030*${cos}+(${x})*0.035*${sin})+W*0.030*${sin}':` +
      `y${i}='H/2+(${y})*H*0.405*(1+(${x})*0.045*${sin}+(${y})*0.020*${cos})+H*0.010*${cos}'`,
  );
  const tilt = `perspective=${corners.join(':')}:sense=destination:eval=frame:interpolation=linear`;
  const drift = `x='(iw-ow)/2+${0.09 * w}*${wave('sin', 'n')}':y='(ih-oh)/2+${0.05 * w}*${wave('cos', 'n')}'`;

  const graph = [
    `[0]scale=${w}:${h}:flags=lanczos,format=gbrp,loop=${FRAMES - 1}:1,setpts=N/${FPS}/TB,split=2[a][b]`,
    // The background: larger, blurred, darker, and moving against the card.
    `[a]scale=${width}:${height},gblur=30,eq=brightness=-0.10:saturation=1.15,scale=${1.25 * w}:${1.25 * h}:flags=bicubic,crop=${w}:${h}:${drift},format=gbrp[back]`,
    // The card with its light edge. The mask cuts off the outer 6 pixels, so 6 of the 12 stay.
    `[b]format=yuv444p,drawbox=c=white@0.45:t=12,format=gbrp,${tilt}[card]`,
    `color=white:s=${w}x${h}:r=${FPS},format=gray,drawbox=c=black:t=6,${tilt},split=2[m][s]`,
    `[s]scale=${width / 2}:${height / 2},gblur=12,format=gray,geq=lum='lum(X,Y)*0.5',scale=${w}:${h},format=gbrp[shadow]`,
    `color=black:s=${w}x${h}:r=${FPS},format=gbrp[black]`,
    `[back][black][shadow]maskedmerge[under]`,
    `[m]format=gbrp[mask]`,
    `[under][card][mask]maskedmerge,scale=${width}:${height}:flags=area:${TO_BT709},${YUV_BT709}[v]`,
  ].join(';');

  return [
    // Without -framerate a photo is read at 25 fps, and the loop loses a frame at the seam.
    ...['-loglevel', 'error', '-y', '-framerate', String(FPS), '-i', photo],
    ...['-filter_complex', graph, '-map', '[v]'],
    ...['-frames:v', String(FRAMES), '-r', String(FPS), ...OUTPUT, clip],
  ];
}

/** The arguments for ffmpeg. */
export const RECIPES: Record<FfmpegPreset, (input: RecipeInput) => string[]> = {
  slow_zoom: slowZoom,
  parallax,
};

import { FPS, MIN_EDGE, type Size, TO_BT709, YUV_BT709 } from '../providers/ffmpeg-recipes.js';
import { MEASURE } from './measure-loop.js';

/** How many frames at the end fade out over the first ones: half a second. */
export const BLEND = FPS / 2;
/** 2 to 4 seconds (AB.24). */
export const MIN_FRAMES = 2 * FPS;
export const MAX_FRAMES = 4 * FPS;

/** "Under 2 MB" (AB.24). */
export const MAX_MP4_BYTES = 2_000_000;
/** "Under 8 MB" (AB.23). */
export const MAX_GIF_BYTES = 8_000_000;

/**
 * One after the other until the file is small enough. `crf` 18, not the usual 23: more loss makes the
 * first frame visibly different from the last one.
 */
export const MP4_STEPS = [
  { crf: 18, scale: 1 },
  { crf: 26, scale: 1 },
  { crf: 32, scale: 0.5 },
] as const;
/** The same for the width of the GIF. */
const GIF_WIDTHS = [480, 360, 240];

/** Of the filling and the soft edge of the photo, on each side. */
const BORDER = 2;

/** Only the first video stream, and MP4 whatever else the bytes look like. */
const input = (clip: string) => ['-loglevel', 'error', '-y', '-f', 'mp4', '-i', clip];

/**
 * The frames that both the check and the MP4 count. From the first picture on, not from the start of the
 * file: a video track can start later than the sound, and ffmpeg would fill that gap with copies of the
 * first picture, but not in both graphs.
 */
const FRAMES_OF_CLIP = `setpts=PTS-STARTPTS,fps=${FPS}`;

/**
 * The middle of the clip in the shape of the photo: `clipSize`, but as an expression of ffmpeg, because
 * only ffmpeg knows the size of the clip. It uses the photo, not the rounded size of our clip, or a line
 * of the filling stays at the edge.
 */
function cropToPhoto({ width, height }: Size): string {
  const scale = `min(iw/${width},ih/${height})`;
  const side = (length: number) => `max(${MIN_EDGE},${length}*${scale})-${2 * BORDER}`;
  return `crop=w='${side(width)}':h='${side(height)}'`;
}

/** Grey pictures for `findHardCut`, in one file. No more frames than a loop can use. */
export function framesRecipe({ clip, photo, out }: Pick<Mp4Input, 'clip' | 'photo' | 'out'>) {
  const size = `${MEASURE.width}:${MEASURE.height}`;
  return [
    ...input(clip),
    ...['-vf', `${FRAMES_OF_CLIP},${cropToPhoto(photo)},scale=${size}:flags=area,format=gray`],
    ...['-map', '0:v:0', '-frames:v', String(MAX_FRAMES + BLEND), '-f', 'rawvideo', out],
  ];
}

/**
 * How many frames of a clip are used, or undefined when it is too short. Even, so that the GIF with every
 * second frame closes, too.
 */
export function usableFrames(count: number): number | undefined {
  const usable = 2 * Math.floor(Math.min(count, MAX_FRAMES + BLEND) / 2);
  return usable - BLEND < MIN_FRAMES ? undefined : usable;
}

/** The size of the MP4 in one of the steps. Even, as H.264 needs it. */
export function stepSize({ width, height }: Size, { scale }: (typeof MP4_STEPS)[number]): Size {
  const side = (length: number) => 2 * Math.round((length * scale) / 2);
  return { width: side(width), height: side(height) };
}

export interface Mp4Input {
  clip: string;
  photo: Size;
  /** Of the MP4. */
  size: Size;
  crf: number;
  /** How many frames to use of a clip that must be cut to shape and closed. */
  frames?: number;
  out: string;
}

/** The MP4 for the feed. */
export function mp4Recipe({ clip, photo, size, crf, frames, out }: Mp4Input): string[] {
  const { width, height } = size;
  // Never stretched: what does not fit after the border is cut off, too.
  const scale = `scale=${width}:${height}:flags=lanczos:force_original_aspect_ratio=increase:${TO_BT709},crop=${width}:${height}`;
  const end = `setsar=1,${YUV_BT709}`;
  const graph =
    frames === undefined
      ? `[0:v:0]${scale},${end}[v]`
      : [
          `[0:v:0]${FRAMES_OF_CLIP},${cropToPhoto(photo)},${scale},split=2[a][b]`,
          // The loop starts with the last frames, which fade into the first ones. So it ends one frame
          // before the picture that it starts with. `trim` forgets the frame rate, which `xfade` needs.
          `[a]trim=start_frame=${frames - BLEND}:end_frame=${frames},setpts=PTS-STARTPTS,fps=${FPS}[last]`,
          `[b]trim=end_frame=${frames - BLEND},setpts=PTS-STARTPTS,fps=${FPS}[first]`,
          `[last][first]xfade=transition=fade:duration=${BLEND / FPS}:offset=0,${end}[v]`,
        ].join(';');
  return [
    ...input(clip),
    ...['-filter_complex', graph, '-map', '[v]', '-an'],
    ...['-map_metadata', '-1', '-map_chapters', '-1'],
    ...['-c:v', 'libx264', '-crf', String(crf), '-movflags', '+faststart', out],
  ];
}

/** The first frame of the finished MP4, without loss. */
export function posterRecipe({ mp4, out }: { mp4: string; out: string }): string[] {
  return [...input(mp4), '-map', '0:v:0', '-frames:v', '1', '-pix_fmt', 'rgb24', out];
}

/** The sizes of the GIF to try: never larger than the MP4. */
export function gifSizes({ width, height }: Size): Size[] {
  const widths = new Set(GIF_WIDTHS.map((limit) => Math.min(limit, width)));
  return [...widths].map((smaller) => ({
    width: smaller,
    height: Math.max(1, Math.round((height * smaller) / width)),
  }));
}

export interface GifInput {
  mp4: string;
  /** The picture of the mark "AI", and where it goes. */
  mark: string;
  place: { x: number; y: number };
  size: Size;
  out: string;
}

/** The GIF to download: every second frame of the MP4, its own 256 colours, and for ever. */
export function gifRecipe({ mp4, mark, place, size, out }: GifInput): string[] {
  const graph = [
    `[0:v:0]framestep=2,scale=${size.width}:${size.height}:flags=lanczos,format=gbrp[small]`,
    // Before the palette, so that it has the colours of the mark.
    `[small][1:v]overlay=${place.x}:${place.y}:format=gbrp,split=2[a][b]`,
    `[a]palettegen[palette]`,
    // Ordered dithering: up to half the size of the default, whose noise changes with every frame.
    `[b][palette]paletteuse=dither=bayer:bayer_scale=4[v]`,
  ].join(';');
  return [
    ...input(mp4),
    ...['-i', mark, '-filter_complex', graph, '-map', '[v]', '-map_metadata', '-1'],
    ...['-loop', '0', out],
  ];
}

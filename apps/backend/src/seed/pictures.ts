import sharp from 'sharp';

import type { Picture, Scene } from './demo-data.js';
import { SeededRandom } from './random.js';

/**
 * Draws the pictures of the demo data, so the repository needs no photos and no licences for them.
 * Our own SVG, never a user's: uploads of SVG stay refused.
 */
export async function drawPicture(picture: Picture): Promise<Buffer> {
  const random = new SeededRandom(picture.seed);
  const svg =
    picture.kind === 'portrait'
      ? portrait(random)
      : landscape(picture.scene, random, 1080, picture.kind === 'story' ? 1920 : 1080);
  return sharp(Buffer.from(svg)).webp({ quality: 82 }).toBuffer();
}

type Colors = readonly [string, string];

const SKIES: Record<Scene, readonly [Colors, ...Colors[]]> = {
  sea: [
    ['#1e3a8a', '#fdba74'],
    ['#0ea5e9', '#e0f2fe'],
    ['#7c3aed', '#fda4af'],
  ],
  mountains: [
    ['#2563eb', '#fde68a'],
    ['#475569', '#fecdd3'],
    ['#38bdf8', '#f0f9ff'],
  ],
  desert: [
    ['#be185d', '#fcd34d'],
    ['#ea580c', '#fef3c7'],
    ['#312e81', '#fb923c'],
  ],
  forest: [
    ['#64748b', '#e2e8f0'],
    ['#0f766e', '#d9f99d'],
    ['#94a3b8', '#fef9c3'],
  ],
  city: [
    ['#0f172a', '#6d28d9'],
    ['#020617', '#1d4ed8'],
    ['#1e1b4b', '#db2777'],
  ],
};

/** From the farthest layer to the nearest. */
const LAYERS: Record<Scene, readonly string[]> = {
  sea: ['#334155', '#0e7490', '#155e75'],
  mountains: ['#94a3b8', '#64748b', '#334155', '#1e293b'],
  desert: ['#d97706', '#b45309', '#92400e'],
  forest: ['#4d7c6f', '#2f5d50', '#1f4037', '#12261f'],
  city: ['#312e81', '#1e1b4b', '#0b1020'],
};

const svgOf = (width: number, height: number, content: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${content}</svg>`;

const gradient = ([from, to]: Colors) =>
  `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs>`;

function landscape(scene: Scene, random: SeededRandom, width: number, height: number): string {
  const horizon = height * (0.5 + random.next() * 0.1);
  const sun = {
    x: width * (0.2 + random.next() * 0.6),
    y: horizon - height * (0.05 + random.next() * 0.25),
    r: width * (0.05 + random.next() * 0.05),
  };
  const colors = LAYERS[scene];
  const layers = colors.map((color, index) => {
    const top = horizon + ((height - horizon) * index) / colors.length;
    if (scene === 'city') return skyline(random, color, top - height * 0.2, width, height);
    if (scene === 'sea' && index > 0) return ridge(random, color, top, 8, width, height, true);
    const roughness = scene === 'mountains' ? 0.16 : 0.07;
    return ridge(random, color, top, height * roughness, width, height, scene !== 'mountains');
  });

  return svgOf(
    width,
    height,
    [
      gradient(random.pick(SKIES[scene])),
      `<rect width="${width}" height="${height}" fill="url(#g)"/>`,
      `<circle cx="${sun.x}" cy="${sun.y}" r="${sun.r * 1.8}" fill="#fff" opacity="0.15"/>`,
      `<circle cx="${sun.x}" cy="${sun.y}" r="${sun.r}" fill="#fff7ed" opacity="0.95"/>`,
      ...layers,
    ].join(''),
  );
}

/** One layer of hills down to the lower edge: round, or with peaks. */
function ridge(
  random: SeededRandom,
  color: string,
  top: number,
  roughness: number,
  width: number,
  height: number,
  isRound: boolean,
): string {
  const steps = isRound ? 5 : 9;
  const points = Array.from({ length: steps + 1 }, (_, index) => ({
    x: (width * index) / steps,
    y: top + (random.next() - 0.5) * 2 * roughness,
  }));
  const [first, ...rest] = points as [(typeof points)[0], ...typeof points];
  let previous = first;
  const line = rest.map((point) => {
    const middle = (previous.x + point.x) / 2;
    const curve = `C${middle},${previous.y} ${middle},${point.y} ${point.x},${point.y}`;
    previous = point;
    return isRound ? curve : `L${point.x},${point.y}`;
  });
  return `<path d="M0,${first.y} ${line.join(' ')} V${height} H0 Z" fill="${color}"/>`;
}

function skyline(
  random: SeededRandom,
  color: string,
  top: number,
  width: number,
  height: number,
): string {
  const shapes: string[] = [];
  for (let x = 0; x < width;) {
    const house = random.int(70, 150);
    const y = top + random.int(0, 260);
    shapes.push(
      `<rect x="${x}" y="${y}" width="${house}" height="${height - y}" fill="${color}"/>`,
    );
    for (let row = y + 24; row < height - 40; row += 46) {
      for (let column = x + 14; column < x + house - 24; column += 30) {
        if (random.next() < 0.35) {
          shapes.push(
            `<rect x="${column}" y="${row}" width="12" height="18" fill="#fde68a" opacity="0.85"/>`,
          );
        }
      }
    }
    x += house + random.int(0, 12);
  }
  return shapes.join('');
}

function portrait(random: SeededRandom): string {
  const skin = random.pick(['#f5d0b5', '#e0ac85', '#b97a56', '#8d5a3b', '#5f3b26']);
  const hair = random.pick(['#1f1410', '#3b2417', '#7a4a24', '#b98a4e', '#4b5563']);
  const shirt = random.pick(['#0f766e', '#b91c1c', '#1d4ed8', '#a16207', '#7e22ce', '#f8fafc']);
  const background = random.pick<Colors>([
    ['#fda4af', '#fde68a'],
    ['#93c5fd', '#c4b5fd'],
    ['#86efac', '#67e8f9'],
    ['#fdba74', '#f9a8d4'],
  ]);
  const hairLength = random.int(190, 290);
  return svgOf(
    400,
    400,
    [
      gradient(background),
      '<rect width="400" height="400" fill="url(#g)"/>',
      `<path d="M112,180 a88,88 0 0 1 176,0 V${hairLength} H112 Z" fill="${hair}"/>`,
      `<path d="M60,400 C60,310 130,290 200,290 S340,310 340,400 Z" fill="${shirt}"/>`,
      `<rect x="174" y="235" width="52" height="75" rx="26" fill="${skin}"/>`,
      `<ellipse cx="200" cy="190" rx="66" ry="78" fill="${skin}"/>`,
      `<path d="M130,175 C140,110 260,110 270,175 C240,150 170,140 130,175 Z" fill="${hair}"/>`,
    ].join(''),
  );
}

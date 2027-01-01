import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { ImageProcessor } from '../../uploads/image-processor.js';
import { MockSafetyCheck } from './mock-safety-check.js';
import { SafetyCheckError } from './safety-check.js';

const check = new MockSafetyCheck();

/** A photo as it is stored after a real upload. */
const upload = async (background: string, width = 64, height = 64) => {
  const png = sharp({ create: { width, height, channels: 3, background } }).png();
  return new ImageProcessor().toWebp(await png.toBuffer());
};
const harmless = await upload('#336699');
const refused = await upload('#ff00ff');

const ask = (prompt: string | null, image = harmless) => check.check({ image, prompt });

describe('MockSafetyCheck', () => {
  it.each(['test:refuse', 'Wind test:refuse 4', '(test:refuse)', 'test:refuse, please'])(
    'refuses the prompt %j',
    async (prompt) => {
      expect(await ask(prompt)).toEqual({
        result: 'refused',
        blame: 'prompt',
        categories: ['test'],
      });
    },
  );

  it.each(['test:check-down', 'Wind test:check-down 3'])('has no answer for %j', async (prompt) => {
    await expect(ask(prompt)).rejects.toThrow(SafetyCheckError);
  });

  it.each([
    null,
    'The leaves move',
    'test:refused',
    'my-test:refuse',
    'test:refuse-not',
    'test:check-downs',
    'atest:check-down',
    'test:slow',
  ])('allows the prompt %j', async (prompt) => {
    expect(await ask(prompt)).toEqual({ result: 'allowed' });
  });

  it('refuses the magenta photo after its upload, with and without a prompt', async () => {
    const photo = { result: 'refused', blame: 'photo', categories: ['test'] };

    expect(await ask(null, refused)).toEqual(photo);
    expect(await ask('The leaves move', refused)).toEqual(photo);
    expect(await ask('test:refuse', refused)).toMatchObject({ blame: 'both' });
    expect(await ask(null, await upload('#ff00ff', 900, 1600))).toEqual(photo);
  });

  it.each(['#ff66cc', '#ff00aa', '#cc00cc', '#ffffff', '#ff0000', '#0000ff'])(
    'allows a photo in %s',
    async (colour) => {
      expect(await ask(null, await upload(colour))).toEqual({ result: 'allowed' });
    },
  );

  it('allows a photo that is only partly magenta', async () => {
    const half = sharp({ create: { width: 64, height: 64, channels: 3, background: '#ff00ff' } })
      .composite([{ input: await upload('#00ff00', 64, 8), top: 0, left: 0 }])
      .png();

    expect(await ask(null, await half.toBuffer())).toEqual({ result: 'allowed' });
  });
});

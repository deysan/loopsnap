import { openPhoto } from '../providers/photo.js';
import {
  type SafetyCheck,
  SafetyCheckError,
  type SafetyRequest,
  type SafetyVerdict,
} from './safety-check.js';

/** Words in a prompt that change the answer (`e2e/acceptance/epic-b.md`), found as the mock provider does. */
const REFUSE = /(?<![\w:-])test:refuse(?![\w:-])/;
const CHECK_DOWN = /(?<![\w:-])test:check-down(?![\w:-])/;

/** A photo in only this colour is refused. */
const REFUSED_COLOUR = [255, 0, 255];
/** The upload has encoded the photo again, which moves its colours a little. */
const TOLERANCE = 12;

/** Checks nothing and sends nothing: for tests, CI and development, together with the mock provider. */
export class MockSafetyCheck implements SafetyCheck {
  async check({ image, prompt }: SafetyRequest): Promise<SafetyVerdict> {
    if (CHECK_DOWN.test(prompt ?? '')) throw new SafetyCheckError('test_check_down');
    const isPrompt = REFUSE.test(prompt ?? '');
    const isPhoto = await isRefusedPhoto(image);
    if (!isPrompt && !isPhoto) return { result: 'allowed' };
    const blame = isPrompt && isPhoto ? 'both' : isPrompt ? 'prompt' : 'photo';
    return { result: 'refused', blame, categories: ['test'] };
  }
}

async function isRefusedPhoto(image: Buffer): Promise<boolean> {
  const { picture } = await openPhoto(image);
  const { data, info } = await picture
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });
  // Every pixel, so that a photo which only is pink on average is not refused.
  return data.every(
    (value, index) =>
      Math.abs(value - (REFUSED_COLOUR[index % info.channels] ?? value)) <= TOLERANCE,
  );
}

import type { StorageProvider } from '../../storage/storage.provider.js';
import type { Animation } from '../animations.schema.js';
import type { LoopMedia } from '../media/loop-media.js';
import { openPhoto } from '../providers/photo.js';
import type { LoopFileKeys } from './loop-store.js';

/** The files of a loop. Their names come from its id, so a second try overwrites the first one. */
export class LoopFiles {
  constructor(
    private readonly storage: StorageProvider,
    private readonly media: Pick<LoopMedia, 'make' | 'checkFfmpeg'>,
  ) {}

  /** Fails when no files could be made from any clip. */
  checkReady(signal: AbortSignal): Promise<void> {
    return this.media.checkFfmpeg(signal);
  }

  /**
   * Makes the MP4, the GIF and the still picture from the clip of a provider and stores them.
   *
   * @throws ClipRefusedError when the clip is bad. Then nothing is stored.
   */
  async save(
    { id, sourceImage }: Pick<Animation, 'id' | 'sourceImage'>,
    video: Buffer,
    options: { isLoop: boolean },
    signal: AbortSignal,
  ): Promise<LoopFileKeys> {
    const { width, height } = await openPhoto(await this.storage.read(sourceImage));
    const { mp4, gif, poster } = await this.media.make(video, { width, height }, options, signal);

    const keys = keysOf(id);
    await this.storage.save(keys.mp4Key, mp4, 'video/mp4');
    await this.storage.save(keys.gifKey, gif, 'image/gif');
    await this.storage.save(keys.posterKey, poster, 'image/jpeg');
    return keys;
  }

  async delete(id: string): Promise<void> {
    for (const key of Object.values(keysOf(id))) await this.storage.delete(key);
  }
}

const keysOf = (id: string): LoopFileKeys => ({
  mp4Key: `${id}.mp4`,
  gifKey: `${id}.gif`,
  posterKey: `${id}.jpg`,
});

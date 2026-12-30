import type { StorageProvider } from '../../storage/storage.provider.js';
import type { Animation } from '../animations.schema.js';
import { openPhoto } from '../providers/photo.js';
import type { LoopFileKeys } from './loop-store.js';

/** Longest edge of the stand-ins. */
const EDGE = 480;

/** The files of a loop. Their names come from its id, so a second try overwrites the first one. */
export class LoopFiles {
  constructor(private readonly storage: StorageProvider) {}

  /**
   * The clip as it came from the provider. The GIF and the still picture are only stand-ins, made from
   * the photo: T-B.5 makes them from the clip.
   */
  async save(
    { id, sourceImage }: Pick<Animation, 'id' | 'sourceImage'>,
    video: Buffer,
  ): Promise<LoopFileKeys> {
    const { picture } = await openPhoto(await this.storage.read(sourceImage));
    const small = picture.resize({
      width: EDGE,
      height: EDGE,
      fit: 'inside',
      withoutEnlargement: true,
    });
    const gif = await small.clone().gif().toBuffer();
    const poster = await small.clone().jpeg().toBuffer();

    const keys = keysOf(id);
    await this.storage.save(keys.mp4Key, video, 'video/mp4');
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

import { randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import { imageKeySchema, type UploadedImage, uploadedImageSchema } from '@repo/trpc/schemas';

import { DATABASE, type Database } from '../database/database.tokens.js';
import { STORAGE_PROVIDER, type StorageProvider } from '../storage/storage.provider.js';
import { ImageProcessor } from './image-processor.js';
import { upload } from './uploads.schema.js';

@Injectable()
export class UploadsService {
  constructor(
    private readonly images: ImageProcessor,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
    @Inject(DATABASE) private readonly db: Database,
  ) {}

  /**
   * Re-encodes an uploaded image, stores it under a new random key and records `userId` as its
   * uploader, so only they can attach it to a post.
   *
   * @throws BadRequestException (400) when the bytes are not an accepted image.
   */
  async uploadImage(userId: string, file: Buffer): Promise<UploadedImage> {
    const webp = await this.images.toWebp(file);
    // A random v4, not our time-ordered v7 ids: a public file name should not tell when it was
    // uploaded. Parsed so a change here can never produce a key `posts.create` would refuse.
    const key = imageKeySchema.parse(`${randomUUID()}.webp`);

    // Stored first: a failed insert leaves an unused file, never a record without a file.
    await this.storage.save(key, webp, 'image/webp');
    await this.db.insert(upload).values({ key, userId });

    return uploadedImageSchema.parse({ key, url: this.storage.publicUrl(key) });
  }
}

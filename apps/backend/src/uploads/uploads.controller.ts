import {
  BadRequestException,
  Controller,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { UploadedImage } from '@repo/trpc/schemas';
import { IMAGE_UPLOAD_FIELD } from '@repo/trpc/schemas/media';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';

import { TrustedOriginGuard } from '../common/trusted-origin.guard.js';
import { uploadLimits } from './upload-limits.js';
import { UploadsService } from './uploads.service.js';

export const NO_FILE = 'No image file was given';

/**
 * `POST /api/upload/image`: one image in the `multipart/form-data` field `image`. Private like
 * every route (the global auth guard answers 401 first), and only from the web app's origin.
 */
@Controller('upload')
export class UploadsController {
  constructor(private readonly uploads: UploadsService) {}

  @Post('image')
  @UseGuards(TrustedOriginGuard)
  // No storage option: Multer keeps the file in memory, so the bytes go to sharp and never to
  // disk as uploaded. It stops reading at the limits, so an oversized file never fills memory
  // (413 "File too large").
  @UseInterceptors(FileInterceptor(IMAGE_UPLOAD_FIELD, { limits: uploadLimits }))
  async uploadImage(
    @Session() session: UserSession,
    @UploadedFile() file: Express.Multer.File | undefined,
  ): Promise<UploadedImage> {
    if (file === undefined) throw new BadRequestException(NO_FILE);
    return this.uploads.uploadImage(session.user.id, file.buffer);
  }
}

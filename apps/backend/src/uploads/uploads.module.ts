import { Module } from '@nestjs/common';

import { StorageModule } from '../storage/storage.module.js';
import { ImageProcessor } from './image-processor.js';
import { UploadsController } from './uploads.controller.js';
import { UploadsService } from './uploads.service.js';

/** Image uploads: `POST /api/upload/image` (served back by `app.setup.ts` under `/api/uploads`). */
@Module({
  imports: [StorageModule],
  controllers: [UploadsController],
  providers: [ImageProcessor, UploadsService],
})
export class UploadsModule {}

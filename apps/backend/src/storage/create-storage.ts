import type { Env } from '../config/env.js';
import { LocalStorageProvider } from './local-storage.provider.js';
import { createS3Clients, S3StorageProvider } from './s3-storage.provider.js';
import type { StorageProvider } from './storage.provider.js';

type Settings = Pick<Env, 'STORAGE_TYPE' | 'UPLOAD_DIR' | 'AWS_S3_BUCKET' | 'AWS_S3_REGION'>;

export function createStorage(settings: Settings): StorageProvider {
  if (settings.STORAGE_TYPE === 'local') return new LocalStorageProvider(settings.UPLOAD_DIR);
  const { AWS_S3_BUCKET: bucket, AWS_S3_REGION: region } = settings;
  // The env schema checks this, too.
  if (bucket === undefined || region === undefined) {
    throw new Error('AWS_S3_BUCKET and AWS_S3_REGION are required for S3 storage');
  }
  return new S3StorageProvider(createS3Clients(region), bucket);
}

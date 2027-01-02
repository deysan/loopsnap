import { describe, expect, it } from 'vitest';

import { createStorage } from './create-storage.js';
import { LocalStorageProvider } from './local-storage.provider.js';
import { S3StorageProvider } from './s3-storage.provider.js';

const s3 = {
  STORAGE_TYPE: 's3',
  UPLOAD_DIR: '/nonexistent',
  AWS_S3_BUCKET: 'loopsnap-media',
  AWS_S3_REGION: 'eu-central-1',
} as const;

describe('createStorage', () => {
  it('picks the provider by STORAGE_TYPE, whatever else is set', () => {
    expect(createStorage(s3)).toBeInstanceOf(S3StorageProvider);
    expect(createStorage({ ...s3, STORAGE_TYPE: 'local' })).toBeInstanceOf(LocalStorageProvider);
  });

  it('refuses S3 without a bucket', () => {
    expect(() => createStorage({ ...s3, AWS_S3_BUCKET: undefined })).toThrow(/AWS_S3_BUCKET/);
  });
});

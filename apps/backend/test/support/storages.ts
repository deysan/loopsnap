import { readdir } from 'node:fs/promises';

import {
  CreateBucketCommand,
  ListObjectsV2Command,
  S3Client,
  type S3ClientConfig,
} from '@aws-sdk/client-s3';
import { GenericContainer, type StartedTestContainer, Wait } from 'testcontainers';

import { LocalStorageProvider } from '../../src/storage/local-storage.provider.js';
import { type S3Clients, S3StorageProvider } from '../../src/storage/s3-storage.provider.js';
import type { StorageProvider } from '../../src/storage/storage.provider.js';

/** A storage and a look into it that does not go through the provider. */
export interface TestFiles {
  storage: StorageProvider;
  /** The names of all stored files, sorted. */
  names(): Promise<string[]>;
}

export const localFiles = (dir: string): TestFiles => ({
  storage: new LocalStorageProvider(dir),
  names: async () => (await readdir(dir)).sort(),
});

/** An S3 server for tests (T-14.1), for amd64 and arm64. Pinned by its content. */
const IMAGE =
  'versity/versitygw:v1.12.0@sha256:6c597c8e9f7aa4ea25ebc1c414349949d1b385a08eac84705e1ec2a876bb8158';
const PORT = 7070;
const REGION = 'eu-central-1';
/** Only this throwaway server knows them. */
const CREDENTIALS = { accessKeyId: 'test-only-access', secretAccessKey: 'test-only-secret' };

/**
 * A real S3 server in a container, with its files in memory. Like S3, it refuses every request that
 * is not signed with the right key.
 */
export class S3Server {
  private buckets = 0;

  private constructor(
    private readonly container: StartedTestContainer,
    private readonly admin: S3Client,
  ) {}

  static async start(): Promise<S3Server> {
    const container = await new GenericContainer(IMAGE)
      .withEnvironment({
        ROOT_ACCESS_KEY: CREDENTIALS.accessKeyId,
        ROOT_SECRET_KEY: CREDENTIALS.secretAccessKey,
        VGW_REGION: REGION,
      })
      .withTmpFs({ '/data': 'rw' })
      .withCommand(['posix', '/data'])
      .withExposedPorts(PORT)
      .withWaitStrategy(Wait.forListeningPorts())
      .start();
    const endpoint = `http://${container.getHost()}:${container.getMappedPort(PORT)}`;
    return new S3Server(container, clientFor(endpoint));
  }

  /** An empty bucket of its own, and the provider for it. */
  async createBucket(): Promise<TestFiles & { bucket: string; url: string }> {
    this.buckets += 1;
    const bucket = `loopsnap-test-${this.buckets}`;
    await this.admin.send(new CreateBucketCommand({ Bucket: bucket }));
    return {
      bucket,
      url: `${this.endpoint}/${bucket}`,
      storage: new S3StorageProvider(sameClient(this.admin), bucket),
      names: async () => {
        const { Contents = [] } = await this.admin.send(
          new ListObjectsV2Command({ Bucket: bucket }),
        );
        return Contents.map(({ Key }) => Key ?? '').sort();
      },
    };
  }

  get endpoint(): string {
    return `http://${this.container.getHost()}:${this.container.getMappedPort(PORT)}`;
  }

  async stop(): Promise<void> {
    this.admin.destroy();
    await this.container.stop();
  }
}

/** For tests in which it does not matter that there are two clients. */
export const sameClient = (client: S3Client): S3Clients => ({ own: client, serving: client });

/** A client for a local address, never for AWS. Only tests pass keys. */
export const clientFor = (endpoint: string, config: S3ClientConfig = {}): S3Client =>
  new S3Client({
    region: REGION,
    endpoint,
    forcePathStyle: true,
    credentials: CREDENTIALS,
    ...config,
  });

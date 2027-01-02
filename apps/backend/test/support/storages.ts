import { readdir } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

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

/**
 * Refuses everything, as AWS does when the role lacks a permission. The message of AWS names the account,
 * the role and the bucket; the one of `S3Server` does not.
 */
export class RefusingS3 {
  /** What no log may show. */
  readonly secrets = /123456789012|loopsnap-api-role|loopsnap-private-media|arn:aws/;
  readonly storage: S3StorageProvider;

  private constructor(private readonly server: Server) {
    const { port } = server.address() as AddressInfo;
    const client = clientFor(`http://127.0.0.1:${port}`);
    this.storage = new S3StorageProvider(sameClient(client), 'loopsnap-private-media');
  }

  static async start(): Promise<RefusingS3> {
    const message =
      'User: arn:aws:sts::123456789012:assumed-role/loopsnap-api-role/task is not authorized to ' +
      'perform this action on resource: arn:aws:s3:::loopsnap-private-media/a.webp';
    const server = createServer((req, res) => {
      req.resume();
      res.writeHead(403, { 'Content-Type': 'application/xml' });
      res.end(`<Error><Code>AccessDenied</Code><Message>${message}</Message></Error>`);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return new RefusingS3(server);
  }

  stop(): void {
    this.server.closeAllConnections();
    this.server.close();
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

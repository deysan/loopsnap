// Looks for known security holes in the images of the API and the Motion worker.
//
//   node scripts/images/scan.mjs            loopsnap-api and loopsnap-worker
//   node scripts/images/scan.mjs <image>…   others
//
// Fails for every finding of HIGH or CRITICAL that has a fix, and also when Trivy gives no clear answer.
// Trivy runs as an image pinned by its content, gets the image as a file and never the Docker socket
// (docs/adr/0017-container-images.md → Scanner). It sees neither our ffmpeg nor Node.js itself: both are
// programs without a package. Dependabot proposes updates of the base image, and so of Node.js, once the
// CI patch of T-15.5 is merged.
//
// The first run downloads about 150 MB of data about holes, which become 1.9 GB in node_modules/.cache.
// Later runs use them again. Not in a Docker volume: the disk of Docker is small in the agent's sandbox.
// Only Node built-ins.
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { API, WORKER } from './check.mjs';
import { docker as realDocker, messageOf } from './docker.mjs';

/** 0.77.0 */
export const TRIVY =
  'aquasec/trivy@sha256:6c905f47039ccead7e05e9c452b9a880e02d5a410d7eb6b70fa71fd9f7f54a36';
const CACHE = resolve(import.meta.dirname, '../../node_modules/.cache/trivy');
/** Both must be in the answer: the packages of Debian, and those of Node.js. */
const NEEDED_CLASSES = ['os-pkgs', 'lang-pkgs'];

/**
 * One line for each finding.
 * @param {string} answer the JSON that Trivy writes
 * @returns {string[]}
 */
export function findingsOf(answer) {
  /** @type {{ Results?: { Class: string, Packages?: unknown[], Vulnerabilities?: Record<string, string>[] }[] }} */
  const { Results: results = [] } = JSON.parse(answer);
  for (const kind of NEEDED_CLASSES) {
    // Without this, an image that Trivy does not understand would look perfect.
    if (!results.some((result) => result.Class === kind && result.Packages?.length)) {
      throw new Error(`Trivy has found no packages of the kind ${kind}, so it says nothing`);
    }
  }
  return results
    .flatMap((result) => result.Vulnerabilities ?? [])
    .map(
      (hole) =>
        `${hole.Severity} ${hole.VulnerabilityID} ${hole.PkgName} ${hole.InstalledVersion}, fixed in ${hole.FixedVersion}: ${hole.Title ?? ''}`,
    );
}

/**
 * A proxy with a certificate of its own, as in the agent's sandbox. Nothing anywhere else.
 * @param {NodeJS.ProcessEnv} env
 */
export function proxyOptions({ SSL_CERT_FILE, HTTPS_PROXY, NO_PROXY }) {
  return [
    ...(HTTPS_PROXY ? ['--env', `HTTPS_PROXY=${HTTPS_PROXY}`] : []),
    ...(HTTPS_PROXY && NO_PROXY ? ['--env', `NO_PROXY=${NO_PROXY}`] : []),
    ...(SSL_CERT_FILE && existsSync(SSL_CERT_FILE)
      ? ['--volume', `${SSL_CERT_FILE}:/etc/ssl/certs/ca-certificates.crt:ro`]
      : []),
  ];
}

/**
 * @param {string[]} images
 * @param {object} [options]
 * @param {import('./docker.mjs').Docker} [options.docker]
 * @param {NodeJS.ProcessEnv} [options.env]
 * @param {(line: string) => void} [options.log]
 * @returns {Promise<boolean>} whether nothing was found
 */
export async function scanImages(
  images,
  {
    docker = realDocker,
    env = process.env,
    log = (line) => process.stdout.write(`${line}\n`),
  } = {},
) {
  let passed = true;
  // Made here and used as our own user, or it would belong to root. Windows has no such ids.
  mkdirSync(CACHE, { recursive: true });
  const user = process.getuid ? ['--user', `${process.getuid()}:${process.getgid?.() ?? 0}`] : [];
  const folder = mkdtempSync(join(tmpdir(), 'loopsnap-scan-'));
  try {
    // One after the other: they share the data, and only the first one has to download it.
    for (const image of images) {
      try {
        const file = join(folder, 'image.tar');
        await docker(['save', '--output', file, image]);
        const { stdout } = await docker([
          ...[
            'run',
            '--rm',
            ...user,
            '--volume',
            `${CACHE}:/cache`,
            '--volume',
            `${folder}:/scan:ro`,
          ],
          ...[...proxyOptions(env), TRIVY, 'image', '--input', '/scan/image.tar'],
          ...['--cache-dir', '/cache'],
          ...['--scanners', 'vuln', '--severity', 'HIGH,CRITICAL', '--ignore-unfixed'],
          ...['--format', 'json', '--list-all-pkgs', '--no-progress'],
        ]);
        const findings = findingsOf(stdout);
        if (findings.length > 0) passed = false;
        log(
          findings.length > 0
            ? [`FAILED  ${image}: ${findings.length} with a fix`, ...findings].join('\n        ')
            : `ok      ${image}: nothing of HIGH or CRITICAL that has a fix`,
        );
      } catch (error) {
        passed = false;
        log(`FAILED  ${image}: ${messageOf(error)}`);
      }
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
  return passed;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const images = process.argv.slice(2);
  process.exitCode = (await scanImages(images.length > 0 ? images : [API, WORKER])) ? 0 : 1;
}

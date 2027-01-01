# 0017 — Container images of the API and the Motion worker

- Status: accepted
- Date: 2027-01-01
- Ticket: T-15.5

## Context
ECS on Fargate runs images ([ADR 0016](0016-api-hosting.md)). The API and the worker are two processes of one package; only the worker needs ffmpeg 7.1. The image must be small, run without root, contain nothing that it does not need, and be checked on the processor type on which it will run.

Everything below was tried on 2027-01-01 in the agent's sandbox (arm64) with a throwaway Dockerfile.

## Processor: x86 or arm64
| | x86 | arm64 — chosen |
|---|---|---|
| Price of the whole system a day | $2.87 | $2.60 |
| Build on GitHub | `ubuntu-latest` | `ubuntu-24.04-arm`, also free for public repositories |
| The agent's sandbox | emulated: slow, and no honest measurement | native |
| sharp, static ffmpeg | available | available |

A multi-platform image would build everything twice, and nobody would run the second half.

## Base image
- **`node:26.15.1-trixie-slim`, pinned by digest — chosen.** glibc, like our CI and the sandbox, so sharp uses the same binary everywhere.
- Alpine: smaller, but musl: another binary of sharp and another memory allocator than the one we test with.
- Distroless: no shell for a look inside with ECS Exec. Look again when the scan gets noisy.

## ffmpeg
| | Package of Debian trixie (7.1.6) | Static program from `mwader/static-ffmpeg:7.1.1` — chosen |
|---|---|---|
| Size | 204 packages, 430 MB | one file, 100 MB |
| Tested | not by our tests | the same digest as in the integration and the e2e tests |
| Security fixes | with each build of the image | only when we change the digest |
| The scan | sees it | **does not see it** |

The last two lines are the price of this choice. ffmpeg reads pictures that users send, but only after sharp has decoded and written them again, without our secrets in its environment (`run-ffmpeg.ts`), and as a user without rights. Whoever updates the digest updates it in the Dockerfile, in the integration tests and in `install-ffmpeg.mjs`; a test compares them.

## How the files get into the image
- **`pnpm deploy --prod`, then delete what only came in as an optional peer — chosen.** It works with our workspace as it is. Better Auth and others name Next.js, Playwright and drizzle-kit as optional peers, and because the workspace has them, pnpm links them: 574 MB instead of 181 MB, and more than 50 findings in the scan from old Go programs in esbuild.
- `turbo prune --docker`: smaller build context, but it keeps the same peers, and it does not copy `scripts/prepare.mjs`.
- One bundled file (Rspack): a second build tool, rejected in [ADR 0008](0008-shared-package-build.md).

The list of deleted packages can hide a mistake, so the check starts both programs of the finished image.

## Scanner
**Trivy, as an image pinned by digest, on a tar file of our image — chosen.** In March 2026 the tags of Trivy's GitHub Action were moved to malicious code that stole CI secrets. So: no action, no movable tag, no Docker socket and no secret in the job. Grype would do as well, but its database cannot be reached from the agent's sandbox, so the agent could not run the same check as CI.

The check fails for findings of HIGH and CRITICAL **that have a fix**. Without a fix there is nothing to do: the base image has about 50 of those today.

**It does not see Node.js itself**, just as it does not see ffmpeg: the base image installs Node.js as a plain program, not as a Debian package. So a green scan says nothing about holes in Node.js, and the API is the program that faces the internet. Dependabot proposes updates of the base image once the CI patch of T-15.5 is merged; until then somebody has to look. An automatic check of the version is a follow-up in T-15.2.

## Decision
One `Dockerfile` with the targets `api` and `worker`, for arm64, as described above. Both are made from one runtime stage; the worker adds ffmpeg and has its own start command. Migrations run from the API image as a task of their own, with the migrator of drizzle-orm and not with drizzle-kit, which is a development tool.

## Consequences
- A new fix in Debian or npm can turn CI red without a change of ours. That is wanted; the way out is a newer digest or package, not an exception.
- Images built on an x86 machine do not start on Fargate for arm64. The check compares the architecture.
- "Parallax" took between 55 and 119 seconds with 0.5 vCPU in the sandbox (T-15.5), so `FFMPEG_TIMEOUT_MS` is 4 minutes. T-B.10 measures it on Fargate and may choose 1 vCPU.
- Look again when the API needs a tool that Debian slim lacks, or when arm64 stops being cheaper.

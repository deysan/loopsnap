# The images of Loopsnap. Why they look like this: docs/adr/0017-container-images.md.
#
#   docker build --target api -t loopsnap-api .
#   docker build --target worker -t loopsnap-worker .
#   node scripts/images/check.mjs    proves that both work
#   pnpm stack:up                    builds and runs everything, with the web app
#
# Behind a proxy with a certificate of its own (the agent's sandbox), add
#   --secret id=ca,src=/etc/ssl/certs/ca-certificates.crt
# Without it Node only warns that the file is missing. A secret never gets into a layer.

FROM node:26.15.1-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS base

# The same digest as in scripts/ci/install-ffmpeg.mjs and in the integration tests: a test compares them.
FROM mwader/static-ffmpeg:7.1.1@sha256:11a44711684c0b9f754c047dcd64235b8b52deab251bd0e0a86f22faa160749c AS ffmpeg

# ---- Everything that is needed to build.
FROM base AS build
WORKDIR /repo
ENV NEXT_TELEMETRY_DISABLED=1 NODE_EXTRA_CA_CERTS=/run/secrets/ca

# First only what decides which packages are installed, so that a change of code installs nothing again.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/backend/package.json apps/backend/
COPY apps/web/package.json apps/web/
COPY e2e/package.json e2e/
COPY packages/eslint-config/package.json packages/eslint-config/
COPY packages/trpc/package.json packages/trpc/
COPY packages/typescript-config/package.json packages/typescript-config/
COPY scripts/package.json scripts/

# pnpm in the version of `packageManager`.
RUN --mount=type=secret,id=ca \
  npm install --global --no-fund --no-audit "$(node -p 'require("./package.json").packageManager.split("+")[0]')"

# No install script runs: the root `prepare` installs git hooks, and no package needs its own.
RUN --mount=type=secret,id=ca \
  pnpm install --frozen-lockfile --ignore-scripts --filter backend...

COPY packages packages
COPY apps/backend apps/backend
RUN pnpm --filter @repo/trpc build && pnpm --filter backend build

# ---- What the images of the backend get from the build: /out, and nothing else.
FROM build AS backend
# `deploy` puts the app and its packages for production into one folder. Better Auth and others name
# Next.js, Playwright and drizzle-kit as optional peers, and pnpm adds them, because the workspace has
# them. The backend uses none of them: 400 MB, and most findings of the scan.
RUN --mount=type=secret,id=ca \
  pnpm --filter backend deploy --prod --ignore-scripts /out \
  && cd /out \
  && find . -mindepth 1 -maxdepth 1 \
    ! -name package.json ! -name dist ! -name drizzle ! -name certs ! -name node_modules -exec rm -rf {} + \
  && cd node_modules/.pnpm \
  && rm -rf next@* @next+* playwright@* playwright-core@* @playwright+* \
    drizzle-kit@* esbuild@* @esbuild+* @esbuild-kit+* typescript@* \
  && find /out/node_modules -name .bin -prune -exec rm -rf {} + \
  && find /out/node_modules -xtype l -delete \
  && find /out/node_modules -type d -empty -delete

# ---- What both programs have in common. The files belong to root, so a program cannot change itself.
FROM base AS runtime
ENV NODE_ENV=production UPLOAD_DIR=/data/uploads
# npm is not needed to run the app, and the scan finds holes in its packages.
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx \
  && install -d -o node -g node /data/uploads
WORKDIR /app
COPY --from=backend /out ./
USER node

FROM runtime AS api
EXPOSE 4000
# The commit, shown by /api/health: `--build-arg APP_VERSION=$(git rev-parse HEAD)`. Last, because a new
# value builds everything after it again. An empty one counts as unknown, or the app would not start.
ARG APP_VERSION
ENV APP_VERSION=${APP_VERSION:-unknown}
CMD ["node", "dist/main.js"]

# ---- The worker of Motion: the same app with another program, and ffmpeg. It listens on nothing.
FROM runtime AS worker
COPY --from=ffmpeg /ffmpeg /usr/local/bin/ffmpeg
ARG APP_VERSION
ENV APP_VERSION=${APP_VERSION:-unknown}
CMD ["node", "dist/worker.js"]

# ---- The web app, only for `pnpm stack:up` on our own machine: large, not scanned, never pushed.
FROM build AS web
RUN --mount=type=secret,id=ca \
  pnpm install --frozen-lockfile --ignore-scripts --filter web...
COPY apps/web apps/web
# Next.js fixes the address of its rewrites while it builds, and its server reads it again when it runs.
ARG API_URL=http://api:4000
ENV API_URL=$API_URL
RUN pnpm --filter web build && chown -R node:node apps/web/.next
WORKDIR /repo/apps/web
ENV NODE_ENV=production NODE_EXTRA_CA_CERTS=
USER node
EXPOSE 3000
CMD ["node", "node_modules/next/dist/bin/next", "start", "--port", "3000"]

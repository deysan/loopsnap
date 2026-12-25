# 0006 — Processing uploaded images

- Status: accepted
- Date: 2026-12-21
- Ticket: T-6.4

## Context

Users upload photos for posts (T-6.4), avatars (T-7.1) and stories (T-10.2), and the files are served to every visitor. The course checks the file name extension and the client-sent `mimetype`, then stores the bytes as they came. Both checks come from the client, so a text file or an SVG with a script passes. Phone photos carry EXIF with the GPS position of the user's home (acceptance A6.18), and a few-kilobyte PNG can claim 30 000 × 30 000 pixels and exhaust memory when decoded (A6.7).

The choice is hard to undo: the stored files and their keys (`imageKeySchema`, the `post.image` column) depend on it, and Motion (Epic B) reads the stored images as its input.

## Options

### A. Validate the bytes, store the original

Detect the format from the magic bytes and check the header's dimensions, then store the file unchanged.

- Pros: no image library; byte-exact originals; fastest.
- Cons: EXIF and GPS are published; a file that is a valid image header plus a payload (polyglot) is served as is; 5 MB photos are served to every phone.
- Cost: none.

### B. Re-encode with sharp, keep the input format

Decode with sharp (libvips) under a pixel limit, apply the EXIF orientation, drop all metadata, shrink to a maximum edge, encode back to JPEG, PNG, WebP or GIF.

- Pros: metadata gone; every stored file is one we wrote; familiar formats.
- Cons: four output paths to test; PNG photos stay large; GIF output from libvips is slow and poor.
- Cost: one native dependency (prebuilt binaries for macOS, Linux and Windows).

### C. Re-encode with sharp, always to WebP

As B, but the output is always WebP (animated GIFs become animated WebP).

- Pros: one output path; files typically 25–35 % smaller than JPEG at the same quality, much smaller than PNG; WebP is supported by every current browser; one extension for every key.
- Cons: users who download a photo get a WebP; lossy encoding of PNG graphics (screenshots, logos) shows some artefacts at quality 82.
- Cost: as B.

## Decision

**C.** Every upload is decoded by sharp under a pixel limit and stored as a WebP we encoded ourselves, without metadata, under a random key. It removes the privacy leak and the polyglot risk and keeps one code path, the same for posts, avatars and stories.

## Consequences

- Keys end in `.webp`; `imageKeySchema` still accepts the other extensions, so a later change of output format needs no migration.
- Processing is CPU work on libuv's thread pool (sharp does not block the event loop); under heavy load, uploads queue for it. Revisit with a worker or direct-to-S3 uploads plus an async processor (T-16.4) if upload latency grows.
- sharp reports bad input only by message text. Unreadable input maps to 400, the time-out to 503, and every other failure stays a logged 500; a sharp upgrade that rewords its messages shows up as failing unit tests (one per format) before it can turn bad files into 500s in production.
- The originals are not kept. If a better encoder or a bigger size is needed later, old posts stay as they are.
- sharp's prebuilt binary must match the platform of the deploy target (Linux x64 or arm64); the Docker image (T-15.5) and the build (T-13.2) must install on that platform, not copy `node_modules` from macOS.

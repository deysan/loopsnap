# T-B.3 — AnimationProvider and adapters

Status: todo
Lane: full
Branch: feat/T-B.3-animationprovider-and-adapters
PR: —
Learning note: docs/learning/T-B.3-animationprovider-and-adapters.md

## Roadmap entry
- Interface in the style of `StorageProvider`: `submit`, `getStatus`, `fetchResult`, `cancel`.
- Adapters: `mock` (deterministic, instant, for tests and CI), `ffmpeg` (free: "Slow zoom" and "Parallax", see below), and fal with the two models of [ADR 0011](adr/0011-motion-video-provider.md) (Omni Flash 1.2, H3 Max Turbo). `ANIMATION_PROVIDER` chooses between `mock` and the real ones.
- **Follow-up of T-B.1**: `fetchResult` can fail although the status says "completed"; the contract tests cover it. What a canceled job costs at fal was not tried: check it with the budget of T-B.5. With the real adapters, the style chooses between ffmpeg and fal, and a second setting chooses the model at fal. Take the headers from `scripts/spike/motion/fal.mjs` (keep no request, delete the file after a day, no repeat, no other model). Leave `scripts/spike/motion/` in place: T-B.5 deletes it, after the live check below has passed.
- One shared contract test suite that every adapter must pass.
- **"Parallax"** (decided by the human on 2026-12-29, after free test clips from the five spike photos): the photo as a card that tilts in front of a large blurred copy of itself, with a thin light edge so that it stays visible on dark photos. It runs on our own machine and is treated exactly like "Slow zoom": free, no consent, goes on when fal is down or the global budget is used up, counts for the user's 3 loops, and stops only when the budget is set to 0.
  - The recipe below made all five clips (720 × 1280), whose loops all close (the seam is no bigger than the steps beside it). It also ran on one photo cut to 720 × 720 and 720 × 900; those two seams were not measured. One clip takes about 7 seconds. Port it to the style of this repo and keep the numbers. "Slow zoom" is in `scripts/spike/motion/local.mjs`.
  - Known and accepted: the photo is about 20 % smaller than the frame, and dark parts of the blurred background can show faint lines.

  ```js
  /** `width` x `height` is the size of the clip, in the shape of the photo; both even. */
  export function cardArguments(photo, clip, width, height) {
    const FPS = 24, FRAMES = 72;
    const w = 2 * width, h = 2 * height; // twice the size, scaled down at the end: smooth edges
    const wave = (name, n) => `${name}(2*PI*${n}/${FRAMES})`; // a full turn, so the loop closes
    const [sin, cos] = [wave('sin', 'on'), wave('cos', 'on')];
    const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, y], i) =>
      `x${i}='W/2+(${x})*W*0.405*(1+(${y})*0.030*${cos}+(${x})*0.035*${sin})+W*0.030*${sin}':` +
      `y${i}='H/2+(${y})*H*0.405*(1+(${x})*0.045*${sin}+(${y})*0.020*${cos})+H*0.010*${cos}'`);
    const tilt = `perspective=${corners.join(':')}:sense=destination:eval=frame:interpolation=linear`;
    const drift = `x='(iw-ow)/2+${0.09 * w}*${wave('sin', 'n')}':y='(ih-oh)/2+${0.05 * w}*${wave('cos', 'n')}'`;
    const graph = [
      `[0]scale=${w}:${h}:flags=lanczos,format=gbrp,loop=${FRAMES - 1}:1,setpts=N/${FPS}/TB,split=2[a][b]`,
      // the background: larger, blurred, darker, moving against the card
      `[a]scale=${width}:${height},gblur=30,eq=brightness=-0.10:saturation=1.15,scale=${1.25 * w}:${1.25 * h}:flags=bicubic,crop=${w}:${h}:${drift},format=gbrp[back]`,
      // the card with its light edge; the mask cuts off the outer 6 pixels, so 6 of 12 stay
      `[b]format=yuv444p,drawbox=c=white@0.45:t=12,format=gbrp,${tilt}[card]`,
      `color=white:s=${w}x${h}:r=${FPS},format=gray,drawbox=c=black:t=6,${tilt},split=2[m][s]`,
      `[s]scale=${width / 2}:${height / 2},gblur=12,format=gray,geq=lum='lum(X,Y)*0.5',scale=${w}:${h},format=gbrp[shadow]`,
      `color=black:s=${w}x${h}:r=${FPS},format=gbrp[black]`,
      `[back][black][shadow]maskedmerge[under]`,
      `[m]format=gbrp[mask]`,
      `[under][card][mask]maskedmerge,scale=${width}:${height}:flags=area,format=yuv420p[v]`,
    ].join(';');
    // -framerate: without it a photo is read at 25 fps, and the loop loses a frame at the seam
    return ['-loglevel', 'error', '-y', '-framerate', `${FPS}`, '-i', photo, '-filter_complex', graph,
      '-map', '[v]', '-frames:v', `${FRAMES}`, '-r', `${FPS}`, '-an', '-c:v', 'libx264', '-crf', '20',
      '-movflags', '+faststart', clip];
  }
  ```

- **Money** (decided by the human on 2026-12-29): the steps of the ticket driver make no paid request and never open the fal key. Tests and CI use `mock`, `ffmpeg` and a fake fal server.
- **Live check**: the ticket also builds a small script that sends real requests through the new fal adapter. Only a person starts it; no test, CI job or driver step does.
  - A hard limit of $0.50 in total, over all runs. Before each request the script sets aside the highest price ($0.16 for H3, $0.27 for Omni) and refuses when the sum would pass the limit. It never sends a request again when the answer was lost.
  - Order: one H3 clip first (about $0.12), then one Omni clip (about $0.26).
  - When: in a chat session, after the driver has opened the PR and before the merge, and only after the human's yes. The human provides the fal key. The PR is not merged before the check has passed.

## Course findings
<!-- analyze-lesson -->

## Plan
<!-- plan-ticket: Goal · Scope / Out of scope · Design · Tasks · Test plan · Acceptance criteria · Risks · Deviations from course -->

## For the human
<!-- only for `· you build` tickets: the parts the human writes, their files and tests, and pointers -->

## Verification (round 1)
<!-- verify-change: commands and results · acceptance criteria table · screenshots · verdict -->

## Review (round 1)
<!-- review-change: findings table · verdict -->

## Metrics
- Model:
- Second review (`/security-review` or `/code-review`, high-risk tickets only):
- Started / shipped:
- Review rounds:
- Findings (blocker / major / minor / nit):
- Acceptance scenarios run (passed / total):
- CI runs until green:
- Rescue interventions (count, reasons):
- Learning interventions (count, what):

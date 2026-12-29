# 0011 — Video provider for Motion

- Status: proposed
- Date: 2026-12-29
- Ticket: T-B.1

## Context
Motion turns a photo into a loop of about 3 seconds. The spike makes the same loops from five test photos with three models through fal.ai and with a free zoom in ffmpeg. The human has not looked at the clips side by side yet, so this record holds only what is certain already. Measurements: `docs/tickets/T-B.1.md`.

## Options
Filled in when the human has looked at the clips: MiniMax H3 Max Turbo, Gemini Omni Flash 1.2, Kling 3 Standard (all through fal), ffmpeg.

## Decision
Open: default and fallback.

These hold for every provider:

1. **A job has a time limit of its own.** In the spike, one Omni request was reported as completed after 29 seconds of work, but its result was never available ("Request not found", asked for 15 minutes). So "completed" is not success: only a stored file is. When the limit is over, the job ends as failed, and the user is told and can try again.
2. **A lost result does not count for the user's daily limit** (AB.9): the user got nothing, and it was not their fault.
3. **It does count for the global budget until its bill is known.** The lost request was not billed, as far as the dashboard showed soon afterwards, but nothing promises that.
4. **The file is copied to our own storage at once.** fal keeps a result for a short time only, and we ask it to delete the files after a day.

## Consequences
- T-B.4 needs a state for "the provider says it is done, but there is no file", with a test for it. The length of the time limit is decided there: the slowest finished clip of the spike took 75 seconds.
- One lost result in a handful of requests shows that it happens, not how often. The worker should count such cases for each provider.

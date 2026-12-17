---
name: analyze-lesson
description: Study the course lessons and reference code for a ticket and write the learning-note draft plus course findings. Use as step 1 of a ticket, or when asked to "analyze lesson NNN", "what does this lesson do", or "explain how the course built X".
---

# Analyze lessons for a ticket

Goal: understand what the course builds and why, before planning. The human learns from your note, so explain, do not just summarize.

## Inputs

- Ticket id and its roadmap entry: lessons, reference files, Learn items.
- The course root from the table in `CLAUDE.md → Where things are` (do not guess another path). For lesson `NNN`, read every file starting with `NNN - ` in its section folder `<course root>/NN - Section/`:
  - `*.en.srt`: transcript. Ignore numbering and timestamps.
  - `*.md`: resources and errata. Errata override the video.
  - `*.mp4`: skip.
- The reference code (path in `CLAUDE.md`): files listed in the ticket, plus anything they import.

## Steps

1. Read the transcripts in lesson order. Extract what is built, in what order, which commands are run, which libraries and versions are installed, and every decision the author explains.
2. Read the reference files. Note where the final code differs from what the lesson shows (later lessons often refactor earlier code).
3. Check today's state of each library used against `docs/stack.md`: current major version, renamed APIs, deprecations, maintenance status. Use `npm view` and official docs (an MCP docs server if available, otherwise the web). Note each difference for "Course vs now". If a library is outdated or abandoned and `docs/stack.md` does not cover it yet, propose the replacement in the ticket's Course findings and let `plan-ticket` write the ADR.
4. Find weak spots in the course version: missing error codes, missing tests, security or performance problems, race conditions, version drift. Match them against the ticket's "Commercial bar" and add anything the roadmap missed.
5. Write the ticket file section `## Course findings`:
   - Build steps (short list)
   - Files the course touches
   - Errata and version changes
   - Weak spots → proposed fixes
   - Open questions (product or technical) that block planning, if any
6. Create `docs/learning/<ticket-id>-<slug>.md` from `docs/templates/learning-note.md`, in Ukrainian, as a draft. Fill: the idea in plain words, key concepts from the ticket's Learn items, a diagram (Mermaid) when there is a flow, "Course vs now", and 3–5 self-check questions. Leave "Where it lives in our code" empty; `ship-ticket` fills it.

## Rules

- Never paste transcript text or long reference code into the repo. Short identifiers and API names are fine. Explain in your own words.
- If lessons and reference code disagree, the reference code shows the author's final behaviour and the lesson shows the reasoning. Say which you used.
- You are studying the author's solution, not copying it. Note its shortcuts and weak spots as findings so the plan does not repeat them.
- If an errata file says a package is replaced, use the replacement.
- Set `Status: analyzing` at start and leave it for `plan-ticket` to change.
- `· light` tickets: keep Course findings to build steps, version changes and weak spots (a few lines each), write the learning-note draft as usual, and go straight on to `plan-ticket` in its light form in the same session.

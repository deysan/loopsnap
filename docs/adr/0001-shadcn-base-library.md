# 0001 — shadcn/ui on Base UI, Nova preset, `cn` package

- Status: accepted
- Date: 2026-12-17
- Ticket: T-0.3

## Context

`shadcn init` (4.24.1) now asks two questions that the course never saw:

1. **Base**: which headless library the interactive components use for focus, keyboard and ARIA behaviour. The options are `base` (Base UI), `radix`, `aria` (React Aria) and `ui-sdk`. The course uses Radix. Since July 2026, shadcn uses Base UI for new projects and says Radix is "still fully supported".
2. **Preset**: the visual style (Nova, Vega, Maia, Lyra, Mira, Luma, Sera, Rhea). The default is Nova.

The answer is written into `components.json` as `style` (for example `base-nova`), and shadcn's docs say the style cannot be changed after init. Every later `shadcn add` generates code for that base and style, and Epics 1, 5, 6, 10 and 11 add dialog, dropdown-menu, tabs, textarea and form-field components on top of it. Switching later means regenerating every component and fixing each place that uses one. So the choice is hard to undo.

shadcn also replaced its `cn()` helper (`twMerge(clsx(...))` in `lib/utils.ts`) with a `cn` package from its own team (0.5.2), and generated components import it directly.

Constraints: one human plus agents, so we follow the tool's default path where possible. It has the freshest docs and examples, and it is what `shadcn add` produces without extra flags.

## Options

### A. Base UI (shadcn's current default)

- Pros: what `shadcn init -d` and the current docs use, so examples and new components target it first. Base UI is stable (1.x, 1.9.0 now) and actively released by a funded team (MUI). It ships as one package, `@base-ui/react`.
- Cons: differs from the course and the reference code. Composition uses a `render` prop instead of Radix's `asChild`, so code from the course's later lessons (for example `DialogTrigger asChild`) has to be translated. Fewer third-party examples than Radix.
- Cost: none.

### B. Radix (`radix-ui`), like the course

- Pros: the reference code maps one to one, and `asChild` stays. Mature, with many examples. shadcn still supports it.
- Cons: no longer the default, so new shadcn components and docs arrive for Base UI first. Radix releases have slowed since its owner changed. We would be choosing the legacy path in the first UI ticket of a project meant to show current practice.
- Cost: none.

### C. React Aria (`aria`)

- Pros: the strongest accessibility and internationalisation coverage.
- Cons: a different API family from both the course and shadcn's main docs. Heavier, and fewer shadcn examples. Nothing in this app needs what it adds over A or B.
- Cost: none.

### `cn` helper

- **Accept the `cn` package**: generated components import it, and `shadcn migrate cn` exists for projects on the old helper. Risk: it is 0.x. Its API is the same as `twMerge(clsx(...))`, so going back means a two-line `lib/utils.ts` and one search-and-replace.
- **Keep `clsx` + `tailwind-merge`**: proven packages, but every `shadcn add` would need its imports edited by hand. Rejected.

### Preset

Nova is the default and the closest to the neutral, unbranded look the course has. Luma, Sera and Rhea are distinct visual identities that we have no product reason for. Base colour: `neutral`, as in the course.

## Decision

**A: Base UI, preset Nova (`style: "base-nova"`), base colour `neutral`, and the `cn` package.** This is the path the tool itself maintains, and future components and docs target it first. The cost is translating `asChild` to `render` where the course uses it, which we will note in each ticket's learning note.

## Consequences

- `components.json` pins `base-nova`; every component is added with the pinned CLI through `pnpm --filter web ui:add <name>`. The pinned CLI fixes how components are generated and the `components.json` contract, but the component source comes from shadcn's live registry, so a later `ui:add` (or `--overwrite`) can bring different code: always review the diff.
- Tickets that port course UI with Radix-specific APIs (`asChild`, `onOpenChange` signatures, `data-state` selectors) translate them and record it under "Course vs now".
- `shadcn` is a devDependency only (its `tailwind.css` is resolved at build time).
- Revisit if Base UI stops releasing or shadcn changes its default again. A switch means re-running `init` with the new base and `add --overwrite` for every component, then fixing call sites.

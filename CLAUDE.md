# Lopsy — where to look

Lopsy is a browser-based image editor and the rendering engine it is built
on. This file is the map, and holds the rules that apply everywhere. Each
part has its own `CLAUDE.md` with the rules for working in it: read the
one for the directory you are changing before you change it.

## Where things are

| Path | What it is | Rules |
|---|---|---|
| `apps/lopsy-web/` | The web app: React, TypeScript, Vite. `src/`, `e2e/`, `public/`, the build and test configs, and the site's `tutorials/` and `blog/` | `apps/lopsy-web/CLAUDE.md` |
| `apps/photonamous/` | Photonamous, a photo library and RAW editor on the engine (proof of concept of `docs/photonamous-spec.md`) | `apps/photonamous/CLAUDE.md` |
| `packages/photos-core/` | Photonamous' storage adapters (Google Drive, local folder, memory), library database and import; plain TypeScript | `apps/photonamous/CLAUDE.md` |
| `packages/handoff/` | The postMessage protocol between Lopsy and Photonamous (Edit in Lopsy, Save and Add to Photonamous, Grade in Photonamous); plain TypeScript used by both apps | `apps/photonamous/CLAUDE.md` |
| `packages/tracking/` | `@lopsy/tracking`, usage statistics for both apps: the `Tracker` a service implements, the Zaraz tracker, and the `file_error` event; plain TypeScript (`packages/tracking/README.md`) | Its `README.md` |
| `packages/engine-web/` | `@lopsy/engine-web`, the engine as both apps load it: its two wasm builds (`pkg/`, `pkg-wgpu/`, generated, git-ignored) and the `wasm:build*` scripts that write them, the renderer choice and its Vite plugin, ordered readbacks, the display, and the curves and colour grade compiled for the engine; plain TypeScript (`test:engine`, `typecheck:engine`, `lint:engine`) | `engine/CLAUDE.md` |
| `packages/image-metadata/` | `@lopsy/image-metadata`, the colour profile and comments both apps write into browser-encoded PNG and JPEG files; plain TypeScript (`test:metadata`, `typecheck:metadata`, `lint:metadata`) | — |
| `packages/brush-media/` | The pictures the built-in media brushes draw with, the scripts that make them, and the sample sheets that show a brush (`packages/brush-media/README.md`) | Its `README.md` |
| `packages/ui/` | `@lopsy/ui`, the UI both apps share: design tokens, reset and fonts, the Slider, the Menu and the keyboard and focus helpers; React and CSS Modules (`packages/ui/README.md`) | `apps/lopsy-web/CLAUDE.md` |
| `engine/` | The Rust rendering engine: the engine crate at its top, `core/`, `shaderc/`, and the hosts that embed it (`hosts/wasm` for the browser, `hosts/cli` for the command line) | `engine/CLAUDE.md` |
| `docs/` | Documents about the repository as a whole | — |
| `.github/`, `.githooks/` | CI, deploy and the pre-push hook | — |

What you may be looking for:

- **The product spec**: `apps/lopsy-web/SPEC.md`.
- **The feature catalog**: `apps/lopsy-web/FEATURES.md`. Current behaviour
  only; bugs live in GitHub issues.
- **The guide for agents that make images through the command API**:
  `apps/lopsy-web/SKILL.md` (published at `/SKILL.md`). Its driver,
  recipes and snippets are tested against the editor page
  (`e2e/skill-recipes.spec.ts`): update it when a command it names changes.
- **How to write e2e tests**: `apps/lopsy-web/e2e/GUIDE.md`. Read it before
  writing one.
- **The command registry the menus, keys and panels run through**: the
  "Commands" section of `apps/lopsy-web/CLAUDE.md`.
- **What HDR support exists and what it would take to finish**:
  `apps/lopsy-web/docs/hdr-support.md`.
- **The engine migration (WebGL to a pass layer to wgpu) and this layout**:
  `docs/engine-migration-plan.md`.
- **The spec for Photonamous**, a photo library and RAW editor that
  stores originals in the user's Google Drive and hands off to Lopsy:
  `docs/photonamous-spec.md`. Its proof of concept: what it does,
  `apps/photonamous/FEATURES.md`; how to run, test and deploy it,
  `docs/photonamous-setup.md`.
- **The plan to make Photonamous edit in linear light, with correct
  colour, WebGPU and HDR**: `docs/photonamous-linear-plan.md`.
- **What Photonamous' main thread does today, measured, and the shelved
  plan to move its engine into a worker**:
  `docs/photonamous-engine-worker-plan.md`.
- **Where pixel buffers still live in JavaScript**:
  `docs/pixel-data-debt.md`.
- **Contributor workflow for AI-assisted PRs**: `AGENTS.md`.
- **Small facts about the codebase worth remembering**: `MEMORY.md`.
  Consider adding to it when you discover a helpful technique or fact.

## Commands

The repository is a pnpm workspace (`pnpm-workspace.yaml`; pnpm's version
is pinned in the root `package.json`, `packageManager`). Run scripts from
the repository root with `pnpm run`: the root scripts forward to Lopsy
unless the name says otherwise (`:photos` or `:photonamous` for
Photonamous, `:ui` for `packages/ui`). Install with
`pnpm install --frozen-lockfile`; never use npm, which would write a
`package-lock.json`. A package a workspace imports must be in its own
`package.json`: pnpm does not hoist undeclared ones.

```bash
pnpm run dev          # Both apps' dev servers, set up to hand off: Lopsy :5173, Photonamous :5174
pnpm run dev:lopsy    # One app's dev server alone; also dev:photonamous
pnpm run build        # Production build (both engine builds, then the app)
pnpm run test         # Vitest unit tests
pnpm run test:e2e:gate [spec ...]   # Your e2e run: the specs your change can affect (Checks, below); also test:e2e:gate:photos
pnpm run test:e2e     # The full Playwright suite: the nightly's, not yours (Checks, below); also test:e2e:photos
pnpm run lint         # ESLint, plus the pixel-debt and GL-debt checks
pnpm run typecheck    # tsc --noEmit
pnpm run wasm:build   # Build the engine to WASM. ALWAYS pnpm run, never wasm-pack directly
pnpm run wasm:build:e2e   # The same engine for local e2e runs, built in a third of the time; also wasm:build:wgpu:e2e
pnpm run test:e2e:prod <spec>   # A spec against lopsy.art, to see whether a failure is already there; also test:e2e:prod:photos
pnpm run wasm:test    # cargo test for the engine
pnpm run test:ui      # Vitest for packages/ui; also typecheck:ui, lint:ui
```

Tools run directly, not through `pnpm run` (`pnpm exec playwright test`,
`pnpm exec tsc`, `pnpm exec vitest`), must be run from `apps/lopsy-web/`, where their
configs are. `cargo` is run from `engine/`.

## Checks

The e2e specs run at three levels. Each has its owner and its command;
do yours and leave the others to theirs.

1. **The gate: you, while you work on a change.** `pnpm run
   test:e2e:gate` (Lopsy) or `test:e2e:gate:photos` (Photonamous), with
   the spec files the change can affect, or with none to let the selector
   choose from the diff against origin/main, uncommitted files included
   (`scripts/e2e-select.mjs --local`). One run: 4 workers, no retries, a
   stop after 3 failures, a cap on each test and on the run, a watchdog
   that stops a run gone quiet, and the `@measure` and `@expensive` specs
   left out (`scripts/e2e-gate.mjs` says how).
2. **CI: GitHub, on every PR, each layer of a stack included.** The unit
   tests, lint, typecheck, the Rust tests, and the e2e specs the PR's
   changes can affect, in headless Chromium on WebGL
   (`scripts/e2e-select.mjs`, mapped in `scripts/e2e-map.mjs`), sharded
   as the jobs "E2E targeted (<app>, i/n)". "E2E report (<app>)" appears
   only when a shard failed, and publishes `playwright-report-<app>`. The
   workflow runs on `pull_request` only: a branch gets CI when its PR
   opens, or with `gh workflow run "PR Checks" --ref <branch>`.
3. **The nightly: the full suites, run by a dedicated Claude instance on a
   schedule, with its own playbook.** `pnpm run test:e2e` and
   `test:e2e:photos`: every spec, the measurement and marathon specs
   included, with the configs' retries and timeouts. An agent working on
   a change does not run them: each takes an hour or more on this shared
   machine, and the nightly reports what they find.

When you run the gate:

- Name spec files exactly (`e2e/white-balance.spec.ts`): the gate runs
  that file and no other. Playwright's own filter would run
  white-balance-raf too.
- Rerun only what failed, with the line the gate prints
  (`pnpm run test:e2e:gate --last-failed`). After a second failed rerun,
  stop and run the spec against production, `pnpm run test:e2e:prod
  <spec>` (Lopsy) or `test:e2e:prod:photos`, not a build of the base
  branch: production is the baseline. Few specs can run there:
  `scripts/e2e-prod.mjs` lists them and says why the rest cannot. For a
  PR stacked on an unmerged branch, the parent PR's CI run is the
  baseline.
- Never add a measurement or expensive spec "to be safe" (tagged
  `@measure` or `@expensive`, listed in `scripts/e2e-map.mjs`): they take
  minutes a test, and most mean something only on the machine's GPU or
  with the real samples. When your change is to what one of them checks,
  name it with `--include-expensive` (raw-parity for the RAW decode and
  the develop stages, with the samples).
- Give every command a wall-clock cap. A quiet run is a hung run: the
  gate's watchdog stops one after five quiet minutes; outside the gate,
  stop it yourself.
- Photonamous: the gate runs every spec on WebGPU, and the specs that
  touch rendering (the map's `rendering` and `renderer` sets) on WebGL
  too. `--both-renderers` is for a change to a renderer itself.
- UI work: build the UI and show it to Seamus first; write or update its
  browser tests once he has settled it.
- Don't rerun locally what CI checks on each layer of a stack. Before a
  push, add only what CI cannot do: real-GPU tests and specs that need the
  real samples.
- A check goes in the browser only when the browser is its value: real
  layout, focus order across the page, pointer and keys through the real
  stack, the engine's pixels on WebGL or WebGPU, file pickers, service
  workers, an axe scan of the real page. Pure logic, formatting, state
  transitions, a component's text and accessible names, and command
  refusals are unit or component tests.

Also:

- One heavy Rust build at a time on this machine (a wasm build, `cargo
  test`): sccache is the cache every worktree shares.
- For e2e, build the engine with `pnpm run wasm:build:e2e` and
  `wasm:build:wgpu:e2e`: no LTO and no wasm-opt, the same pixels as the
  release build. Leave `wasm:build` to deploys and size checks.
- Put `date '+%H:%M:%S'` before and after every long step, and end the
  report with a table of the times.

## Git

- Branch names: `theseamusjames/<short-description>`.
- One logical change per commit.
- **Semantic commit messages** using the [Conventional Commits](https://www.conventionalcommits.org/) format:
  - `feat: add brush pressure sensitivity` — new feature or capability.
  - `fix: correct undo positioning for cropped layers` — bug fix.
  - `refactor: extract blend mode dispatch to separate module` — code change that doesn't add features or fix bugs.
  - `perf: pre-allocate dab buffer in brush hot path` — performance improvement.
  - `test: add unit tests for flood fill edge cases` — adding or updating tests.
  - `docs: update AGENTS.md with pixel data policy` — documentation only.
  - `chore: update wasm-pack to 0.14` — build, CI, dependency updates.
  - `style: fix CSS token usage in layers panel` — formatting, styling, no logic change.
- Use a scope when it adds clarity: `feat(brush): add scatter control`, `fix(compositor): correct mask sampling order`.
- Keep the subject line under 72 characters. Use the body for details if needed.

## Example Images
Sometimes you'll need example images to test image editing, particularly when working with RAW image formats. 
- For RAF images, I have an open source, free to use library of sample images available at https://github.com/theseamusjames/sample-raf-images.
- Never try to create RAW image for testing. You need real sample images because the file formats vary significantly.
- For other images, you can use https://placecats.com/1920/1080 where 1920 and 1080 are values you can adjust to get a photo in those dimensions.

## Visual design

- Never use a coloured left border (or any edge stripe) as an indicator
  of state or kind. Choose what fits the context instead: a dot beside
  the label, an icon, a check, a fill or a word. `MEMORY.md` has examples.

## Dependencies

- Minimize dependencies. Before adding a package, consider if it can be done in < 50 lines of code.
- Current stack: React, Vite, Vitest, Playwright, Storybook, Zustand, Lucide React, Rust/wasm-pack (engine).
- No CSS frameworks. No UI component libraries (no MUI, Chakra, Radix, etc.).
- UI that more than one app uses lives in `packages/ui` (`@lopsy/ui`): put a
  new shared component there rather than in one app for another to import.
- Fonts: Inter (UI), JetBrains Mono (monospace). Self-hosted woff2 in each
  app's `public/fonts/`, declared in `@lopsy/ui/styles/fonts.css`.

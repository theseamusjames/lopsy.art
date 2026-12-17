# Memory

## render() skips clean frames — mutations must set needs_recomposite

`render()` (lib.rs) returns early unless `engine.needs_recomposite` is
set. Any new engine code that changes what the composite looks like
(layer pixels, masks, overlays, adjustments, viewport) must set the
flag — layer-texture writes should call `engine.mark_layer_dirty(id)`,
which also invalidates the group pre-adjustment cache. If a new
operation renders correctly in tests that read the composite texture
but shows a stale canvas in the app, a missing dirty mark is the first
thing to check. Marching-ants / text-cursor animation deliberately does
NOT dirty the engine — it repaints only the 2D overlay canvas via
`renderOverlayFrame()`.

## `pushHistory` must run BEFORE any GPU pixel mutation, not after

`pushHistory()` snapshots whatever is *currently* on the GPU for the
active/dirty layers at the moment it's called — it does not take a
"before" document/pixels argument (except the `before` GPU-capture
override used by live-editing sessions like text). A store action
that computes+applies a GPU-mutating side effect (uploads baked
pixels, renders a warp, etc.) and only calls `pushHistory` afterward
captures the **post-mutation texture** paired with **pre-mutation
metadata** — undo then restores the old metadata on top of already-
mutated pixels (effect re-enabled + already-baked pixels = doubled
effect; text reverted + new glyphs still on canvas; liquify undone
but warp still applied). This exact bug shape hit rasterize-layer-style
(#903), liquify apply (#816), and text-edit commit (#813). Fix:
reorder so `pushHistory(label)` runs before the function that mutates
the GPU texture (see `rasterizeLayerStyle` in `document-slice.ts`,
and `applyLiquify` in `liquify-actions.ts`, which restores the
pre-warp preview before pushing). A guard that decides *whether* to
push (e.g. "are there enabled effects to bake") must be checked
first and kept side-effect-free so it's safe to call before
`pushHistory` without doing the mutation twice. A test that only
compares JS-side/metadata-derived pixel dimensions (e.g. the store
layer's `width`) will NOT catch this class of
bug — it requires reading actual GPU content via `__readLayerPixels`
before/after undo and comparing opaque pixel counts or values.

## GPU layer writes must also mark the store's `dirtyLayerIds`

`pushHistory` reuses the previous entry's GPU snapshot handle for any
layer that is NOT in the store's `dirtyLayerIds` and whose x/y/w/h are
unchanged. `engine.mark_layer_dirty` (Rust) only drives recompositing —
the history slice never sees it. So a JS path that writes a layer
texture through the engine (float composites, affine/perspective
transforms, …) must also call `clearJsPixelData(layerId)`, or every
later history entry silently shares a stale texture. This bit chained
selection Moves / nudges / Free Transform drags (#925): each gesture
rewrote the float's layer texture via `compositeFloat*` without
touching `dirtyLayerIds`, so undo restored the marquee correctly but the
pixels stayed at the first drag's result. Tests for this must do 3+
gestures (the first two entries always get fresh copies) and assert on
`__readLayerPixels` at each undo step — selection bounds and transform
handles restore correctly either way.

## Text re-renders must mark the layer dirty too

Committed text layers are re-rendered straight into their GPU texture by
`apply-text-setting.ts` (`rerenderLayer`, the font-load refresh). The
"GPU layer writes must also mark the store's `dirtyLayerIds`" rule above
applies: without `clearJsPixelData(id)`, the snapshot undo takes of the
live state reuses the previous handle whenever the layer's x/y didn't
move (text layers skip the width/height check), and redo restores the
old glyphs (#1370). Strikethrough never moves a text texture's top-left,
so toggling it is the reliable e2e repro; weight and colour changes
usually shift x/y by a pixel and hide the bug.

## Memories should be inlined in MEMORY.md, not in separate files

Keep everything in this single file. No separate memory files in .claude or elsewhere.

## Performance optimization workflow

When diagnosing perf issues, write a benchmark e2e test that reproduces the exact user scenario on a large canvas (4K+). Profile with CDP (`Profiler.start/stop` via `page.context().newCDPSession`), collect per-event timestamps (unsorted, to preserve temporal patterns), and compute self-time per function from the profile's nodes/samples/timeDeltas. Fix one bottleneck at a time and re-run the same test to verify. Temporarily disabling suspect code paths (early return) to confirm they're the bottleneck before writing a real fix is very effective. See `apps/lopsy-web/e2e/brush-perf-6k.spec.ts` for a working example that profiles brush strokes, marching ants, and move-tool drag.

## All pixel manipulation must happen in Rust/WASM engine, never JS Canvas 2D

## Live tool drags must not rebuild/upload a full-res mask per pointer move

`setSelectionMask` (selection_gpu.rs) uploads a full-document texture on
every call (now as R8 bytes expanded on the GPU by `upload_mask_texture`,
#1381 — it used to be a CPU RGBA expansion plus f32 bands). Calling
`setSelection` on each pointer move (as the marquee tool used to) floods the
WASM bridge and drops to <1fps on large canvases, with seconds of catch-up
after a fast drag. Fix: drive the live drag from a tiny analytic preview kept
*outside* the Zustand stores (`apps/lopsy-web/src/tools/marquee/marquee-preview.ts`) so
mutating it doesn't trip the render dirty flag (no GPU recomposite), draw the
marching ants from geometry on the 2D overlay (`renderMarqueeDraftAnts`), and
materialize + commit the real mask once on pointer up. The rAF loop animates
the preview via the overlay-only path (gated on `getMarqueePreview()`).
`getSelectionEdges`/`traceSelectionContours` also take an optional `scanBounds`
so they scan only the selection bbox, not the whole canvas — used by lasso/wand
which still trace per frame.

The Move tool follows the same rule for selection drags and held arrow-key
nudges: only `setSelectionBounds` changes mid-gesture, and
`renderSelectionAnts` translates the traced outline by the shift between the
bounds it traced at and the current bounds. The nudge's translated mask is
deferred in `live-float.ts` (`deferNudgeMask`) and written by
`flushNudgeMask` on keyup, window blur, pointer-down or a float commit (#1382).

## Undo snapshots use normalized u16, not raw FP16 bits

Undo snapshots read GPU RGBA16F textures as normalized u16 (value * 65535) and restore by dividing back (u16 / 65535). This linear encoding can't preserve FP16's extra precision at small magnitudes. Values above ~0.03 round-trip losslessly; darker values can shift by a few FP16 ULPs (worst case ~8 ULPs near 0.001).

| Value range | FP16 ULP | u16 step | u16 steps per FP16 step | Lossless? |
|---|---|---|---|---|
| ~1.0 | 9.77e-4 | 1.53e-5 | ~64 | Yes |
| ~0.5 | 4.88e-4 | 1.53e-5 | ~32 | Yes |
| ~0.03 | 1.53e-5 | 1.53e-5 | ~1 | Borderline |
| ~0.01 | 7.6e-6 | 1.53e-5 | ~0.5 | No — loses 1-2 ULPs |
| ~0.001 | 9.5e-7 | 1.53e-5 | ~0.06 | No — loses ~8 ULPs |

Not worth fixing. The precision loss is perceptually invisible — sub-1-bit error in deep shadows only. Fixing would require storing raw FP16 bit patterns instead of normalized u16, changing the readback/upload pipeline in texture_pool.rs and the compressed snapshot format.


## Browser encoders already ICC-tag wide-gamut canvas exports

Chromium's `toBlob`/`convertToBlob` on a display-p3 canvas embeds the
color profile itself: PNG gets an iCCP chunk, JPEG an APP2 ICC_PROFILE
segment, WebP an ICCP RIFF chunk (JPEG/WebP are tagged even for sRGB).
Post-encode metadata insertion (`@lopsy/image-metadata`, `packages/image-metadata`) must
detect existing color chunks/segments and skip — a second profile is
invalid and readers pick the first one. Verified empirically with the
Playwright Chromium build (2026-06).

## A file space no canvas holds: render for it on an sRGB canvas, then retag

A canvas can only be tagged sRGB or Display P3, but an 8-bit export in
another space (Photonamous' Adobe RGB (1998)-compatible JPEG) can still
come out of one: the engine's output step renders for the file
(`setCanvasFileOutput`), the canvas stays sRGB so `drawImage` and the
encoder copy its numbers unconverted, and the file is tagged after.
Chromium tags every JPEG it encodes (an sRGB canvas's as sRGB), and Lopsy's
`withJpegIccProfile` keeps an existing profile, so the browser's tag must be
taken out first (photos-core `export/color-tag.ts`) or the file is labelled
sRGB. A space with another white (ROMM RGB, D50) is converted with Bradford
in `colorimetry::conversion`, and its ICC white is the profile
connection space's D50 itself, so its `chad` is the identity and the
profile's colorants equal ISO 22028-2's matrix.

## cargo fmt/clippy are not CI-enforced and the repo doesn't conform

`.github/workflows/pr.yml` runs only wasm-build, ESLint, typecheck, and
Vitest. `cargo fmt --check` fails with ~1,190 pre-existing diffs
repo-wide — don't reformat unrelated files; check that your own hunks
are clean by diffing the violation count against a pristine checkout
(`git archive HEAD engine | tar -x -C /tmp/...`).

## Font loading: catalog-baked TTF paths + latin css2 subset

The font catalog (`apps/lopsy-web/src/utils/font-catalog.ts`, generated by
`apps/lopsy-web/scripts/generate-font-catalog.ts`) bakes each family's google/fonts
repo TTF path (`ttfDir`/`ttfFile`/`ttfWeightFiles`) so the engine loader
fetches one exact URL — repo filenames follow no derivable convention
(`Roboto[wdth,wght].ttf`, `PT_Sans-Web-Regular.ttf`, `PTM55FT.ttf`).
Two gotchas verified empirically (2026-07): css2 responses list
non-latin subsets FIRST, so extracting the first `url()` yields a binary
with no A–Z glyphs (use `extractFontUrlPreferLatin`); jsDelivr 403s any
repo file over 20 MB (big CJK/emoji fonts must use the css2 fallback).
Audit all ~1,940 fonts anytime with
`pnpm dlx tsx apps/lopsy-web/scripts/check-font-loading.ts` (~10s, HEAD-only, report in
`.context/font-check-report.json`).

## Local Font Access API (`queryLocalFonts`) gotchas

Chromium-only and exposed **only in secure contexts** — in Playwright a
`page.setContent()` page on about:blank is NOT secure (no
`window.queryLocalFonts`), a real `http://localhost` page is. Chromium
145 raises the permission prompt with no user gesture, but rejects with
`SecurityError: Page needs to be visible` while the tab is hidden (an
occluded window counts — the Claude-in-Chrome MCP tab hit this). Without
permission it resolves to an **empty array** rather than rejecting, and
headless grants it via `context.grantPermissions(['local-fonts'])`. `FontData.blob()` hands
back a per-face SFNT (macOS `true`-tagged TrueType, CFF `OTTO`, TTC
members already split) that `fontdb::load_font_data` parses as-is.

## `[data-testid="canvas-container"]` never appears without a document

`App.tsx` renders nothing but a start screen while `documentReady` is
false — there's no auto-created document on load (the only auto-create
effect is gated on a `?lighthouse` URL param). An e2e `beforeEach` that
does `page.goto('/'); ...; waitForSelector('[data-testid="canvas-container"]')`
before any `createDocument` call hangs for the full test timeout. Call
`createDocument` (helper or store) first, in the test body or a
beforeEach that also creates the doc — see `text-tool.spec.ts`'s
beforeEach for the pattern. Also: `createDocument(w, h, false)`
(non-transparent) seeds a second raster layer ("Layer 1", active) above
"Background" via `create-document.ts`'s flat-mode check — only
`createDocument(w, h, true)` gives you the plain single-background
layout most tests assume. Every document also always ends with a
"Project" root group layer, so `layers.length` after N flat layers is
N+1.

## This sandbox runs many concurrent Claude sessions — expect e2e flakiness under load

`ps aux` during heavy work shows multiple unrelated `wasm-pack`/`vite`/
`playwright`/headless-Chrome processes from other worktrees running at
once. Undo/redo-adjacent e2e tests in `merge-down.spec.ts` intermittently
fail or need Playwright's built-in retry under this contention (verified
by re-running the *unmodified* suite and reproducing the exact same
failures with no code changes at all) — layer counts land one short of
expected right after undo/redo, most often on whichever test runs
immediately after the first in a file. Before treating an undo/redo e2e
failure as a real regression, rerun the same test in isolation and rerun
the untouched baseline under the same load to rule out ambient flakiness.
## Canvas2D stroke-count perf regressions: spy on `stroke()`, don't trust sandbox wall-clock

For a perf bug whose fix is "stop calling a Canvas2D method once per item"
(e.g. #923, `renderSelectionAnts` calling `stroke()` per traced contour),
prefer instrumenting `CanvasRenderingContext2D.prototype.stroke` in the page
(monkey-patch, count calls, restore after) over asserting on rAF wall-clock
frame times. In this sandbox, `initEngine` fires-and-forgets
`loadBuiltinBitmapBrushes()`, which decodes each builtin brush PNG via
`OffscreenCanvas.getContext('2d').getImageData(...)` — on this environment's
substituted/mismatched Chromium build that call is pathologically slow
(seconds, not sub-ms) and runs in the background regardless of what the test
is doing, so it randomly dominates any CDP `Profiler` capture or rAF
frame-time sample with cost that has nothing to do with the code under test.
A call-count assertion (e.g. "stroke() fires ~2 times per overlay frame
regardless of a mask having 2 or 18,000 islands") is deterministic and
immune to that noise, and fails hard against the unfixed per-item code path.
See `apps/lopsy-web/e2e/marching-ants-perf.spec.ts`.
## cosmic-text has no cross-style / cross-stretch fallback

`Attrs::matches` keeps only faces whose `style` and `stretch` equal the
request exactly, and the fallback iterator then runs through *other
families*. So an italic-only family (Zapfino: fsSelection ITALIC, style
name "Regular") or a condensed-only one (Impact: usWidthClass 3) silently
renders in Inter. `text_gpu.rs` snaps the request to the family's
available faces (`snap_face_attrs`) before shaping; keep that in mind
before building `Attrs` anywhere else. The same filter applies to the
per-glyph fallback chain, so `TextRendererState::new` registers the bundled
Inter Regular again for every other style/stretch under the family
"Lopsy Fallback" (`register_fallback_for_every_style`); without it ★ or →
in italic or condensed text drew NO GLYPH boxes (#1157, #1164), and an
italic request for a family not loaded yet panicked ("no default font
found").

Weight is effectively a filter too: `FontFallbackIter` only takes the
requested family's face when `font_weight_diff == 0`, and family names
compare case-sensitively. `set_text_content` therefore resolves the
stored family spelling (`resolve_family_name`) and the weight
(`resolve_weight`: exact face → static instance of a variable face →
nearest shipped weight) first.

## Variable fonts render only their default instance unless instanced

cosmic-text 0.12 never applies variation coordinates (rustybuzz shaping
and swash rasterizing both run at the default instance), and fontdb
registers a variable face once, at its default weight — Montserrat[wght]
is Thin (100). `variable_instance.rs` bakes a requested `wght` into a
static TrueType (skrifa draws gvar-varied outlines, HVAR/phantom
advances) that is registered as an extra face of the same family.
Also: css2 WOFF2 subsets drop name ID 16, so a variable css2 file is
named after its default instance ("Montserrat Thin"); the loader
registers binaries under the catalog name via `loadFontDataForFamily`.


## Tutorials and the blog are static pages generated at build time — never add a root 404.html

`/tutorials/` and `/blog/` are plain HTML emitted into `dist/` by `apps/lopsy-web/scripts/vite-plugin-site.ts`
from `apps/lopsy-web/tutorials/<slug>/index.md` and `apps/lopsy-web/blog/<slug>/index.md` (renderers in
`apps/lopsy-web/src/site/tutorials/` and `apps/lopsy-web/src/site/blog/`; the blog reuses the tutorials'
layout and Markdown). Both sections share one `/sitemap.xml`. In dev the
same plugin serves them from memory with drafts included. Cloudflare Pages serves
`dist/tutorials/<slug>/index.html` at `/tutorials/<slug>/` and treats the whole
site as an SPA only because there is **no top-level `404.html`** — adding one
would break deep links into the editor. Canonical tutorial and post URLs end in `/`.

## Layer textures hold straight (non-premultiplied) alpha

blend.glsl, composite.glsl and every layer-texture producer assume straight
RGBA; only the in-progress brush stroke texture is premultiplied (blend
passes `u_srcPremultiplied = 1` for it). Two things silently break this and
show up as a dark fringe on anti-aliased edges (#815): fixed-function
`ONE, ONE_MINUS_SRC_ALPHA` blending of a coverage-weighted colour into a
layer, and hardware LINEAR filtering when resampling a layer (transparent
texels are black, so their RGB bleeds in). Composite "over" in the shader
against a copy of the destination instead, and resample with
`samplePremulBilinear` (`//#include premul_sample`, see
`gpu/shaders/premul_sample.glsl`). The group-adjustment scratch is also
straight alpha — blend it with `premultiplied = false`.

## Read layer texture size AFTER ensure_layer_full_size, not before (#848)

`apply_op`/`apply_staged` (filter_gpu.rs) call
`engine.ensure_layer_full_size(layer_id)` internally, but only right
before they read the layer texture for the actual pass. If a caller
reads `texture_pool.get_size(tex_handle)` *before* invoking
`apply_op` — e.g. to compute a shader uniform like
`u_layerSize` — it sees the lazy 1x1 placeholder size on a
never-painted layer, not the doc-sized texture `apply_op` is about
to expand it to. `filter_pattern_fill` (commands/filter/render.rs) had
exactly this bug: `u_layerSize=(1,1)` made every fragment sample the
pattern texture's first texel, producing a solid block instead of a
tile. Fix: call `ensure_layer_full_size` (or `ensure_layer_covers`,
both idempotent no-ops when already correct) yourself before reading
the size, same as the precedent fix in `fill_with_color` (#765). Other
call sites that read `texture_pool.get_size` directly are safe only if
they don't need that size *before* delegating to `apply_op` /
`apply_staged`.

## E2E: prove "no GPU readback on this event" by counting readPixels

`window.__wasmBridge` is an ES module namespace — wrapping its exports
does not intercept the app's own imports. To assert that an input event
does no synchronous GPU→CPU read, patch
`WebGL2RenderingContext.prototype.readPixels` with a counter and bracket
the event with a window **capture** listener (runs before the app's
window-level pointer handlers) and a later-registered window **bubble**
listener (runs after them). See `apps/lopsy-web/e2e/mask-gpu-undo-780.spec.ts`.

## E2E: verify a GPU-work reduction by replaying the shader on the CPU

When an optimisation must not change output (scissoring, skipping
passes), record what the engine actually draws and replay it: in
`page.addInitScript`, patch `getUniformLocation` (tag locations with
their program and name — `ShaderProgram::location` caches lazily, so the
first query happens at first use, after the init script), `useProgram`,
`uniform1f/1i/2f` and `drawArrays`, snapshot the uniforms on each draw of
the program you care about, then recompute the shader's formula per
texel in the page and compare the whole texture (quantise to fp16 when
`EXT_color_buffer_float` exists, else u8). See
`apps/lopsy-web/e2e/mask-dab-scissor-1020.spec.ts`.

## A module's `outline: none` loses to reset.css's `:focus-visible` ring

`@lopsy/ui/styles/reset.css` draws the default focus ring with
`:focus-visible { outline: … }`, specificity (0,1,0), and both apps import
it after their components (last in `main.tsx`), so it comes later in the
cascade than every CSS Module. A module rule of the same specificity, such
as `.slider { outline: none }`, therefore loses and the reset's ring still
shows; Storybook imports the reset first, so there it wins, and the two
disagree. To change or remove a ring, write the module's own
`:focus-visible` rule (`.slider:focus-visible { … }`, (0,2,0)), as the
shared Slider does.

## E2E: a native `<input type="range">` ignores synthetic key events

`locator.dispatchEvent('keydown', …)` runs the page's handlers but not the
browser's default action, so a native range never moves. Use
`page.keyboard.press` or `down` (trusted events). A held key is
`keyboard.down` repeated, then one `keyboard.up`: one key-up, so one commit
from the shared Slider. In Chromium, Page Up and Page Down step a tenth of
the range, and a press on the track moves the value to it before any drag.

## Content bounds of a GPU texture: reduce on the GPU, don't read it back

`content_bounds_gpu::texture_content_bounds` folds a texture into a
column strip and a row strip (`content_bounds_reduce.glsl`) and reads
back only `w + h` texels; its occupancy test matches
`crop_to_content_bounds` on a `read_rgba` result exactly. Use it (or
`layer_manager::layer_content_bounds`) instead of `read_pixels` +
`crop_to_content_bounds`, which at 4K is a 256 MB float readback plus a
16M-pixel CPU scan (#1021). Count readback size in e2e by summing
`width × height` in a patched `readPixels` — see
`apps/lopsy-web/e2e/move-grab-content-bounds-1021.spec.ts`.

## GLSL `smoothstep(edge0, edge1, x)` is undefined when edge0 == edge1

The GLSL ES spec leaves `smoothstep` undefined when `edge0 >= edge1`
(not just an error — implementations may return anything). A shader
parameter that can reach 0 and gets added/subtracted symmetrically
around a midpoint (`mid + p`, `mid - p`) will collapse both edges to
the same value exactly at `p == 0`, and different GPU backends handle
that differently — `halftone.glsl`'s Softness slider hit this at
`u_contrast == 0.0`: on the ANGLE/SwiftShader backend used in this
project's headless test runs, `smoothstep(r, r, dist)` evaluated to 1
for every `dist >= r`, making light halftone cells render fully opaque
instead of tiny dots (issue #878). Passing edges in reversed order
(`edge0 > edge1`) is *not* itself the bug — the standard
`t*t*(3-2t)` formula is still well-defined and even useful for getting
a decreasing falloff without a separate `1.0 - smoothstep(...)`, as
long as `edge0 != edge1`. The fix is to floor the separation between
the two edges at a small epsilon (`max(param, 1e-4)`) before computing
them, so they're never exactly equal — indistinguishable visually from
a true hard step, and keeps the parameter continuous down to 0.

## Group-adjustment routing must track nested `children` arrays

`syncGroupAdjustments` sends each routed group a *flattened* descendant list,
but adding a layer to a sub-group replaces only that sub-group's `children`
array — the routed ancestor's own `children` reference is unchanged. Its
"unchanged, skip" fast path therefore compares `walkedChildren` (the
`children` array of every group the descendant walk visited) rather than
`group.children` alone; otherwise the new layer never enters the ancestor's
`child_ids` and the group's finalize pass covers it (#940).

## Every `sampler2D` a shader declares must point at a safe unit — even unused ones

WebGL rejects a draw (INVALID_OPERATION, nothing written) when *any*
active sampler of the current program is bound to a texture attached to
the draw framebuffer — whether or not the shader actually samples it on
this draw (`u_hasMask == 0` does not help). Program uniforms persist
across draws, so a sampler set to unit 1 by one caller still reads unit 1
for the next caller that reuses the program without setting it. Unit 1
then holds whatever was bound last, often a since-released texture that
the pool has just handed out as the new render target (same size →
same pooled texture). That silently wiped layers on crop→expand after a
⌘C (#964). Rule: whenever a shader with an optional texture (e.g.
`clipboard_copy`'s `u_maskTex`) runs without it, point that sampler at
the unit holding the source texture (`mask_sampler_unit` in
`layer_manager.rs`).

## The blur shader outputs straight alpha — callers that add its RGB must re-multiply

`gaussian_blur.glsl` premultiplies each tap and un-premultiplies the
result (#929). A caller that treats the blurred RGB as additive energy
(Bloom) must multiply it by the blurred alpha, or every pixel within the
kernel's support gets the full source colour, which shows up as a hard-edged
block (#959).

## Long UI-driven e2e builds on SwiftShader: bake effects, Shift+click brush lines

Every enabled layer effect (glow, stroke, shadow) is re-rendered on each
recomposite, and under the headless SwiftShader backend each one adds roughly a
second per frame. The thumbnail `readPixels` then waits for it, so a sheet with
a dozen live effects makes every click take 5–10 s. Rasterize Layer Style as
soon as an element is finished, as `apps/lopsy-web/e2e/composition-cosmic-xray.flow.ts` does.
On a document that heavy, a brush *drag* also gets cut short: the
hold-to-smooth timer (1500 ms, `tools/smooth-line`) fires between two slow
pointer-moves and ends the stroke (#983). Paint deliberate linework as click +
Shift+click chains (straight-line strokes) instead of multi-point drags.

## Sandboxed e2e runs: fonts can silently fall back

Some cloud sandboxes block `cdn.jsdelivr.net` (the engine's Google Font TTFs)
and give headless Chromium no route to `fonts.googleapis.com` (the canvas
path-text renderer's `@font-face`), even though `curl` through the proxy
works. Nothing errors: straight text renders in Inter and path-bound text in a
generic serif. `apps/lopsy-web/e2e/composition-uncharted-fjords.spec.ts` shows a
`page.route` shim (`FJORDS_FONT_DIR`) that serves TTFs from a local mirror and
fetches Google Fonts CSS/woff2 with curl. Also: point text has `width: null`,
so size things from `__readLayerPixels` content bounds, and deselect the
current path (Paths panel) before drawing a new Pen path on top of it, or the
presses edit the old path.

## UI-driven photo collages: gotchas from `composition-masked-monk`

- **Dropping a file** (a `drop` event on the canvas container carrying a
  `File`) adds it as a new layer, auto-fits it if it's larger than the
  canvas, selects its alpha and switches to Move. `dropPhoto` in
  `apps/lopsy-web/e2e/composition-masked-monk.flow.ts` does this from a fixture on disk.
- **A gradient composites over the layer (#1023).** Opaque stops still cover
  the whole layer or selection, so fence each opaque band with a marquee;
  transparent stops keep what is underneath.
- **Add Mask does not enter mask edit mode.** Click the row's
  `Edit mask for <name>` thumbnail before painting or dragging a gradient,
  or the stroke lands on the layer's pixels.
- **With a text layer active, the Text tool's options bar edits that
  layer.** Select a non-text layer before you set the size, font and weight
  for the next line. Type lines from the bottom up so a click never lands
  inside an earlier text box.
- **ColorPicker clicks on the last pixel row or column of the SV square
  are ignored.** Keep programmatic clicks a couple of pixels inside it (the
  flow's `pickColorIn`), or black comes out as the previous colour.
- **The Healing Brush keeps a thin foreign line's tint**, because it matches
  the destination's mean colour. Use the Clone Stamp for a grass blade or a
  wire.

## Undo snapshot handle ownership (#1005)

- Handles in `undoStack` / `redoStack` entries (layer `gpuSnapshots` and
  `maskSnapshots`) are owned by the sweep in `app/store/snapshot-ledger.ts`,
  run from a store subscription on every stack change. Don't release them by
  hand. A handle outside history (pre-snapshot cache, Move pre-float, text
  pre-edit capture) is released by its holder until a push hands it over.
- Engine snapshot ids are recycled from a free list, so "largest handle"
  is only a high-water mark. For leak checks in e2e compare
  `window.__gpuSnapshotCount()` with the distinct handles referenced by both
  stacks (`apps/lopsy-web/e2e/undo-snapshot-release-1005.spec.ts`).

## The texture pool reclaims one-off sizes late — delete them

`TexturePool::release` keeps a free texture for reuse. Eviction
(`engine/src/gpu/pool_policy.rs`, both backends) keeps at most 2 free of a
size, and free texels at most `max(8 Mi texels, texels in use)`, least
recently released destroyed first. So a stream of distinct sizes (a float
growing on every pointer-move, #1019; a document resized at every step of a
Straighten drag) is bounded, but can still hold as much free as is in use.
Delete textures whose size won't recur with `TexturePool::delete(handle)`,
and make per-move growth geometric (`lopsy_core::float_growth`). To assert
on VRAM in e2e, hook
`WebGL2RenderingContext.prototype` createTexture / deleteTexture /
texImage2D / texStorage2D (tracking the bound texture per unit) — see
`apps/lopsy-web/e2e/transform-float-growth-vram-1019.spec.ts`.

## WebGL pool textures are immutable (`texStorage2D`), uploads are `texSubImage2D`

WebKit's GPU process holds more for a texture specified with
`texImage2D(..., null)` than for one made with `texStorage2D`: with a
40 MP photo's working image in a phone-sized WebKit window, 1.02 GB
against 0.76 GB once the photo is ready, and 1.3 GB against 1.1 GB during
a Perspective drag (`footprint -p <pid>`, several runs each). So the WebGL
`TexturePool` allocates with `texStorage2D` (RGBA16F or RGBA8), and
nothing may specify a pool texture again: no `texImage2D`,
`copyTexImage2D` or mipmaps on one. `upload_canvas` needs the canvas,
`w` × `h` and the texture at one size and fails otherwise.

Measuring a page's own process there is harder: WebKit on a Mac collects
JavaScript garbage late and not the same way twice, so the same drag ends
anywhere between 0.7 and 1.9 GB. Two runs each way are not enough to tell
a cause from that; compare the GPU process, or profile allocations in
Chromium (`HeapProfiler.startSampling` with the collected objects kept).

## Vertical text glyph forms live in the renderer, not the shaper

cosmic-text 0.12 shapes horizontally and has no feature switches, so the
OpenType `vert` feature never runs. `render_text_layer_software` swaps each
vertical glyph for its `vert` alternate itself (`vertical_forms.rs`, a GSUB
single-substitution lookup) and otherwise applies the UAX #50 fallback from
`lopsy_core::vertical_orientation` (Tr → quarter turn, 、。 → upper right) as
a swash render transform; layout, caret and hit-testing are untouched (#1080).
`tests/fixtures/LopsyVerticalTest.ttf` is a synthetic font (ー with a `vert`
alternate, 「 and 。 without) — e2e serves it as a catalog family by routing
that family's jsDelivr TTF URL (`apps/lopsy-web/e2e/text-vertical-forms-1080.spec.ts`).

## A multi-layer transform is a "float" to the engine

The Move tool's several-layers transform (`app/interactions/layer-transform.ts`,
`layer_transform_gpu.rs`) keeps one source texture per layer in
`EngineInner::layer_transform`. `hasFloat` returns true while it is live and
`dropFloat` ends it, so every site that bakes the Move float (history push,
other tool's press, ⌘D, undo) bakes it too without knowing about it. The JS
side (`live`) is only trusted while `hasLayerTransform(engine)` agrees.
`commitLiveFloat` calls `commitLayerTransform()` *before* `commitMoveFloat()`:
the latter runs `forgetLiveFloat()`, which forgets the session without
baking, and the bake is what re-renders the session's text layers (#1165).

## GPU timing in Playwright, and comparing the live canvas with an export

Headless Chromium on this Mac has **no WebGL2 at all** without ANGLE flags;
`--use-gl=angle --use-angle=metal` gives the real GPU (Apple M4 Max), the
config's default `--use-angle=swiftshader` gives SwiftShader. For frame cost,
time `__readCompositedPixels()` (forced recomposite + full readback) or drain
the engine's own context with a 1×1 `readPixels` in a rAF callback — rAF
intervals alone hide GPU time. See `apps/lopsy-web/e2e/effect-cache-perf.spec.ts`.

The exported PNG is tagged with the document's colour profile (Display P3),
so decoding it through `<img>` converts the colours and it will not match the
canvas readback. Decode with
`createImageBitmap(blob, { colorSpaceConversion: 'none' })` to get the stored
values; live and export then agree within ±2 per channel
(`apps/lopsy-web/e2e/effect-cache-invalidation.spec.ts`).

## Running a layer-texture operation on a layer mask

Filters (and anything else keyed on `layer_textures[id]`) can run on a
layer's mask without a mask variant: `begin_mask_filter_target(id)` swaps the
mask into the layer's texture slot and sets the descriptor's rect to the
mask's origin/size, `end_mask_filter_target` folds the result to grey
luminance, crops it back if a filter grew it, and swaps everything back
(#1150). The JS side is `runOnFilterTarget` in
`app/MenuBar/filter-target.ts`; the end call's wasm-bridge wrapper marks the
mask GPU-dirty for history. Begin and end must bracket synchronous engine
calls only — a composite frame in between would draw the mask as the layer.

## Optional ligatures are broken up after layout, not in the shaper

cosmic-text 0.12 shapes with a fixed, empty feature list, so `liga` is
always on. With letter spacing ≠ 0, `set_text_content` re-shapes each
multi-character glyph of a non-joining script with swash (`liga`/`clig`/
`dlig`/`hlig` off) and stores the result in `TextLayerState::ligature_splits`
(`ligature_split.rs`, #1185). Every consumer of `run.glyphs` that places or
draws glyphs must go through `expand_run_glyphs`, or the caret and the render
disagree about where "f" and "i" are.

## Measure a text raster's offset with `textRasterBounds`, not `renderTextLayer`

An upright text layer's `x`/`y` is `anchor + renderOffset`, so recovering
its anchor needs the offset the rasterizer would use. `textRasterBounds`
returns the same `[w, h, offset_x, offset_y]` as `renderTextLayer` from the
shared planning pass (`plan_text_raster`) without allocating or compositing
the raster. `measureTextFrame` caches it per layer id by props JSON (a move
replaces the layer object but not its props, #1223); the cache drops out
when `text-layout-generation.ts` is bumped by the wasm-bridge wrappers for
`loadFontData*` and `removeTextLayerState`. `__textFrameOffsetMeasureCount()`
counts the measurements in dev.

## `readPixels(…, UNSIGNED_BYTE)` from an RGBA16F target fails silently

On a float render target WebGL2 only accepts `RGBA`/`FLOAT` (plus the
implementation's own `IMPLEMENTATION_COLOR_READ_*` pair, `HALF_FLOAT` in
Chromium). An `UNSIGNED_BYTE` read raises `INVALID_OPERATION`, leaves the
buffer untouched and logs nothing the e2e console guard catches. The
Healing Brush read its region means this way for years and got zeros
(#1218). Keep small per-dab results on the GPU (`texelFetch` from a tiny
pool texture) instead of reading them back at all.

## E2E: prove a GPU pass is scissored by recording each draw's pixel area

Patch `enable`/`disable` (SCISSOR_TEST), `scissor`, `viewport` and
`drawArrays` in `page.addInitScript`, and inside the pointer-event bracket
(see the readPixels note above) record each draw's area: the scissor rect
∩ viewport when the test is on, else the viewport. Assert the largest is
dab-sized and that the scissor test is off when the event ends — see
`apps/lopsy-web/e2e/retouch-dab-scissor-1219.spec.ts`.

## `apply_op` / `apply_staged` grow the layer to the document — JS must follow or not use them

`apply_op` and `apply_staged` call `ensure_layer_full_size`,
which re-origins a cropped layer's texture to `min(0, x)`. A caller that
doesn't then run `syncLayerAfterFullSize` (or otherwise update `x`/`y`/size)
leaves the store with the old cropped origin, and the next descriptor push
draws the content at twice its offset (#771, #783, #1367). For per-texel
shaders (colour matrices) use `apply_pointwise_op_full_layer`, which
keeps the texture's geometry and sizes the scratch to it.

## Lab documents: anything written into a texture must be Lab-encoded

In Lab mode every layer texture and the composite hold encoded CIELAB, and
only `final_blit.glsl` / the export path decode. Colours that JS hands to
the engine (brush colour via `encodeColorForEngine`, effect colours in
`layerToDescJson`) must be encoded first, and shaders that do RGB maths on
the composite (`adjustments.glsl`, `vignette.glsl`) decode/re-encode via
`//#include lab` (`gpu/shaders/lab_common.glsl`) when `u_docColorMode == 1`.

## Never pass objects that reach large typed arrays as React props

In development, React 19.2's performance track diffs every re-rendered
component's changed props (`addObjectDiffToProperties` in
`react-dom-client.development.js`) and lists a typed array found within two
levels of a prop **index by index**, then structured-clones the list into
`performance.measure`. A `layer` prop reaches `layer.mask.data`, so each mask
change on an 1800×1200 document cost ~0.5–1.4 GB of transient heap and a few
in a row crashed the tab with "Data cannot be cloned, out of memory" (#1408).
Production builds don't do this. Pass ids and read big data with a store
selector inside the component (hook state isn't diffed), as `LayerRow` /
`MaskThumbnail` do. `apps/lopsy-web/src/panels/LayerPanel/LayerPanel.test.ts` shows how to
observe the track under Vitest (stub `console.timeStamp` and
`performance.measure` before importing React). Heap sampling misses this
garbage unless `includeObjectsCollectedByMajorGC` is on; measure with
`HeapProfiler.collectGarbage` + `Performance.getMetrics` instead
(`apps/lopsy-web/e2e/mask-heap-1408.spec.ts`).

## A texture left bound to a unit can turn a later draw into a silent no-op

Sampler uniforms persist on a program, and texture units keep whatever was
last bound. If a unit still holds a texture the pool has since handed to a
new owner, any draw into that texture by a program whose sampler points at
the unit is a WebGL feedback loop: Chrome logs `GL_INVALID_OPERATION:
Feedback loop formed between Framebuffer and active Texture` and the draw
writes nothing — even when a flag like `u_hasMask == 0` means the sampler is
never read. A deleted layer's mask left on TEXTURE2 by the compositor broke
every float composite into the next layer that got its texture (#1414; #964
was the same shape). Unbind extra units after the draw that used them, and
point unused samplers at a unit holding the draw's source. The console line
is the tell: capture console errors in e2e repros of "the operation did
nothing" bugs.

## A custom control can't stop the global arrow-key nudge from its own keydown

`useKeyboardShortcuts` listens on `window` in the capture phase, so it runs
before any React handler and `stopPropagation` in the control is too late.
A `role="slider"` div that handles arrows would step itself *and* nudge the
active layer. Put `HANDLES_ARROW_KEYS_ATTR` (`@lopsy/ui/a11y/arrow-keys`) on
the element to opt out, as `ColorWheel` and `@lopsy/ui`'s `ZoomReadout` do;
`native-control-keys.ts` reads it. Native range, radio and select controls
are already exempt. Photonamous's Edit view listens in the bubble phase, so
there `stopPropagation` is enough; a shared control that owns the arrows
does both.

## Splitting a raw-decode stage into bands: prove the halo, don't guess it

The RAF pipeline after white balance (`render_rgb`) only reads a bounded
neighbourhood per pixel, so `render_band` renders row bands with
`BAND_HALO_ROWS` of context and stays bit-identical to a whole-frame
decode. If you add or widen a stage in `render_rgb`, bump
`RENDER_REACH_ROWS`. `tests/raf_bands.rs` compares 6-row bands against the
whole frame on a noisy synthetic RAF (`tests/support/synthetic_raf.rs`), and
it fails once the halo is below the real reach (12 rows fails, 18 passes),
so run it after any change there. Anything that needs the whole frame
(phase detection, gray-world WB, statistics) belongs in `prepare_raf`.
Workers get the params as the JSON string Rust wrote. Never re-serialize
it in JS, or the floats can drift by an ulp.

## History: metadata entries hold no pixels, and removed layers keep theirs

A `kind: 'metadata'` history entry has no GPU handles, because its action
changed no pixels. Restoring one keeps the live textures. That is only right
when every step between the live state and that entry was a metadata step,
so a multi-step jump (`undoBy` / `redoBy`) goes through `planHistoryJump`,
which takes the pixels from the nearest pixel entry along the path. Also,
`syncLayers` can leave a removed layer's texture in the engine, and
`add_layer` reuses an existing texture. A layer that comes back on redo
therefore shows whatever its texture held when it was removed. Test history
changes by comparing every row reached by a jump against the same row
reached one step at a time
(`apps/lopsy-web/e2e/autofix-1543-1545-history-jump-mask-selection.spec.ts`).

## Non-Normal blend math must never see negative channels
RGBA16F layer and composite textures can hold slightly negative values (a
dithered gradient ramping to 0 did). `sqrt`, `pow` and divisions in the
blend formulas turn those into NaN, and a NaN in the composite survives
every opaque layer above it (`dst * (1 - a)` is still NaN when `a = 1`).
`blend.glsl`'s `blendMode` clamps both inputs to `>= 0` first, and shaders
that write layer pixels should clamp their own output (#1557).

## Liquify dabs compose by resampling the old field at the moved point
A backward-mapped warp field `disp` composes with a new dab `delta` as
`disp_new(p) = delta(p) + disp_old(p + delta(p))` (bilinear sample).
Updating `disp_old(p)` in place — e.g. rotating it for Twirl — is only exact
while the brush centre never moves; with a moving centre the error grows
every dab into stair-step tearing (#1565). The Liquify field can be checked
from an e2e test by warping a one-level-per-pixel grey ramp: each pixel's
value is then the x it was pulled from.

## wasm-opt download blocked in the sandbox: use the dev build
`pnpm run wasm:build` has wasm-pack download binaryen for `wasm-opt`; when
the sandbox can't reach that GitHub release the build fails. `pnpm run
wasm:build:dev` skips `wasm-opt` and is enough for running e2e tests.
`pnpm run wasm:build:noopt` is a release build without `wasm-opt`: a third of
the dev build's size and much faster at decoding (a 40 MP RAF is slow in the
dev build). Use it for anything that opens real photos.

## WebGL: unbind sampler units before drawing into a texture the compositor samples
On WebGL a draw into a texture that is still bound to a texture unit for
sampling is a feedback loop and is silently dropped. The compositor
leaves the last layer/mask textures it sampled bound, so the first draw
after a frame into one of them (a pencil click on a layer mask, #1660)
vanished while drags worked, because each later segment followed a pass
that rebound the units. Writers that render straight into a layer or mask
texture call `engine.gpu().unbind_textures(n)` first (a no-op on wgpu).
Today the pass layer unbinds every unit it bound when a pass ends, and the
WebGL texture pool unbinds after its own binds (allocate, upload, set a
parameter) through `BoundTexture`. A newly allocated texture left on unit 0
was read by any unbound sampler (a circle brush's `u_selectionMask` with no
selection), so the first dabs into a fresh stroke texture vanished until a
frame rebound the units: a Shift+click line painted nothing (#1921). A test
for this class collects the console's "Feedback loop formed" warnings.

## A 1:1 copy through the `blit` shader is not exact on a large texture
`blit.wgsl` samples the pool's linear-filtered textures at the interpolated
UV. On a 1500×2100 texture that UV lands a hair off the texel centre, the
sample takes a sliver of the neighbour, and antialiased edges shift by a
step (49 → 50) — even on SwiftShader. Undo snapshots drifted that way on
every trip (#1741). A copy that must be bit-exact (snapshot, restore,
Duplicate Layer) goes through `copy_exact.wgsl`, which uses `textureLoad`
at the fragment's integer position.

## Lifting a resampled edge through its own mask leaves a fringe
A selection carried through a Move-tool scale/rotate (`applyTransformToMask`)
and the resampled pixels share the same bilinear edge, so a lift through
that mask takes `alpha × mask` and leaves `alpha × (1 − mask)` behind. Once
the float is gone (Undo → Redo, or a bake) the next Move drag left a faint
outline (#1675). `transform-lift-mask.ts` remembers such masks (by array
identity, per layer) and `floatLayerSelection` lifts through a mask with the
resampling's coverage divided back out. While a transform is still pending
the store's `selection` deliberately holds the *pre-transform* mask and
bounds; the float and the ants re-derive from it through `uiStore.transform`.

## Sandbox: Playwright wants a Chromium build that is not installed
`pnpm run wgsl:check` (and any Playwright launch) can fail with "Executable
doesn't exist at /opt/pw-browsers/chromium_headless_shell-1208/..." while
`/opt/pw-browsers` holds a different build (1243). Downloading browsers is
blocked, so run a copy of the script that imports `@playwright/test` by
absolute path and passes `executablePath:
'/opt/pw-browsers/chromium_headless_shell-<build>/chrome-headless-shell-linux64/chrome-headless-shell'`
to `chromium.launch`. Headless WebGPU (SwiftShader) and WebGL both work
that way. There is no Vulkan adapter either, so the native render tests
(`--features native`) skip themselves.

## Sandbox disk: cargo targets and production builds fill the allowance
The session's writable disk is a fixed allowance, so `df -h /` shows
"Avail" near 0 when it is spent, and pushes then fail with ENOSPC (the
pre-push hook writes). With several agent worktrees, the big users are
each worktree's `engine/target` (3–7 GB apiece) and production builds:
`apps/lopsy-web/dist` is about 900 MB because of the tutorials. A
worktree that only needs the engine can copy
`packages/engine-web/pkg` from one that built it instead of
building its own, and production builds should be deleted after the test
that needed them.

## Photonamous tests: real RAFs and import order
Photonamous' RAF e2e reads real camera files from `LOPSY_RAF_SAMPLES`: clone
github.com/theseamusjames/sample-raf-images (sandboxes often have it at
`/home/user/theseamusjames/sample-raf-images`). Never fabricate one. The
importer prepares files concurrently, so of two identical files in one
batch, either may be kept and the other marked duplicate: a test with the
default concurrency must not assume which (CI saw both orders).

Where Playwright's pinned Chromium build is missing (see "Sandbox:
Playwright wants a Chromium build that is not installed"), each suite has
its own way in: Photonamous' configs take `PLAYWRIGHT_CHROMIUM_EXECUTABLE` or
fall back to `$PLAYWRIGHT_BROWSERS_PATH/chromium_headless_shell`;
photos-core's browser harness takes `PW_CHROMIUM_PATH` (and run it with
`CI=1`, or it may reuse another worktree's server on its fixed port);
Lopsy's configs need a wrapper config that sets
`launchOptions.executablePath` and `--project=chromium`. Seeded or
many-scenario Vitest tests need an explicit timeout: Vitest's 5 s default
fails them on a loaded machine.

## Photonamous accessibility: browser facts that bit
- Chromium fires `focusout` on a focused element when it is removed from
  the DOM, so "close on focus out" code also runs on re-renders that
  replace the focused node.
- `inert` does not apply through an element with `display: contents`; put
  it on a real box.
- Input placeholders render #757575 unless styled, which fails 4.5:1 on
  Photonamous' dark surfaces: give them `--ph-text-muted`.
- Setting `inert` on the page behind a dialog in the same render as
  React StrictMode's double effect sends the dialog's returned focus to
  the wrong place; Photonamous applies it a frame later.

## Photonamous e2e: Lopsy's side of a handoff without Lopsy
A spec can play Lopsy with `context.route` on Lopsy's origin (the dev
default `http://localhost:5173`) serving a page that speaks
`packages/handoff`'s messages: say `lopsy:ready`, take `photos:document`,
answer `lopsy:received`, send `lopsy:save` (a `.lopsy` needs only its
`LOPSY\0` magic; the render must be a real PNG). That makes a real
document in a test library in seconds, with no Lopsy server and none on
that port reached: `e2e/edit-documents.spec.ts`. Read a popup's address
with `waitForURL`; `url()` straight after the `page` event can be empty.
And the grid's ids (`useOrderedIds`, the filmstrip's source) are item ids:
`assetId#versionId` for the versions of an open stack, so resolve them
with `parseItem` (`library/items.ts`), never `view.assets.get(id)`.

## UI preference: no coloured left border as an indicator
A coloured left border (or any edge stripe, such as an inset box-shadow
bar) used to mark state or kind is always wrong, in either app and on the
sites. What replaces it depends on the context; choose what fits: a dot
beside the label, an icon, a check, a fill, or a word. Examples in the
code: Photonamous' History, Versions and Masks lists mark the current or
selected row with a 6 px accent dot (every row keeps the dot's slot, so
labels line up); Lopsy's toasts show their kind with a dot in its colour;
tutorial notes are a tinted box; the Edit view's filmstrip marks the open
photo with its accent border alone (it had a 4 px bar along the bottom
edge as well, removed in December 2026).


## Stopping a dev server that pnpm started: kill its process group
`pnpm run dev` runs the script through `sh -c`, and on Linux (dash) that
shell does not hand over to Vite: killing the pnpm process leaves Vite
running, holding its port. `scripts/dev.mjs` (the root `pnpm run dev`)
starts each app as its own process group and signals the group, so pnpm,
the shell and Vite stop together; it forwards Ctrl+C itself, since those
groups don't get the terminal's.

## Library writes: test them on the real session, not the fake
The app's `?backend=fake` session (`apps/photonamous/src/app/fake/`)
never validates ops, so a malformed write passes there and fails only on
a real library (`photos-core`'s session rejects it as "not bounded JSON",
and the user sees nothing). `recipeFields` once copied every object leaf
as a crop rectangle, which broke New version, Rotate, Flip and Reset on
any photo with an area. Cover library writes with `openLibrary` and
`TestAdapter` (`packages/photos-core/src/library/areas.test.ts`), and
write a recipe's object leaves with `recipeLeafJson`.

## Primary buttons: the shared colours, even when a dialog draws its own
Use `Button variant="primary"`. A dialog that styles its own primary
button (several of Lopsy's do: `.applyButton`, `.createButton`,
`.exportButton`) takes `@lopsy/ui`'s `--color-primary-bg`, `-hover`,
`-active` and `--color-primary-text`, never `--color-accent` under white
text (2.75:1). The accent stays for selection, toggles and borders.

## Photonamous on both engine builds
Photonamous runs the wgpu build by default (`src/engine/renderer-choice.ts`,
through the renderer plugin in `packages/engine-web/vite/` with its own choice module). The e2e
suite follows `PHOTONAMOUS_RENDERER` (`wgpu` by default, or `webgl`) for
the dev server and the browser flags at once; `e2e/renderer.spec.ts`
checks the page ran it. Engine exports whose type differs by build
(`createEngine`, readbacks) come from `src/engine/wasm.ts`, and ESLint
refuses them from the glue. In dev, `performance` resource entries ending
`.wasm?import&url` are the dev server's modules for `?url` imports, not
downloads of the wasm. Edits under `apps/photonamous/src` or its Vite
config while a Playwright run is going reload or restart its dev server
and fail tests at random: wait for the run to end.

## Decoding a Display P3 PNG for a P3 canvas
In Chromium, `createImageBitmap(p3Png)` with the default
`colorSpaceConversion` keeps the file's P3 colours when the bitmap is drawn
into a `display-p3` canvas (checked for an 8-bit iCCP PNG and a 16-bit cICP
PNG: P3 red stays 255, 0, 0). `colorSpaceConversion: 'none'` is wrong
there: the numbers are taken as sRGB and converted (P3 red became 234, 51,
35). Keep 'none' for data that is not colour, such as the gain map.

## Photonamous' screen-only views and reads
With the working space, `sampleColor`, `readDevelopHistogram` and
`readHdrHistogram` read the kept rendered image, taken before the area
overlay and the clipping warning are drawn, so they need no views-off scope.
The sharpening mask view is drawn inside the live develop chain, but the
engine now reads the photo under it for those three reads (their doc
comments say so), so the app's linear path never opens the scope for them,
whatever view is on. The legacy (8-bit) path still holds every view off.
## Glyph outlines are filled by our own rasterizer, not zeno

zeno (swash's `Render`) sums signed area per pixel and clamps it, so where
two contours of one glyph overlap (variable fonts never merge them) and
both have an edge in a pixel, that edge pixel is drawn about twice as
bright (#1806). `render_glyph_unhinted` still lets `Render` handle colour
outlines and bitmaps, but fills plain outlines with
`engine/src/document/text/glyph_raster.rs`: 64 scanlines per pixel row,
crossings walked with a winding count so overlaps merge before coverage is
taken. `engine/tests/fixtures/AzeretMono-wght-latin.woff2` (served by
`e2e/font-fixtures.ts`) has the overlapping P that reproduces it.

## A command that refuses before calling the store can skip work the store does anyway

Several store functions do work even when there is "nothing to do": Undo
and Redo finalize a pending stroke, drop a live Move float and record a
deferred text-layer entry with empty stacks; Select > Inverse commits a
live float with nothing selected; Merge Down flushes layer data when it
cannot merge. A command that pre-checks and throws before calling the
function silently loses that, and the menu or key bound to it changes
behaviour. Call the function first and refuse afterwards from what it
left (`history.undo`, `select.invert`, `layer.merge-down` in
`src/commands/`).

## Commands bound to the UI: one toast, never two

`invokeFromUi` toasts a refused `CommandError` with the `notice` it
carries. Many wrapped functions toast their own refusal (`addLayer` in an
Indexed document, `addBorder`, `readSelectionBrushTip` on an empty tip).
When the command refuses after such a call, throw with `notice` null or
the user sees the message twice; when it refuses before calling, carry
the notice the UI's own refusal had or the menu goes silent. The
`e2e/surface-*` specs assert the exact `toasts(page)` list, so they
catch both.

## The pixel-debt check also fails when a file has fewer allocations than its budget

`scripts/check-pixel-debt.mjs` (run by `pnpm run lint`) fails when a file
outside its allowlist gains a typed-array or `ImageData` allocation, when
an allowlisted file exceeds its budget, and when an allowlisted file has
FEWER than its budget. Moving such code from one file to another (out of
a component into a plain module) means moving the budget in the same
change: lower the old file's entry and add the new file's.

## A/B against older source with a worktree, not `git checkout <rev> -- src`

`git checkout <rev> -- apps/lopsy-web/src` brings back, as staged files,
the files the branch deleted or renamed, and `git checkout HEAD -- …`
afterwards does not remove them: they stay in the tree, get compiled and
tested, and show in `git status` as new files that must be removed by
hand. A second `git worktree add` at `<rev>` avoids it.

## Playwright: Shift+lowercase letter, and the shared system clipboard

`page.keyboard.press('ControlOrMeta+Shift+e')` delivers `e.key === 'e'`
with `shiftKey`; a handler that matches `e.key` alone takes it for the
unshifted shortcut (Merge Down). Press shifted letters in upper case.
The system clipboard is shared by every Playwright worker, so a test that
needs it empty, or reads back what it wrote, can fail under parallel runs
when another test copies in between. `pasteOverText` in
`e2e/surface-helpers-keys.ts` puts known text there and retries until the
paste event carries it.

## Hold-to-smooth depends on the identity of the gesture state object

`gestureMove` (`src/app/interactions/gesture-session.ts`) arms the brush's
hold timer with the `state` object of that move, and the timer smooths
only if `session.stateRef.current` is still that same object. Move
handlers mutate the state in place; only down, up and the smooth itself
replace it. A move handler, or a refactor of the session, that replaces
or copies the state on each move disables hold-to-smooth with no error.

## Photonamous e2e: a large library without importing it, and counting reads

A spec that needs hundreds of photos seeds them rather than import them
through the page (`library-place.spec.ts` imports 120 and that is already
most of its time):
`apps/photonamous/e2e/seeded-drive.ts` runs photos-core's `openLibrary`
in the Playwright process, on a `GoogleDriveAdapter` whose `fetch` is the
fake Drive's, and adds assets whose previews are small JPEGs drawn in the
page (never a RAW). The page then signs in as a second device. A thousand
photos take about two seconds. The previews carry `recipeHash(DEFAULT_RECIPE)`
and `PIPELINE_VERSION`, or the app would try to render them again from
originals that are not photos.

To see what the page reads, add a route after `routeFakeDrive` on the same
target (the newest route runs first) and end it with `route.fallback()`:
`watchThumbnailReads` there records each thumbnail's `alt=media` GET and
can delay or hold it. Two facts that shape any such count: the Drive
adapter paces itself to ten requests a second in first-come order
(`TokenBucket` in `storage/http-transport.ts`), so a request handed to it
cannot be overtaken (one cancelled while queued gives its turn back, and a
rate limit holds the whole bucket); and a fresh Playwright context has an
empty device cache, so every preview is a network read, while a reload in
the same context reads none.

## A panel that slides in: focus it without scrolling, and measure it at rest

Two things a slide-in animation (a `transform` from a few pixels off) does
to a panel that takes focus as it opens (`@lopsy/ui/Drawer`):

- `focus()` scrolls the focused element into view, and it scrolls
  ancestors with `overflow: hidden` too. A panel that starts its slide
  past the window's edge moved the whole Edit view up by the slide's
  distance, for good. Focus it with `{ preventScroll: true }`.
- An e2e test that reads its `boundingBox()` right after it opens gets a
  place mid-slide. Wait for it:
  `el.getAnimations({ subtree: true }).map((a) => a.finished)`
  (`atRest` in `apps/photonamous/e2e/mobile-layout.spec.ts`).

## Enter in a field that moves focus to a button presses the button

A key press is three events. When Enter's `keydown` in a text field does
something that moves focus to a button (closing the drawer the field is
in gives focus back to the drawer's button), the `keypress` that follows
lands on that button and clicks it: the drawer opened again. The field's
handler calls `preventDefault()` on the Enter it acts on (the album name
field in Photonamous' sidebar).

## Playwright touch: a second `tap()` on the same element is a double tap

With `hasTouch`, two `tap()`s on one element a few hundred milliseconds
apart are a double tap to Chromium (`dblclick` fires), however much
script ran between them. A test that only means to select the same tile
again taps another tile instead. `hasTouch` alone also makes
`(hover: none), (pointer: coarse)` match in Chromium, which is how a spec
reaches a touch-only style; the WebKit fixture here (`e2e/test.ts`) does
not pass `hasTouch` on, so such a test skips itself outside Chromium.

## Noise on a lattice: test the hash, and keep cells to whole pixels

Two things made Photonamous' grain repeat, and neither shows in a small
crop or a unit test of one value. First, a hash that mixes its inputs
almost linearly (`lopsy_core::finish::hash`, a two-word PCG) is 30 to 43 %
correlated with itself at a handful of offsets a few hundred pixels long,
whatever the seed: measure a new hash by the autocorrelation of a field of
it (an FFT over 2048 × 2048; chance is about 0.002) before using it for a
fine pattern. `cell_hash` / `include/lattice_hash.wgsl` passes. Second,
value noise whose cells are a fraction of a pixel wide (1.05, 1.75) drifts
against the pixel grid: a pixel on a lattice point has the hash's full
contrast and one midway between four has half, so contrast rises and falls
in a weave whose period is `cell / (cell − 1)` pixels. Dividing by the
spread of the interpolation weights evens the contrast but leaves a weave
of sharpness; whole-pixel cells, with a size in between drawn as a mix of
the two lattices either side, leave none (`finish::grain_octave`).

## A slow canvas frame holds back the whole page's frames (Chromium)

A render call only hands the GPU its passes; it returns in under a
millisecond however long the picture takes. So a free main thread says
nothing about whether the page keeps up. Chromium presents a canvas frame
only once the GPU has taken everything drawn for it, and its GPU process
waits for that in the swap (`IOSurfaceImageBacking::WaitForCommandsToBeScheduled`
in a trace, on WebGPU and WebGL alike): every other frame of the page, a
slider's thumb included, waits behind a picture that takes 70 ms. Two
things fix it together, and one alone does not: render one picture at a
time (`queue.onSubmittedWorkDone()` on WebGPU, a fence on WebGL, both
behind the engine's `markGpuWork` and `isGpuWorkDone`), and
draw a slow picture without touching the canvas, then blit it in a later
frame once the GPU is done (the engine's `renderPicture` and
`showPicture`; `apps/photonamous/src/engine/gpu-work.ts`). To see what is
really presented, read `PipelineReporter` events from a trace
(`browser.startTracing`), as `dragSeries` in
`apps/photonamous/e2e/edit-speed.spec.ts` does.

Do not edit anything under `src/` while a Playwright run is measuring or
testing: Vite reloads the page in the middle of it, and the failure looks
like a bug in the app.

## A canvas with no context cannot be encoded, and a browser may answer with another type

`new OffscreenCanvas(1, 1).convertToBlob({ type })` throws ("has no
rendering context") until the canvas has a context: ask for a 2D one
first. And an encoder asked for a type it cannot write does not fail: it
answers with a PNG, so the only way to know whether a browser writes WebP
is to encode and read the blob's `type` (Photonamous'
`src/engine/webp-support.ts`; Safari and Playwright's WebKit answer PNG).
Anything that encodes WebP checks the type of every blob it gets back.

## Only Inter and Jersey 10 are self-hosted

`--font-mono` names JetBrains Mono first, but no file in either app's
`public/fonts/` is JetBrains Mono: monospace text is drawn in the
device's own face (`SF Mono` on a Mac). That is harmless in the UI and
matters wherever text becomes pixels in a file: Photonamous' watermark
names its second font "Monospace" for that reason, and its look can
differ between devices.

## A resample that tiles must repeat exactly: texel reads and whole-picture positions

Photonamous' lens pass (`engine/src/gpu/shaders/develop/lens.wgsl`) is
bit-identical between a tile and the whole picture because of three
choices, each of which a later geometric pass (perspective) must keep:
the destination position is `@builtin(position)` plus the layer's integer
origin, never an interpolated uv; source positions are computed in the
whole picture's pixels and moved into the tile's texture by subtracting an
integer origin, which is exact in f32; and the kernel reads texels with
`textureLoad` and weights from the position's fraction, since a GPU's
filtering hardware rounds its weights (8 bits of fraction) and differs
between devices. `engine/tests/lens.rs` assembles tiles and compares
`to_bits`; an origin off by one fails it, which is how to check such a
test can fail.

## Checking a lens model against the camera's own picture

A camera's RAW usually embeds a JPEG the camera rendered with its
corrections. Block matching the engine's reduced render against it
(`engine/core/tests/dng_lens.rs`) proves a warp's sign, centre, radius and
orientation conventions in one number (the Leica sample: 0.41 px mean at
1/8 size corrected, 12.2 px uncorrected). It does not prove fall-off or
colour: the JPEG has the camera's own tone and colour rendering, and a
small preview may not be warped at all (a phone's was not).

Two measures that do work against a JPEG, both in
`engine/core/tests/raf_lens.rs`. Fall-off: fit the JPEG's tone and the
extra gain by radius together over blocks of the whole frame
(`log2(render) = P(log2(jpeg)) − g(ρ)`); a tone line fitted on the centre
alone reads the JPEG's shoulder as missing gain wherever the corners are
brighter than the centre. Colour fringes: measure red and blue against
green on planes made from the mosaic one colour at a time; a demosaiced
render carries green's detail into red and blue and shows a third of the
offset or less, and a JPEG's own red and blue edges follow its luma, so
it hides most of what a camera left or over-corrected.

## A recipe leaf whose default depends on the photo: null, not a second default

Photonamous' Sharpen, Edges only, Noise and Color noise default to values
that depend on the photo (RAW or not, its ISO). They are `null` in the
recipe until set, and `null` means "this photo's default", resolved in
one place (`packages/photos-core/src/library/detail-defaults.ts`,
`detailOf`). That keeps one constant default recipe, so `recipeHash`,
`isDefaultRecipe`, the leaves a new version writes, undo's value-before
and the import's preview hashes need no knowledge of the photo, and
copied edits and presets carry "unset" to a photo with other defaults.
The alternative, resolving the default where a stored version is read,
would have had to teach each of those about the photo. A consequence to
remember: retuning the defaults' table does not change any recipe's hash,
so stored previews of untouched RAW photos do not re-render by themselves.

## Chroma smoothed apart from luminance must follow it, or grain turns to colour

A noise filter that smooths chroma (R − Y, B − Y) and adds it back to an
unsmoothed luminance puts the luminance grain into all three channels as
the same absolute amount. On a coloured surface that changes the ratio
between channels pixel by pixel: dark grain comes out more saturated (red
speckle on skin). `lopsy_core::denoise`'s finish scales the smoothed
chroma by the pixel's luminance over the smoothed luminance (clamped, with
a floor for deep shadow), so grain keeps the surface's colour. The
measures in `engine/tests/noise_review.rs` showed it as fine colour noise
that no Color noise setting removed.

## Measuring noise after a nonlinear curve: the mean moves without a bias

A filter that keeps the mean of linear data still changes the mean of the
encoded picture: the display curve is concave, so less noise reads a
little brighter in midtones, and near black, where negative values clip,
less noise reads darker (a dark frame's encoded mean fell by a quarter
under both the old and the new noise reduction). Check a filter's bias on
the linear data, as `lopsy_core::denoise`'s tests do, not on the rendered
picture.

## What the browser hands the engine from a wide-gamut or HDR picture (Chromium, measured)

Measured in Chrome for Testing 158, below. Playwright 1.58's Chromium (145,
what CI installs) differs: an `ImageBitmap` drawn on the sRGB float16
canvas is clipped to sRGB (an `<img>`, a fill and `putImageData` are not),
and WebGL's float upload of an 8-bit Display P3 canvas clamps to sRGB (a
float16 Display P3 canvas, and the bitmap itself, arrive unclamped). So
`browser-decode.ts` asks the canvas, by drawing a bitmap of P3's red, not
its `colorType`, and falls back to a float16 Display P3 canvas there.

A canvas uploaded to a WebGL **float** texture (`texImage2D(RGBA16F, FLOAT,
canvas)`, what `uploadLayerPixelsFromCanvas` does on a float pool) arrives
converted to sRGB but **unclamped**: a Display P3 canvas (8-bit or
`colorType: 'float16'`) filled with P3 red reads back 1.093, -0.227,
-0.150. The working space's input step decodes the extended sRGB curve, so
those colours survive into linear Rec. 2020 with no engine change
(Photonamous' `src/engine/browser-decode.ts` relies on it). The 8-bit pool
clamps. Drawing an image on a 2D canvas clips it to **the canvas's** gamut:
a BT.2020 AVIF's red on a Display P3 canvas becomes P3's red. An **sRGB
float16** canvas is not clipped at all (it holds extended sRGB): the same
red reads 1.248, -0.388, -0.142, so that is the canvas to decode wide
pictures into. A 2D canvas, float16 or not, tone-maps an HDR (PQ/HLG) picture to
SDR: `toneMapping: { mode: 'extended' }` is not taken on a headless SDR
display, and `rec2100-*` are not `PredefinedColorSpace` values. An
`ImageBitmap` uploaded straight to a float texture keeps HDR: a 10,000-nit
PQ white reads 5.23 (extended sRGB, about 48× SDR white). The wgpu
upload (`copy_external_image_to_texture`) was not measured. The headless
shell (Chrome for Testing 158) also decodes JPEG XL.

## A Sony ARW's vignetting is already in its sensor data when the camera corrected it

An ARW's raw IFD carries the lens's distortion, colour fringe and
vignetting tables (0x7037, 0x7035, 0x7032) and a switch for each (0x7036,
0x7034, 0x7031). The sensor data keeps the lens's distortion and fringes
whatever their switch says, but not its vignetting: with the camera's
vignetting correction on (switch 257, or 272), the uncorrected render's
fall-off matched the camera's JPEG within 0.08 EV on three bodies, and
applying the table again overcorrected by 0.6 to 0.9 EV at radius 0.85.
So `arw::lens` applies the vignetting table only where the switch says
off (256). Measure such a convention with `engine/core/tests/arw_lens.rs`
(the RAF lens check, shared in `tests/support/lens_check.rs`);
`LOPSY_ARW_LENS_MODEL` tries other units and knot radii without a code
change. The conventions were measured locally on sample ARWs with
these tables (an A5000, an A7 III, an A7 IV).

The distortion table's knots reach the frame's corner (radius 1), and
where the table is read depends on the lens: a barrel table that is 0 at
the centre is read at the fill scale's multiple of the radius
(`arw::lens::table_reach`), a pincushion table and one that carries its
own scale at the centre at the radius itself. Two bodies had suggested
the radius itself over knots to 0.95; on 29 files that left the corrected
render 2.3 pixels from the camera's JPEG at the median, against 0.5.
Measure a convention on many lenses of both kinds before fixing it: point
`LOPSY_ARW_SAMPLES` at every ARW at hand, not the pinned few.

An ARW opens with the corrections its camera had on: each of its
distortion and fringe tables is in use unless the file's switch for it
says the camera's correction was off (`LensDescription::opening`; of 42
real files with tables, 30 open with both, 10 with fringes alone and 2
with neither). The app's one switch shows such a photo mixed, and a
press turns all of the data on. The file is the source of truth, so the
photo does not change shape against the camera's own picture. Its
vignetting table is read but not offered (`SonyModel::applies_vignetting`,
off in `SONY`): the unit is a guess, and the camera's JPEG cannot measure
it, since where the switch says off the JPEG keeps the fall-off too. A
flat field shot with the correction off would settle it.

## Test ICC profiles are written by the tests, and kept as one fixture

No real printer profile is in the repository. `engine/core/tests/support/synthetic_icc.rs`
writes SYNTHETIC ones from the ICC layouts (an invented printer of a known
gamut: half sRGB's chroma, a lifted black, a warm paper; and a matrix/TRC
profile), and `engine/tests/render.rs` includes the same file by `#[path]`.
The print preview's e2e fixture, `apps/photonamous/e2e/fixtures/synthetic-print.icc`,
is that writer's output: `the_e2e_fixture_is_the_synthetic_printer` fails
when they differ, and `LOPSY_ICC_FIXTURE_UPDATE=1` writes it again. For
real profiles, point `LOPSY_ICC_SAMPLES` at a folder of them (ghostscript's
`iccprofiles/` are a quick public set) and read the test's notes.

## Telling a colour fringe from a coloured object: contrast in stops, then share

A fringe (`lopsy_core::defringe`) is a thin rim of one hue beside a
strong edge. Measuring the edge as contrast in stops (log luminance with
a floor) within a few pixels makes the test the same at any exposure and
keeps a purple flower against its leaves (a stop or two) out of it; the
floor keeps noise in deep shadows from reading as stops. A purple object
against a bright sky has a strong edge too: what tells it from a rim is
how much of a larger box (three edge reaches) its hue fills (about
1/(2·3) for a rim along a straight edge, about half at an object's own
rim). Small objects of a fringe's hue (a flower a few pixels across) still
read as fringes; no single-image method separates them. On scene-linear
Rec. 2020, purple fringes measured on the sample RAFs sit at OkLCh
270..330°, blue skies at 245..265° and foliage at 110..135°, so green
fringes' range starts above 135.

## The Photonamous e2e harness shows no toasts

`openHarness` mounts the Edit view without the app's `Toasts`, so a
`showToast` message is never on the page there: assert what the refusal
did (no step, the tool ended), not its text.

## Parallel agents can share the scratchpad directory

Several agents started from one session may be given the same scratchpad
path: a log written to a fixed name there can be another agent's. Write
into a subdirectory named for the task.

## An e2e run against the dev server reloads when a source file changes

Playwright starts the Vite dev server for Photonamous, and Vite reloads the
page when a file the page imports changes on disk. Editing `src/` while a
spec runs resets the page under it (the harness's `previews` and `steps`
start again from empty), and the test fails waiting on something that
already happened. Edit tests, docs and Rust while a spec runs; leave the
app's sources alone until it ends.

## Judging a demosaic without RAW samples, and timing engine code in wasm

`engine/core/tests/bayer_demosaic.rs` makes its own ground truth: the
X-Trans samples decoded at full size, reduced 2× by area and cropped, plus
synthetic patterns, mosaicked in all four Bayer phases; it reports CPSNR,
ΔE, false colour and Lu and Tan's zipper measure. Such truth favours
colour-difference methods (the reduced Markesteijn output is smooth and
its channels correlate strongly), so keep the synthetic saturated colour
edges in the table: they are where those methods lose to bilinear (thin
lines turn into black and white beads; the cure was to interpolate green
alone where the colour difference is rougher than green, not to limit the
Laplacian term). Look at the PNGs it writes (`LOPSY_DEMOSAIC_PNG`), not
just the numbers. A stage
that reads neighbours stays band-exact only if every sum is taken in the
same order at every position (no running sums down columns) and its
`REACH` is proved by a test that moves one sample and finds how far the
change goes (`raw::demosaic::tests::reach_is_the_reach`).

To time engine code in wasm without a browser: a scratch `cdylib` crate
that depends on `lopsy-core` by path and exports plain `extern "C"`
functions, built with `cargo build --release --target
wasm32-unknown-unknown` (the target is installed), instantiated in Node
with no imports and timed with `performance.now()`. On this machine the
Bayer demosaic ran at 211 ns a pixel there and Markesteijn at 315.

## The e2e wasm build renders exactly what the release build does

`pnpm run wasm:build:e2e` (and `wasm:build:wgpu:e2e`) builds the engine
with the `e2e` cargo profile (release without LTO, 16 codegen units) and
no wasm-opt. Rust does no fast-math, and it was checked (Dec 2026, WebGL):
Lopsy's parity compositions gave the same 36 checkpoints byte for byte,
and raw-parity's 32 ARW fingerprints (exact bits of the linear render)
matched the release build's and the stored ones. On an M4 Max with
sccache warm, a rebuild after an engine edit takes 6 s instead of 20 s;
a cold build 21 s instead of 36 s. Its wasm is about a fifth larger
(7.1 MB against 5.8 MB). Don't deploy it or measure size or speed on it.

## raw-parity runs its samples side by side

`apps/photonamous/e2e/raw-parity.spec.ts` has one test per sample file.
Both configs are `fullyParallel`, so they spread over the workers: the
four ARW samples took 1.3 min with four workers, 3.7 min in one. It
needs the sample folders (LOPSY_*_SAMPLES) and skips itself without
them, as in CI, and skips a sample with no stored fingerprints.

## pnpm: what is different from npm here

- pnpm is pinned in the root `package.json` (`packageManager`, 12.23.0
  with its sha512). Node 22's corepack (0.32) cannot start pnpm 12, which
  ships a native binary: install it with `npm i -g pnpm@12.23.0` (the one
  use of npm left), or `pnpm/action-setup` in CI, which reads the field.
- pnpm 12 records itself in `pnpm-lock.yaml` (a second YAML document,
  `packageManagerDependencies`); that is not a dependency of the apps.
- Install scripts are off unless `pnpm-workspace.yaml` allows them
  (`allowBuilds`). esbuild's and @swc/core's are denied: their platform
  packages carry the binaries, and both work without the scripts.
- A workspace sees only what its own `package.json` declares. The root
  declares vite (scripts/dev.mjs) and vitest (`test:scripts`), and
  photos-core declares @playwright/test and vite for its browser tests.
  Internal packages are `workspace:*`.
- `pnpm run x -- y` hands the script the `--` as well: write
  `pnpm run test:e2e:prod blog.spec.ts`, not `-- blog.spec.ts`.

## Photonamous: a refused library command throws `WriteRefused`

The app's session is wrapped by `guardSession` (`app/guard-session.ts`):
a command refused because another tab took the library, it is read-only
or the version is from a newer pipeline shows its message once and
throws `WriteRefused`. A command that then says what it did wraps the
call in `attempt(() => …)` (or `attemptAsync` for `session.batch`) and
stops on false; anything else lets it end the handler (a window-level
listener keeps it out of error reporting). Controls that write are
disabled from `useWriteRefusal(session)`. Commands over many photos go
through `commands.ts` (`runEdit`, `runMarks`, `setAlbumItems`,
`setKeyword`), which cap, confirm and chunk them; panels call those, not
the session.

## The bridge's contract is checked: `engineAbi` and `developLayouts`

- The engine package is git-ignored, so a stale one can run under new
  TypeScript. `ENGINE_ABI` (`engine/hosts/wasm/src/lib.rs`) and its twin
  in `apps/photonamous/src/engine/engine-abi.ts` must move together; the
  page (`ensureWasm`) and both workers refuse another. Bump both when a
  float layout, code or JSON field the app sends or reads changes.
- Every float layout, limit and code Photonamous builds by hand is listed
  by `developLayouts()` (`hosts/wasm/src/api/layouts.rs`) and checked in
  `develop-layouts.test.ts`. A new positional layout goes in both.
- A Photonamous unit test can call the engine's pure exports in Node:
  `loadEngineForTests()` (`src/engine/engine-for-tests.ts`) initialises
  the WebGL package from disk. CI's unit job has the package.
  A module that imports `@lopsy/engine-web/pkg/lopsy_wasm` resolves to that
  package in Vitest too (the package's `exports`, no alias); a test whose
  cases are built at collection time calls it with a top-level
  `await loadEngineForTests()`, since `beforeAll` runs too late for them.
- Photonamous' frame geometry (perspective.ts, crop.ts `cropPixels`,
  framing-geometry.ts) calls `lopsy_core::frame_geometry` through the
  `photo…` exports: the engine's module must be loaded first. The photo
  layer itself is the engine's photo module's (`engine/src/photo`):
  `resamplePhoto`, `restorePhoto`, `turnPhotoWindow`; no hidden layer.
- `updateLayer` of a layer the engine does not hold, and a `setLayerOrder`
  that names one (or one twice), throw and change nothing. Lopsy's
  `syncLayers` sends only the layers the engine holds.
- `setRawDevelop` refuses a JSON field it does not name
  (`commands::develop::RawDevelopJson`, `deny_unknown_fields`): a field
  added to `RawDevelopSettings` must be added there too, which its test
  enforces.

## Photonamous library memory: what an open library holds, and how to measure it

`packages/photos-core/src/library/scale.bench.test.ts` (`LOPSY_BENCH=1`,
`LOPSY_BENCH_ASSETS=20000` for another size) reports the heap a session
holds per photo after a forced collection: it turns on V8's `gc` from
inside the test (`setFlagsFromString('--expose-gc')` then
`runInNewContext('gc')`), no Node flag needed, and collects again after a
turn of the event loop. Measure a layer by deserializing from a copy you
then drop (`structuredClone`), or what it keeps of its input is not
counted. Facts that keep the heap down (2.12, 8.2 → 2.6 KB a photo):
an entity keeps its creating op's fields object as it is (never mutate an
op's `fields` after `emit`); a stamp is the one string `<hlc> <opId>`,
which compares as the pair does; versions with the same few recipe leaves
share one `Recipe`, so a recipe from the view must never be changed in
place; a load shares repeated short strings and small flat objects. The
device saves the state as one IndexedDB row per entity and history
(`takeRows`), so a save costs what changed.

## A Recipe comes only from the parser; a new control is two lines

`Recipe` (photos-core `library/recipe-schema.ts`) is `RecipeFields`
branded with a private-name member, so `{ ...recipe, tone: … }` does not
compile as one: make recipes with `recipeWithChanges(recipe, { path:
value })` (or `recipeFromPaths`), and in tests with `recipeOf({ tone: {
exposure: 1 } })` from `@lopsy/photos-core/test-support/recipe`. Code
that only reads a recipe takes `RecipeFields` or a `Pick` of it. A new
control is one line in `RecipeFields` and one in `SCHEMA` (kind, range,
default; `areaToo` if a mask can have its own; `added` keeps old hashes);
paths, ranges, defaults, the parser, groups and sanitizing follow.

## Photonamous outcomes are codes; their sentences are only for reading

Import items (photos-core `ImportItem`, a union on `state` moved only by
`import/item.ts`'s reducer), export items (`ExportItem`: 'cancelled' is
its own state), library errors (`LibraryError.code`, the named classes
extend it) and the sync status (`SyncStatus.error` and `problems`) carry
`{ code, message }`. Code that decides something (counts, `file_error`
events, the header's lost-lock state) matches the code; the message is
what a person reads and may be reworded freely. A new outcome gets a new
code, never a new sentence to compare. `shownMessage` decides by class:
a TypeError and its kin, or a non-Error, shows the plain sentence.

## Photonamous keys: one registry, one dispatcher, Escape by the layer stack

- Every shortcut is an entry of `apps/photonamous/src/shortcuts/registry.ts`
  with its contexts (`grid`, `single`, `compare`, `cull`, `edit`); a view
  binds with `useShortcuts` (`shortcuts/dispatcher.ts`, the one window
  keydown handler) and the help is generated from the table. A key the
  focused photo answers itself is listed with `answeredBy`, never matched.
- Escape goes through `@lopsy/ui/a11y/layers`: one document listener gives
  it to the newest layer with `onEscape` (dialog, popover, drawer, a tool
  over the photo via `useLayer`); the view sees it only if none took it.
  An Escape typed in a text field goes to a layer only if the field is in
  its `root`. No tool should listen for Escape on the window.
- Shift is compared for letters: `{ key: 'z', mod: true }` no longer
  matches Cmd+Shift+Z. Digits and symbols ignore Shift (layouts differ).

## Shared controls live in `@lopsy/ui`: reach for them before writing one

Both apps take Button, IconButton (its `size` is its side in pixels: 24,
28 or 32), the Menu (with `placement` and checked items), the
PointCurveEditor (a `PointCurveModel` says what a curve allows),
InlineNameField, useTabs and SegmentedTabs, and usePointerDrag from
`@lopsy/ui` (`packages/ui/README.md`). Text only a screen reader reads
takes the global `className="sr-only"` from `reset.css`: no CSS Module
defines its own visually-hidden rule.

  enforces. Its `baseCurve` goes beside the JSON as floats, never in it.
- The photo's own stages (tone, look, mix, curves as points, detail, local
  contrast, Edge Fringing, finish) go whole in one `setDevelopParams`
  (`lopsy_core::develop_params`): the engine compares each stage with what
  it holds, so the app keeps no "applied" key for them. A stage only the
  working space runs is refused without it, and lives in `WorkingSpace`
  (`engine.develop`, `develop::state`).

## A pure-power curve shows half-float rounding near black

Adobe RGB (1998)'s transfer is a pure 563/256 power with no linear toe, so
light the working space's half floats leave just above 0 (about 5e-5,
within one half-float step of 1.0, 2^-11) encodes to 0.011, about three
8-bit levels, where sRGB's toe keeps it under one. A channel that is 0 in
exact arithmetic (sRGB's red is Adobe RGB's red, so its green and blue
there) lands at or below 0 on SwiftShader, which clips, and just above on
a real GPU: compare such channels in linear light
(`e2e/export-print-spaces.spec.ts`, `HALF_STEP`), not encoded.

## Photonamous' 16-bit and HDR exports are read in strips

The engine renders an export's pictures once and holds them on the GPU
(`holdExport`; a gain-map JPEG's HDR and 8-bit pictures from one render),
the page reads them about 32 MB at a time (`readHeldExport…`) and the
encode worker assembles and encodes the file (`ExportPicture`): the
page's WASM memory, which never shrinks, holds one strip, never the
picture. A tiled export reads each tile's kept part the same way.

## Photonamous: PhotoEngine is split by host interfaces

`develop-engine.ts` `PhotoEngine` holds the photo's layer, its sizes, the
recipe applied and the tile run; the rest of its work is in modules that
each take a narrow host interface of closures over the engine (`FrameHost`,
`ViewHost`, `DetailHost`, `ExportHost`, ...), built in its constructor.
The order of construction matters: a host field read at construction
(`fullLoads`, `spaces`) must be assigned first; closures read lazily. To
make a part Node-testable, give it the engine's calls as functions
(`CanvasOutput`, `FrameScheduler`'s render calls) rather than importing the
wasm glue, and keep `raw-decode.ts` out of its imports: that module does
not load in Node (`engine-files.ts` imports `?url` wasm). The map is in
`apps/photonamous/CLAUDE.md`, "The develop engine's parts".

## Workspace packages: TypeScript by name, except in a Vite config
Every workspace package exports its TypeScript source (`"./*": "./src/*.ts"`)
and the apps import it by name; pnpm links it, Vite and Vitest transform it.
A Vite config cannot: Vite's config loader bundles only relative imports
and leaves a package import to Node, which (22.16) cannot load `.ts`
(`ERR_UNKNOWN_FILE_EXTENSION`). So both vite configs import the renderer
plugin by path, `../../packages/engine-web/vite/vite-plugin-renderer`.
An `exports` pattern target gets no extension probing in TypeScript or
Vite: `@lopsy/engine-web` maps `./pkg/lopsy_wasm` to the `.js` file
explicitly, and `./pkg-wgpu/*` to `["./pkg-wgpu/*", "./pkg/*"]`, which
TypeScript follows to the WebGL build when the wgpu one is not built
(Vite takes only the first, so Photonamous' vite config aliases it).

## Lopsy text in the engine: what a font family needs, and how to measure one

- The engine draws a family only when its binary has been loaded into it
  (`loadFontBinaryToEngine` for a catalog web font, `loadLocalFontToEngine`
  for an installed one); anything else is drawn in the bundled Inter. The
  catalog's `source: 'system'` families (Arial, Courier New, JetBrains
  Mono…) are never loaded by the Text tool or when a project reopens
  (`load-document-fonts.ts`), so text in them is Inter in the engine. A
  feature that depends on a face's metrics should default to a
  `source: 'google'` family.
- To measure a face without the DOM, lay a probe out under a layer id no
  layer has (`setTextLayerContent`), read `getGlyphPositions` (`[x, y,
  advance, lineHeight, byteOffset]` per glyph, spaces included, relative
  to the anchor, which is the first line box's top-left) and drop the
  state with `removeTextLayerState`. Edit > Fill with ASCII... does this
  (`app/MenuBar/ascii-fill-actions.ts`, with `metricsFromProbe` in
  `filters/ascii-fill.ts`).
  Point text keeps leading and repeated spaces.
- Don't borrow `packages/engine-web/pkg` from another worktree to skip a
  build: nothing says which sources it was built from, so a failure on it
  cannot be told from one in the checkout. With sccache warm,
  `pnpm run wasm:build:e2e` takes under a minute.

## macOS thickens Canvas2D text: draw it on a canvas in the document

- On a Mac every browser dilates Canvas2D `fillText` (font smoothing), so
  text drawn into a detached 2D canvas comes out bolder than the engine's
  raster: Bungee Inline's inline cut nearly closes (#1560; 90 px `KUDU 1`,
  12,537 dark px as engine point text, 13,730 / 13,731 / 13,801 as path
  text in Chromium / Firefox / WebKit). Linux does not, so CI never sees it.
- What stops it in all three: a canvas attached to the document, even with
  `display: none`, with `-webkit-font-smoothing: antialiased` and
  `-moz-osx-font-smoothing: grayscale` on it (inherited from `reset.css`'s
  body rule works too). Styling a detached canvas does nothing. Path text's
  scratch canvas does this (`scratchCanvasInDocument` in
  `tools/text/render-text-on-path.ts`): 12,530 / 12,570 / 12,699 after.
- `ctx.textRendering = 'geometricPrecision'` alone fixes Chromium only;
  Firefox and WebKit accept it and ignore it. Neither changes
  `measureText` advances.
- jsdom drops vendor properties set through `style.setProperty`; set the
  `style` attribute to test them.

## `gpu::deferred` defers only the reads its start block begins
`deferred_readback_export!` wraps the export's start block in
`gpu::deferred`, which sets a flag only while that block runs. A
`Read` the block starts (`read(command(engine, ..))`) goes into a
pixel-pack buffer behind a fence. An `async fn` command wrapped with
`task(|cx| ..)` starts its reads at the task's first poll, after the
block has returned, so on WebGL they are still synchronous `readPixels`.
A deferred export must return a `Read` started in the block, as
`readLayerContentBoundsLater` does (#2045). To tell the two apart in a
browser test, hook `WebGL2RenderingContext.prototype.readPixels`: the
deferred form passes a numeric offset as its 7th argument, the
synchronous form an array (`e2e/thumbnail-bounds-deferred-2045.spec.ts`).

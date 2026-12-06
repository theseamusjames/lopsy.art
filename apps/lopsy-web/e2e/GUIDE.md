# E2E Test Writing Guide

> Paths in this guide are relative to `apps/lopsy-web/`. To run specs while
> you work, use the gate from the repository root, `pnpm run test:e2e:gate
> e2e/<file>.spec.ts` ("Running specs", at the end). `pnpm run test:e2e` is
> the full suite: the nightly's, not yours.

This guide captures hard-won knowledge about writing meaningful e2e tests for Lopsy. If you're fixing a failing test or adding a new one, read this first — most of the pitfalls below were learned the painful way.

## The golden rule

**A meaningful assertion must be able to fail when the feature breaks.**

If the test's assertion could pass against a completely stubbed or missing implementation, the test doesn't test anything. Ask yourself:

- Would this pass if the feature were deleted?
- Would this pass if the feature were silently replaced with a no-op?
- Is the assertion exercising my own helper code or real production code?

If the answer to any of these is "yes (still passes)", rewrite the test.

---

## Test with the UI

When possible, manipulate the UI directly to simulate real user interaction. Avoid calling store functions directly as much as you can. The goal is to test how a real user will experience the website — when you call functions directly, you miss bugs caused by UI interactions that real users will find.

- Interact with the UI directly with mouse clicks, mouse movement, etc.
- Use the website the way a real user would
- Don't call store actions when a UI equivalent exists
- It's ok if changes to the UI break the tests -- we'll fix the tests with updated UI manipulation.

**If a test breaks because the UI changed, that doesn't mean we should use the store instead. Just fix the UI test. It's ok if it's brittle, we'll fix it. That's the _point_ of the UI test.** 

### How to select tools

Use keyboard shortcuts for tools that have them, or click the toolbar
button via its `data-tool-id` attribute:

```ts
// Keyboard shortcut (preferred when one exists)
await page.keyboard.press('b');  // brush

// Toolbar click (works for every tool, required for tools without shortcuts)
await page.locator('[data-tool-id="gradient"]').click();
```

| Tool | Shortcut | Tool | Shortcut |
|---|---|---|---|
| Move | `v` | Fill | `g` |
| Brush | `b` | Clone Stamp | `s` |
| Pencil | `n` | Dodge/Burn | `o` |
| Eraser | `e` | Smudge | `r` |
| Spray | `j` | Eyedropper | `i` |
| Shape | `u` | Text | `t` |
| Pen Tool | `p` | Crop | `c` |
| Marquee Rect | `m` | Lasso | `l` |
| Magic Wand | `w` | | |

Gradient, Elliptical Marquee, Magnetic Lasso, and Quick Selection have
**no** keyboard shortcut (`q` toggles Quick Mask) — use `[data-tool-id="..."]` for these.

### How to perform common UI actions

**Undo / Redo:**
```ts
await page.keyboard.press('Control+z');        // undo
await page.keyboard.press('Control+Shift+z');  // redo
```

**Layer operations (layers panel buttons):**
```ts
await page.locator('[aria-label="Add Layer"]').click();
await page.locator('[aria-label="Duplicate Layer"]').click();
await page.locator('[aria-label="Delete Layer"]').click();
await page.locator('[aria-label="Add Mask"]').click();  // adds mask to active layer
```

**Select a layer:**
```ts
await page.locator(`[data-layer-id="${layerId}"]`).click();
```

**Toggle layer visibility (eye icon):**
```ts
await page.locator(`[data-layer-id="${layerId}"]`)
  .locator('button[aria-label="Hide layer"], button[aria-label="Show layer"]')
  .click();
```

### Drawing content on the canvas

Use `drawRect` / `drawEllipse` to create filled shapes via the shape
tool. These use real mouse drags on the canvas — exactly what a user
does:

```ts
await drawRect(page, 50, 50, 100, 80, { r: 255, g: 0, b: 0 });
await drawEllipse(page, 200, 150, 60, 40, { r: 0, g: 0, b: 255 });
```

To draw on a specific layer, select it first:

```ts
await setActiveLayer(page, layerId);
await drawRect(page, 0, 0, 50, 50, { r: 0, g: 255, b: 0 });
```

### Moving layers

Use `moveLayerTo` — it selects the move tool and performs a real mouse
drag:

```ts
await moveLayerTo(page, layerId, 80, 80);  // target doc position
```

### Layer effects

Use the effects panel helpers to configure effects the way a user would:

```ts
await configureEffect(page, 'Drop Shadow', {
  'Offset X': 4, 'Offset Y': 6, 'Blur': 8, 'Opacity': 50,
});
await setEffectColor(page, 'Shadow color', 0, 0, 0);
await closeEffectsPanel(page);
```

Effect names: `'Drop Shadow'`, `'Stroke'`, `'Outer Glow'`,
`'Inner Glow'`, `'Color Overlay'`.

### Filters

Use `applyFilter` to open the Filter menu, configure sliders, and
click Apply:

```ts
await applyFilter(page, 'Pixelate...', { 'Block Size': 10 });
```

### When store calls are acceptable

The bar is high — only use store calls when there is genuinely no UI
path:

- **`createDocument()`** — parameterised document creation.
- **`getEditorState()` / `getPixelAt()`** — reading state for assertions.
- **`pushHistory()`** — flushing pending GPU strokes before pixel reads.
- **Layer masks** (`addLayerMask` on a non-active layer, mask pixel
  data) — the "Add Mask" button operates on the active layer only.

Everything else has a UI path and must go through it. If you think
something doesn't, check the helpers table — there's probably a helper
you missed.

### API specs (`e2e/api/`)

The rules above are for UI specs: they drive the UI and never call the
store or the commands. Specs under `e2e/api/` test the command API
(`src/commands/`) instead, and are the only specs that may call
`window.__lopsyCommands`, always through `e2e/api/harness.ts`:

- Import `test` and `expect` from `./harness`. Each test starts on the
  editor (`/`) with the API installed and **no document**: create one with
  `doc.new` or `createDocument` from `../helpers`.
- `run(page, { op, ...params })` (or an array, for a batch) returns the
  result; a refusal rejects with an `ApiError` carrying `code` and
  `message`. `runError(page, invocation)` returns that `{ code, message }`
  and fails if the command succeeded.
- Assert on real state and real pixels read back with the dev hooks, as
  a UI spec would. Each command needs a spec that would fail if it were a
  no-op. Its refusals are unit tests beside the command; an API spec
  covers a refusal only when it needs the page (one compared with the
  UI's toast, say).
- A **comparison spec** runs one operation through the UI and through a
  command and asserts the documents are equal:
  `compareUiAndApi(page, { setup?, viaUi, viaApi })`. Each side gets a
  reloaded page and a fresh document of the same size, and the two
  `snapshot(page)`s (layers by position, pixel hashes in document space,
  selection, history labels; no ids) must match. If they don't, find what
  the UI does that the command doesn't; `ignore` is a last resort, and
  each key in it needs a comment saying why.

API specs run on the `chromium` project only. The production build is
checked by `pnpm run test:e2e:preview` (`e2e/build-preview.spec.ts`).

A spec outside `e2e/api/` may call the public `window.lopsy` when what it
tests is that API on a page (`skill-recipes.spec.ts`,
`lopsy-api-editor.spec.ts`, with `e2e/lopsy-api-helpers.ts`); everything a
person does in it still goes through the UI. Like the API specs, such a
spec tests the API in desktop Chromium only: it skips itself on the other
projects.

### Characterization specs (`e2e/surface-*.spec.ts`)

These are UI specs that pin what each menu item, key handler and
Layers-panel control does: its history label, toast, dialog, selection,
layers and pixels, and when it is disabled or ignored. Behaviour that
looks wrong is pinned as it is, with a comment saying so. They are the
reference for changes to the surfaces: a change that alters one of these
behaviours on purpose updates the spec in the same change.

- Their helpers are in `e2e/surface-helpers.ts` (menus, state snapshots,
  common setups) and `e2e/surface-helpers-keys.ts`, `-file.ts` and
  `-filters.ts`; each file's header lists what it offers. They drive the UI
  or only read state.
- A test named `D<n>: ...` pins one side of an operation that two surfaces
  do differently. The numbers are the entries of
  [`docs/ui-surface-differences.md`](../docs/ui-surface-differences.md);
  keep the two in step.
- Press shifted letters in upper case: `ControlOrMeta+Shift+Z`, not
  `ControlOrMeta+Shift+z`. Playwright delivers the lowercase letter as
  `e.key`, and a handler that matches `e.key` alone takes it for the
  unshifted shortcut (`ControlOrMeta+Shift+e` runs Merge Down).
- The system clipboard is shared by every Playwright worker. A test that
  needs it empty, or needs what it wrote to still be there at the paste,
  fails when another worker copies in between. Put known content there
  and check what the paste event carries (`pasteOverText` in
  `e2e/surface-helpers-keys.ts`), or assert only on the internal
  clipboard.

## Screenshots are the source of truth

**Always write tests by screenshot first, assertion second.** The
screenshot is the contract — it's the visual record of what the test
is actually verifying, and the thing you reconcile your assertions
against while writing and debugging.

### The screenshot-first workflow

1. **Set up the state** you want to verify. Paint, click, drag,
   configure — whatever the feature under test requires.
2. **Take a screenshot immediately**, before writing any `expect`
   calls:
   ```ts
   await page.screenshot({ path: 'e2e/screenshots/my-feature.png' });
   ```
3. **Open the screenshot and look at it.** What colours are where?
   Where are the edges? What pixel-level facts stand out? These are
   the things your assertions should check — and only these.
4. **Write assertions that describe the screenshot.** Read specific
   pixels at specific doc coordinates. Count opaque pixels in a
   region. Measure the spread of channel values at a known point.
   The assertions must match what a human can see in the image.
5. **Run the test and re-open the screenshot.** If the assertions
   pass but the screenshot no longer shows what the assertions
   describe (e.g. a regression shifted the content), the test needs
   stricter pixel probes. If the assertions fail but the screenshot
   looks correct, your assertion values or coordinates are wrong —
   not the feature.

### Screenshots are local artifacts — don't commit them

`e2e/screenshots/` is a scratch directory. Tests write into it on every
run, and those files stay out of git — never add them to a commit.

- **Regenerate instead of archiving.** If you need to know what a test
  sees, run it and look at the fresh output. A stale image checked in
  months ago is worse than no image.
- **Assertions carry the contract into review.** Since a reviewer
  can't open the image, the pixel probes have to be self-explanatory:
  name the coordinates, say what's expected to be there, and make the
  reason obvious from the test code alone.
- **Stable output is a feature, not a side effect.** Two runs of the
  same test should produce byte-for-byte identical screenshots unless
  production code changed. If your test produces non-deterministic
  screenshots, something is leaking state between runs (timer, random
  seed, uninitialised GPU texture, un-reset UI) — fix that before
  adding the test.

### What to screenshot

- **`page.screenshot(...)`** captures the whole viewport — app
  chrome, panels, toolbar, and the canvas area. Use this when the
  feature's visibility depends on UI state (a dialog is open, a tool
  is active, a slider has moved).
- **`element.screenshot(...)`** on the canvas container isolates the
  drawing surface. Use this when the feature is purely about what's
  rendered on the document and you want to minimize noise from
  surrounding UI.
- **Composited pixel dump via `__readCompositedPixels`** is a
  programmatic "screenshot" of the WebGL canvas. It's what pixel-probe
  assertions read from — it bypasses the overlay and UI chrome, so
  the coordinates match doc space directly.

Save screenshots to `e2e/screenshots/<descriptive-name>.png`. Use
kebab-case names that match the feature, not the test file, so two
tests exercising the same feature produce the same base name with a
suffix (`-before`, `-after`, `-with-selection`).

### When the screenshot disagrees with your assertion

This happens constantly. Almost every test in this suite has been
through at least one "I know what it SHOULD look like but the
screenshot shows something else" cycle. The screenshot wins:

- If the assertion says the corner is transparent and the screenshot
  shows a red pixel at that corner, the assertion is wrong (or the
  feature is broken).
- If the assertion says two shapes should differ and the screenshot
  shows them identical, either the feature doesn't do what you
  thought (e.g. polygon `sides=4` + `cornerRadius` is a no-op — that
  was found this way) or your "before" state leaked into the "after"
  capture.
- If the assertion says a pixel at doc (50, 50) is red and the
  screenshot shows the red region starting at (55, 55), your
  coordinates don't match the feature's rendering — either move the
  probe or use a wider tolerance.

**Never adjust an assertion by trial and error until it passes.** If
you don't know *why* the new value is correct from looking at the
screenshot, the test is just curve-fitting to the current output and
will pass against any future regression.

---

## Where to find things

### Exposed window globals (`src/dev-hooks.ts`)

These are only set in dev mode and only exist for testing. Always
double-check that a global exists before using it — don't assume.

| Global | Purpose |
|---|---|
| `__editorStore` | Zustand store for document, layers, history, selection |
| `__uiStore` | Zustand store for active tool, grid, guides, colors, transforms |
| `__toolSettingsStore` | Zustand store for per-tool settings (brush size, shape fill, etc.) |
| `__brushPresetStore` | Zustand store for brush presets and the brush modal |
| `__readCompositedPixels()` | Async. Triggers a fresh render and returns the full WebGL canvas as `{width, height, pixels[]}`. The buffer is bottom-up — flip y when projecting doc coords. |
| `__readLayerPixels(layerId?)` | Async. Syncs layers and returns a single layer's GPU texture as `{width, height, pixels[]}`. Returns `{width: 0, height: 0, pixels: []}` if the layer isn't tracked by the engine. |
| `__readLayerImage(layerId?)` | Async, installed by `fixtures.ts`. The same read as `{data, width, height}`, layer-local, or `undefined` when the layer has no texture. Type it with `ReadLayerImage` from `./fixtures`. |
| `__readLayerInDocument(layerId?)` | Async, installed by `fixtures.ts`. The layer in document space as a document-sized `ImageData` (transparent where it has no pixels), after pending strokes and JS pixels are pushed to the GPU. Type it with `ReadLayerInDocument`. There is no synchronous layer read: the store's `resolvePixelData`, `getOrCreateLayerPixelData` and `expandLayerForEditing` are gone. |
| `__gpuSnapshotCount()` | Number of undo snapshot textures the engine currently holds. Compare against the distinct handles in `undoStack`/`redoStack` to catch snapshot leaks (#1005). |
| `__layerBackupStats()` | The context-loss backup's counters: `{reads, committed, tooLarge, isPassPending}`. `reads` counts layer readbacks; a blur's backup runs in idle slices, so poll until `isPassPending` is false before relying on it (`webgl-context-loss-backup-1221.spec.ts`). `__setLayerBackupMaxBytes(n \| null)` lowers the backup's 512 MB cap (null restores it). |
| `__effectCacheStats()` | The live compositor's per-layer effect cache: `{entries, images, bytes, budgetBytes, hits, misses}`. `bytes` is the VRAM its cached images hold. `__readCompositedPixels` forces a recomposite but does not invalidate the cache, so a second read is served from it — compare that against an export to catch stale effects (`effect-cache-invalidation.spec.ts`). |
| `__textFrameOffsetMeasureCount()` | How many times the engine has measured an upright text layer's render offset to recover its anchor. Measurements are cached by props, so moving a text layer must not raise it (`text-move-frame-cache-1223.spec.ts`). |

`__engineState` (`{ getEngine }`) and `__wasmBridge` (the
`wasm-bridge` module) are set by `src/engine-wasm/engine-state.ts` each
time the engine starts (`__wasmBridge` a moment later, by a dynamic
import), so they are `undefined` until a document's engine is up;
`__readLayerInDocument` and `surfaceState` use them. There is no
`__wasmEngine` or `__imageAdjustmentsModule`: historical tests that read
those silently passed on `undefined`.

### Shared helpers (`e2e/helpers.ts`)

Prefer these over local copies. If you're redefining `createDocument`,
`waitForStore`, or `getEditorState` in your spec file, stop and import
them instead.

**Setup & state inspection (store calls — acceptable):**

| Helper | Notes |
|---|---|
| `waitForStore(page)` | Polls until `window.__editorStore` exists. Budget 10+ seconds on cold start. |
| `createDocument(page, w, h, transparent)` | Creates a new doc via store. No UI equivalent for parameterised creation. |
| `getEditorState(page)` | Returns `{document, undoStackLength, redoStackLength}`. Does NOT return selection. |
| `getPixelAt(page, x, y, layerId?)` | Reads a single pixel from `__readLayerPixels`. Returns `{r:0, g:0, b:0, a:0}` for out-of-bounds. |
| `paintRect` / `paintCircle` | **Deprecated.** Use `drawRect` / `drawEllipse` instead (supports alpha via `a` field, 0–1). |
| `docToScreen(page, docX, docY)` | Projects doc coords to screen coords for mouse events. |
| `getWebGLRenderer(page)` / `isSoftwareRenderer(renderer)` | The browser's unmasked WebGL2 renderer string (`null` when there is no WebGL2), and whether it names a CPU rasterizer (SwiftShader, llvmpipe). GPU benchmarks use them to skip when there is no real GPU; they work before a document exists. |

**UI interaction helpers (all drive real UI):**

| Helper | How it works |
|---|---|
| `selectTool(page, toolId)` | Keyboard shortcut if one exists, otherwise clicks `[data-tool-id]` in the toolbar. |
| `setToolOption(page, label, value)` | Types into the options bar value input. Labels: `"Size"`, `"Opacity"`, `"Hardness"`, `"Fade"`, `"Strength"`, `"Tolerance"`, `"Corner Radius"`, `"Width"`, etc. |
| `setForegroundColor(page, r, g, b)` | Types a hex value into the color panel input. |
| `drawRect(page, x, y, w, h, {r,g,b,a?})` | Draws a filled rectangle via the shape tool. Optional `a` (0–1) sets fill alpha. |
| `drawEllipse(page, cx, cy, rx, ry, {r,g,b,a?})` | Draws a filled ellipse via the shape tool. Same alpha support. |
| `moveLayerTo(page, layerId, x, y)` | Selects the layer, switches to move tool, performs a real mouse drag to the target position. |
| `setBlendMode(page, mode)` | Opens the effects panel if needed, selects from the blend mode dropdown. |
| `setLayerOpacity(page, layerId, percent)` | Clicks the opacity button on the layer row, fills the range slider (0–100). |
| `configureEffect(page, name, settings)` | Opens effects panel, enables the effect, sets slider values. |
| `setEffectColor(page, ariaLabel, r, g, b)` | Sets an effect color input (e.g., `'Shadow color'`, `'Stroke color'`, `'Glow color'`). |
| `openEffectsPanel(page)` / `closeEffectsPanel(page)` | Open/close the effects drawer. |
| `setBrushModalOption(page, label, value)` | Opens the brush presets modal if needed, sets a slider. Labels: `"Spacing"`, `"Scatter"`, `"Size"`, `"Hardness"`, `"Opacity"`. |
| `openBrushModal(page)` / `closeBrushModal(page)` | Open/close the brush presets modal. |
| `applyFilter(page, filterName, params?)` | Opens the Filter menu, clicks the filter, sets slider params, clicks Apply. |
| `setAdjustment(page, label, value)` | Switches to the correct Adjustments tab and fills the slider value input. |
| `addLayer(page)` | Clicks `[aria-label="Add Layer"]`. |
| `setActiveLayer(page, id)` | Clicks `[data-layer-id="${id}"]`. |
| `undo(page)` / `redo(page)` | Sends `Control+z` / `Control+Shift+z`. |
| `expectPointerReachable(locator)` | Asserts an element is genuinely reachable by a mouse, not just mounted. Use for flyouts/popovers/tooltips — see the pitfall below. |

### Waiting: for the condition, never a sleep

A spec waits for what it needs to be true, never for a length of time. A
sleep is too long on a quiet machine and too short on a loaded one, and
the suite pays it on every run. After an action, wait for its result:

| Helper | Waits for |
|---|---|
| `settled(page)` | The engine to have caught up: started, no GPU readback out, and a render pass since, so everything asked before the call is on the canvas. Use it between acting and looking (a screenshot, a composite read, the DOM the change re-renders). Works mid-drag. |
| `gestureSettled(page)` | After a click or drag on the canvas: the release handled, then `settled`. |
| `waitForCondition(page, what, fn, arg?)` | Any condition in the page, checked each frame; fails after 30 s naming `what`. The tool for a wait the others don't cover. |
| `waitForTextInput(page)` / `waitForTextCommitted(page)` | A text box open with its input focused, so typing lands; the box closed and drawn after a commit. |
| `pasteAndWait(page, key)` | A paste key pressed and its new layer there (paste reads the clipboard asynchronously, so `settled` alone is not enough). |

`settle(page)` with no duration, which `pressKey`, the surface specs and
the API harness call after each action, is `settled`. `waitForStore` and
`createDocument` fail after 30 s saying what they waited for.

A sleep stays only where time itself is what is tested (per-frame work
over a stretch of frames, a button held still, a held key's repeat), or
where the app gives no signal yet: the idle-time layer crop after a layer
switch or a turn, the idle queue's flush and the histogram's reads
through it, a debounced preview (the filter dialog's, the brush modal's),
and the graphics rebuild after a lost context (`loseAndRestoreGraphics`).
Say which in a comment beside it.

### Useful selectors

**Canvas:**
- Canvas container: `[data-testid="canvas-container"]`. Mouse events
  (`onMouseDown/Move/Up`) are bound here.
- Overlay canvas: `canvas` with `/overlayCanvas/.test(className)`. This
  is the 2D overlay where the grid, rulers, selection ants, and cursor
  are drawn. Its `getContext('2d').getImageData(...)` gives you the
  rendered overlay.
- Main WebGL canvas: the other `<canvas>` inside the canvas container.
  Read composited pixels via `__readCompositedPixels`, not by grabbing
  this element directly.

**Toolbox:**
- Tool button: `[data-tool-id="brush"]` — every tool in the toolbar
  has this attribute matching its `ToolId`.

**Layers panel:**
- Layer row: `[data-layer-id="${id}"]` — click to select a layer.
- Visibility toggle: within a layer row,
  `button[aria-label="Hide layer"]` or `button[aria-label="Show layer"]`.
- Add layer: `[aria-label="Add Layer"]`.
- Duplicate layer: `[aria-label="Duplicate Layer"]`.
- Delete layer: `[aria-label="Delete Layer"]`.
- Add mask: `[aria-label="Add Mask"]`.
- Delete mask: `[aria-label="Delete mask"]`.
- Layer effects: `[aria-label="Layer effects for ${name}"]`.
- Opacity: `[aria-label="${name} opacity"]` (range input).

**Other UI:**
- Grid slider: `input[type="range"][class*="gridSlider"]`. The
  `[class*="..."]` trick matches CSS-module-hashed class names.
- Filter dialog slider: scope by title, e.g.
  `page.locator('h2:has-text("Pixelate")').locator('xpath=ancestor::*[contains(@class,"modal")][1]').locator('input[type="range"]')`.
- Brush preview canvas: the unique `<canvas width=240 height=80>` in the
  brush modal. Find with `canvases.find(c => c.width === 240 && c.height === 80)`.

---

## Pitfalls that caused real test failures

### 1. Auto-crop after every `paintRect`

`updateLayerPixelData` fires `cropLayerToContent` internally, which
shifts `layer.x / layer.y` to the content bounds and shrinks the
texture. Consequences:

- After painting a square at doc `(60, 60)` on a 200×200 layer, the
  layer becomes `x=60, y=60, width=60, height=60` — not `x=0, y=0`.
- A **second** `paintRect` that tries to draw outside the new bounds is
  silently dropped (the helper reads existing data first, sees
  `width=60`, and the out-of-bounds pixels fall off).

**Fix:** if you need multiple painted regions, build the full ImageData
in one `page.evaluate` call and call `updateLayerPixelData` exactly
once. See `paintThreeBlocks` in `pixelate-filter.spec.ts` for the
canonical pattern.

### 1b. `toBeVisible()` does not mean a user can see it

Playwright's "visible" is a non-empty bounding box plus `visibility`/`display`
— it ignores clipping by an ancestor's `overflow`. Worse, every action
(`click`, `hover`) first runs `scrollIntoViewIfNeeded`, which scrolls the
clipping ancestor and *manufactures* reachability no real mouse has.

That combination shipped a broken Image > Mode submenu with 15 green tests:
the flyout rendered at `left: 100%` inside a dropdown that had
`overflow-y: auto` (which makes `overflow-x` compute to `auto` too), so it was
clipped entirely out of view — yet `waitForSelector` passed and `page.click`
scrolled it into reach.

**Fix:** for anything positioned outside its parent, call
`expectPointerReachable(locator)` *before* any action touches it. It combines
`toBeInViewport({ ratio: 1 })` (which honours ancestor clip rects and does not
scroll) with an `elementFromPoint` hit test at the element's own centre and
corners. Then drive the click with `page.mouse` rather than `locator.click()`,
so the test cannot scroll its way out of the bug.

### 2. Brush strokes live in a deferred GPU texture

After `mouse.up` on a brush stroke, the GPU stroke texture is **not**
merged into the layer texture yet — `setPendingStroke` marks it pending
so shift-click can continue. `__readLayerPixels` reads the layer
texture and sees nothing.

**Fix:** either (a) force the merge by calling `pushHistory`
(`finalizePendingStrokeGlobal` runs inside `pushHistory`), or (b) use
`__readCompositedPixels`, which runs the compositor and includes the
active stroke texture.

### 3. Selection handles intercept clicks for some tools

After a marquee, lasso or wand selection, `setTransform` draws transform
handles around the selection bounds, and `useCanvasInteraction` calls
`handleTransformDown` **before** dispatching to the tool handler. With
the Move tool or a marquee / lasso tool active, a press within 8 screen
px of a handle grabs it instead of reaching the tool. The Magic Wand and
every non-selection tool always get the click.

**Fix:** press away from the handles, or clear the transform with
`Cmd+D` (which also deselects) before the next press.

### 4. Auto-crop makes `addLayer` + move tool fragile

`addLayer` creates a new layer but does not necessarily activate it for
subsequent tool interactions in a test. After calling `addLayer`,
explicitly call `setActiveLayer` to the desired layer before pressing
`v` (move tool) and dragging. Without it, the drag may act on the
previous active layer (or a cropped one) and produce surprising
results.

### 5. Move-tool drag only works via real mouse events

Calling `moveLayer` from the helper bypasses `snapPositionToGrid`
entirely — it writes the position directly. If you're testing snap
behaviour, you MUST simulate real mouse events:

```ts
await page.mouse.move(start.x, start.y);
await page.mouse.down();
await page.mouse.move(end.x, end.y, { steps: 15 });
await page.mouse.up();
```

### 6. The overlay canvas spans the container, not the document

The overlay's bounding rect equals the canvas container — much larger
than the document at low zoom. Don't assume `overlay.width / 2` is the
document center. Compute doc-to-overlay projection explicitly from
`viewport.panX/panY/zoom` and the container rect, matching the
transform in `useCanvasRendering.ts`:

```
docCenterOnOverlayX = viewport.panX + overlay.width / 2
overlayX(docX) = (docX - doc.width/2) * zoom + viewport.panX + overlay.width/2
```

### 7. Scanning along a grid line gives you noise

Reading pixels along `y = height/2` when the grid is enabled will hit
the horizontal centre grid line for the entire row — every column
shows alpha > 0. Pick a scan row that's clearly between two grid lines
(e.g. `docY = doc.height/2 + 7`) before searching for vertical lines.

### 8. CSS Module class names are hashed

`styles.gridSlider` becomes something like `_gridSlider_abc123`. Match
with attribute-contains: `input[type="range"][class*="gridSlider"]`.
Don't hard-code the hash.

### 9. Slider values don't always match the underlying uniform

The Adjustments panel stores saturation in `-100..100` but the export
pipeline (`applyAdjustmentsToImageData`) treats it as `-1..1`, while
the GPU shader divides by 100 at upload. The result: a value of `-1`
does nothing on the live composite (shader sees `-0.01`), but `-100`
clamps channels to 0/255 in the export path.

**Fix:** know which path you're testing. For live composite use the
slider range (`-100..100`). For export, compare two exports (with and
without the adjustment) and assert they differ, rather than asserting
specific channel values.

### 10. Use Rectangle, not Polygon `sides=4`, for rectangles

Polygon always fits a *regular* polygon inside the drag box, so `sides=4`
is a `min(w, h)` square whatever the drag aspect. To draw or verify a
(rounded) rectangle, pick **Rectangle** in the Shape dropdown — it fills
the full drag box and honours Corner Radius (see
`shape-rectangle.spec.ts`).

### 11. Tool-settings store expects specific ranges

`setShapeSetting('polygonSides', …)` clamps to `[3, 64]`.
`setShapeSetting('cornerRadius', …)` clamps to `[0, 200]`. `setBrushSize`
clamps to `[1, 2000]`. Check the setter before asserting on the stored
value — the clamp may silently change what you wrote.

### 12. Fit-to-view caps zoom at 1.0

`fitToView` won't zoom in past 1:1 even if the viewport is much larger
than the document. For a 501×501 doc in a 932×628 viewport,
`viewport.zoom = 1, panX = 0, panY = 0`. The doc is centred inside the
canvas container (not the overlay).

### 13. Text layers stay as `type: 'text'` after commit — never `'raster'`

Since PR #228, committing a text layer keeps it as `type: 'text'` with
GPU pixel data rather than converting it to `type: 'raster'`. Any test
that asserts `layer.type === 'raster'` for a committed text layer is
wrong and will silently fail early, causing all the pixel-level
assertions below it to be skipped entirely.

**Always assert `layer.type === 'text'` for committed text layers.**

If an assertion like `type === 'raster'` causes the test to bail before
reaching its pixel checks, every subsequent rotation, move, or transform
operation on that layer goes completely untested — which is how a GPU
UV-mismatch bug in `composite_float` shipped undetected.

### 14. Float/transform operations need GPU pixel-count sanity checks

Operations that go through `composite_float` — move with selection,
rotate, scale, skew, perspective — lift pixels into a floating GPU
texture and re-composite them back into the layer texture. JS-store
assertions (`layer.x`, `layer.fontSize`, `transform.originalBounds`)
cannot detect corruption inside the GPU texture.

**Always read `__readLayerPixels(layerId)` before and after a float
operation and assert that the opaque pixel count is approximately
preserved:**

```ts
const before = await readLayerPixels(page, layerId);
const beforeCount = before.pixels.filter((v, i) => i % 4 === 3 && v > 10).length;

// ... perform rotation / move / scale ...

const after = await readLayerPixels(page, layerId);
const afterCount = after.pixels.filter((v, i) => i % 4 === 3 && v > 10).length;

// A 50%+ drop means pixels were lost; a 10× increase means stale
// compositor content leaked into the layer texture.
expect(afterCount).toBeGreaterThan(beforeCount * 0.5);
expect(afterCount).toBeLessThan(beforeCount * 3);
```

The tolerance is deliberately loose (0.5–3×) to survive antialiasing
differences and bounding-box expansion on rotation, but it catches the
class of bug where the entire texture fills with garbage.

### 15. A Ctrl-click is a right-click on a Mac

For a ⌘/Ctrl mouse gesture (a ruler snap, a thumbnail's alpha select, a
uniform corner scale), hold `ControlOrMeta`, never `Control`:
`click({ modifiers: ['ControlOrMeta'] })`, or
`keyboard.down('ControlOrMeta')` around the mouse calls. On macOS,
Chromium turns a Ctrl-click into a secondary click. It fires
`contextmenu` and no `click`, and the canvas context menu's overlay then
swallows the next drag. CI runs on Linux, so a spec that holds `Control`
passes there and fails on a Mac, or passes without testing anything.
`Control` is still right for keyboard shortcuts.

---

## Running on the WebGPU engine

The suite runs against either build of the engine. WebGL is the default;
`LOPSY_RENDERER=wgpu pnpm exec playwright test ...` runs the wgpu build (build it
first with `pnpm run wasm:build:wgpu`). A spec should pass on both without
knowing which it has. What differs, and what the harness already does
about it:

- **Readbacks answer later.** On WebGL a GPU read is done when the call
  returns. On wgpu it answers a frame or more later, and so does whatever
  the app does with it: the crop of a layer left behind, a thumbnail, the
  start of a Move drag. On wgpu `page.evaluate` therefore first waits for
  the engine to have nothing out, and `waitForTimeout` and
  `waitForSelector` wait for it afterwards (`installSettledWaits` in
  `parity.ts`, installed by `waitForStore`). So read state through
  `page.evaluate` after a wait, as the specs already do; prefer
  `expect(locator).toHaveText(...)` over reading the DOM straight after an
  input.
- **`__readCompositedPixels` reads the presented canvas** on both, bottom
  row first, premultiplied.
- **A spec that asserts how WebGL does something** (it counts `readPixels`,
  `texSubImage2D` or `scissor` calls on the context) calls
  `skipOnWgpu(test, why)` at the top of the file.
- **Losing the GPU**: use `loseAndRestoreGraphics(page)` from `helpers.ts`,
  which loses the WebGL context or destroys the WebGPU device, whichever
  the page has, with `allowConsoleErrors: GRAPHICS_LOSS_ERRORS`.
- **Pixels**: document and screen pixels match WebGL to within 1 per
  channel, so compare with a tolerance of at least 1.

`LOPSY_GPU=hardware` runs the chromium project on the machine's GPU instead
of SwiftShader, for specs that measure time (`brush-perf-6k`).

## Choosing what to assert

### Read pixel content, not store plumbing

Asserting that `state.someField === someValue` only verifies the JS
store round-trips. It doesn't verify the feature renders anything.

**Good:** "after pixelate, every pixel in a 10×10 block matches its
centre colour."

**Bad:** "after pixelate, the active layer still exists."

### Use doc-coordinate pixel probes at known positions

For features with known geometry — shapes, filters, fills — compute
the exact doc coordinates where specific colours should appear, and
read those pixels. A centre/edge/outside probe trio is usually enough
to catch the interesting failure modes.

### Use pixel diff between two rasters for continuous features

For features where the exact output is hard to predict (export
pipeline, brush strokes, effects), compare two snapshots (before/after
the change) and assert that they differ by a meaningful number of
pixels. This catches "feature is a silent no-op" without requiring
you to model the output.

### Read composited vs. layer, depending on what the feature affects

| Feature | Read method |
|---|---|
| Pure layer content (fill, shape, paint, filter) | `__readLayerPixels(id)` / `getPixelAt` |
| Group adjustments, effects, selection overlay, active brush stroke | `__readCompositedPixels()` |
| Grid, rulers, marching ants, guides, transform handles | Overlay 2D canvas via `getImageData` |
| Brush preview, thumbnails, filter preview | The specific `<canvas>` element in the relevant component (brush preview is 240×80) |

### Screenshots belong with the test

See "Screenshots are the source of truth" at the top of this file. In
short: save to `e2e/screenshots/<descriptive-name>.png`, leave those
files out of the commit, and write assertions specific enough that a
reviewer can follow them without seeing the image.

---

## Workflow for fixing a failing test

1. **Run the single failing test** to get the real error message, not a
   summary count: `pnpm run test:e2e:gate --last-failed` after a gate run,
   or `pnpm run test:e2e:gate e2e/<file>.spec.ts -- -g "<name>"`.
2. **Open the screenshot the run just produced** in `e2e/screenshots/`
   (or Playwright's failure screenshot in `test-results/` if the test
   died before saving one). That's the source of truth — you're
   reconciling the assertions against what's actually on screen, not
   the other way around.
3. **Read the test and ask: what is it trying to verify?** Compare
   the assertion's claim ("pixel at (50, 50) should be red") to the
   screenshot. If they don't agree, one of them is wrong.
4. **Look up the production code path** the test should be exercising.
   Find the store action or handler that does the real work
   (`src/app/store/actions/*`, `src/app/interactions/*-handlers.ts`,
   `src/tools/*/\*.ts`, `engine/**/*.rs`).
5. **Check the units**. Is the slider in `0..100` or `-1..1`? Is the
   angle in radians or degrees? Is the coordinate doc-space or
   layer-local? The test's assertion values must match the production
   code's units *and* the screenshot.
6. **Write a one-off debug test** if the failure is mysterious. Dump
   viewport state, active layer, pixel samples along a scan line,
   layer bounds — whatever you need. Always save a screenshot inside
   the debug test; it will usually reveal the problem immediately.
   Delete the debug test before committing.
7. **Re-run and re-check the screenshot.** A green test whose
   screenshot no longer matches the asserted content is worse than a
   failing test — it's a regression waiting to go unnoticed. If the
   screenshot changed unexpectedly, either your fix is wrong or a
   production regression slipped in; don't commit until you understand
   which.

---

## Running specs

While you work on a change, run the gate from the repository root. It
runs the specs you name, exactly, once: four workers, no retries, a stop
after three failures, a 90 s cap on each test (a spec's own
`test.setTimeout` wins), a cap on the run, and a watchdog that stops a run
in which nothing has finished for five minutes. It leaves out the
`@measure` and `@expensive` specs (the perf, memory and composition
specs): never add them "to be safe".

```bash
# The specs a change can affect: name them, or name none for the selector's choice
pnpm run test:e2e:gate e2e/<file>.spec.ts e2e/api/<file>.spec.ts

# Rerun only what failed in the last gate run (the gate prints this line)
pnpm run test:e2e:gate --last-failed

# One test by name; anything after -- goes to Playwright
pnpm run test:e2e:gate e2e/<file>.spec.ts -- -g "<test name>"

# Rebuild WASM when engine sources change: the e2e build, a third of the
# release build's time, the same pixels (no LTO, no wasm-opt)
pnpm run wasm:build:e2e

# Failed again after a rerun? Run it against lopsy.art, if it can run
# there (../../scripts/e2e-prod.mjs lists the specs that can): production
# is the baseline, not a rebuilt base branch
pnpm run test:e2e:prod <file>.spec.ts
```

`pnpm run test:e2e` is the full suite, every browser and every spec. A
dedicated instance runs it every night; an agent working on a change does
not. Give any command you run yourself a wall-clock cap: a quiet run is a
hung run.

The WASM build **must** be present in `packages/engine-web/pkg/` or the app
fails to initialise and every test times out in `waitForStore`. The
dev server emits a "WASM is stale" warning when the Rust sources are
newer than the compiled output — heed it.

### The dev server port is per-checkout

With no `VITE_PORT` set, `playwright.config.ts` derives the port from a
hash of the checkout path (`41000`–`41999`), so two worktrees never
land on the same one.

Playwright always starts its own dev server (`reuseExistingServer:
false`): if something already holds the port, the run fails to start
rather than test a server from another checkout, which would report
passes for code it never loaded.

Don't set `VITE_PORT` to 5173 or 5174: those are Seamus's own dev
servers (`pnpm run dev`). If you set it at all, use a port of your own
that no other worktree uses.

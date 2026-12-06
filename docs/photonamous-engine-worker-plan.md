# Photonamous: the engine off the main thread

Goal: Photonamous' rendering engine runs in a dedicated worker, behind
one interface, so that nothing the engine does can hold the page. The
app's code does not learn that a worker exists beyond awaiting what it
used to get at once, and the interface between the two threads can be
tested with no worker, no GPU and no wasm.

This is `docs/photonamous-spec.md` item E1 ("a worker-hosted or headless
engine") and its deviation "The engine runs on the main thread", for
Photonamous only. Lopsy shares the engine and its browser host and must
not change.

Status: **shelved** on 2026-11-30, the day it was written, against
`origin/main` 87f86d299. Seamus read the measurements in section 2 and
judged the plan high touch for low gain: on WebGPU the main thread is
already free while a photo is edited, and only exports hold it. What is
built instead is the small part that removes most of those stalls, the
export encoders in a CPU worker (section 15). The stages below are kept
as the record of what a worker engine would take, should the numbers
change.

| Stage | What | State |
|---|---|---|
| 1 | One interface, the engine still on the page behind it | Shelved |
| 2 | The host draws to an `OffscreenCanvas`, on both backends | Shelved |
| 3 | Export and preview engines in a worker | Shelved |
| 4 | The Edit view's engine in a worker, behind a switch | Shelved |
| 5 | One compiled module for a worker and its RAW decoders | Shelved |
| 6 | The worker by default where it is supported, and the documents | Shelved |

Paths that start with `src/` or `e2e/` are under `apps/photonamous/`.
Line numbers are `origin/main`'s at 87f86d299.

---

## 1. Summary

**The boundary.** The whole of `PhotoEngine` (the class in
`src/engine/develop-engine.ts`) moves into the worker as it is, with its
frame loop, its one-picture-at-a-time pacing, its RAW decode workers and
its exports. The page keeps a client that implements the same
`DevelopEngine` interface: getters read a mirror the worker keeps
current, setters are ordered commands, and what was a Promise stays one.
The view (zoom, pan, fit) is worked out on the page, because the wheel
and pinch handlers read it and write it in the same event; the worker is
told the view.

**One module owns it.** `src/engine/link/`: one typed protocol
(commands, replies, events), one transport interface with two
implementations (a worker, and two ends joined in one thread), a client
and a host. The in-process transport is what the unit tests run on and
what the app falls back to where a worker engine is not possible.

**Call sites that change in app code: 7, in 3 files.** Three imports
(`use-photo-engine.ts`, `export-renderer.ts`, `main.tsx`) and four
`setRecipe` calls in `export-renderer.ts` that gain an `await`.
`EditView.tsx` does not change. `develop-engine.ts` is edited in about
fifteen places, none of which moves or reformats the class's body.

**What the measurements say** (section 2). On WebGPU, the main thread is
already free while a photo is edited: a slider drag and a brush stroke at
full size have no long task at all. What holds the page is an export: a
16-bit TIFF of a 40 MP photo stops it for 2.1 to 2.2 s, an HDR PNG for
1.2 s, an HDR JPEG for half a second. On WebGL every export holds it for
1.5 to 3.5 s and opening a photo for a third to half a second. So the
plan moves the export engine first (stage 3), where the gain is measured
and the risk is small, and the Edit view's engine after it (stage 4),
where the gain on WebGPU is small and the risk is larger.

**Open decisions** are in section 13. The two that shape the work are
the order (exports first) and whether stage 1 merges before or after the
perspective and noise-reduction branches.

---

## 2. Where we start: what the main thread does today

Measured with `e2e/edit-speed.spec.ts` on this Mac's GPU (Apple, Metal;
`PHOTONAMOUS_GPU=hardware`, Chromium 145, a 2560 × 1440 window, frames
at 120 a second, a development build), with a main-thread watch added
for these runs: long tasks (`PerformanceObserver`, over 50 ms) and the
gaps between the page's animation frames. Two CC0 Fujifilm files: a
26 MP X-T4 RAF and the 40 MP `DSCF8005.RAF`; and a 40 MP JPEG made from
the second. Two runs each. The machine was busy throughout (load average
24 to 49 on 16 cores), so read these as "under load".

"Longest stall" is the longest gap between two animation frames of the
page: the time in which nothing on the page could move.

### WebGPU (the default, and what Brave runs)

| Scenario | Wall time | Long tasks | Longest stall | Frames missed |
|---|---|---|---|---|
| Open 26 MP RAF, to first picture | 0.93–0.97 s | 1 (68–72 ms) | 70–74 ms | 18–25 of ~100 |
| Open 26 MP RAF, to full size | 1.6–2.4 s | the same one | 72–262 ms | 33–78 of 176–257 |
| Open 40 MP RAF, to first picture | 0.93–0.97 s | 1 (67–76 ms) | 31–78 ms | 11–22 of ~100 |
| Open 40 MP RAF, to full size | 2.2–2.5 s | the same one | 47–78 ms | 40–60 of 232–264 |
| Open 40 MP JPEG, to full size | 0.86–0.96 s | 1–2 (54–71 ms) | 52–69 ms | 15–33 of ~90 |
| Slider drag, full size, 40 MP, heavy recipe | 2.9 s | 0 | presented gap 8.3 ms median, 16.7 ms 90th | 9–13 pictures a second |
| Slider drag, full size, 26 MP | 2.9 s | 0 | 8.3 ms median, 16.7–25 ms 90th | 15–27 pictures a second |
| Brush stroke, full size, 40 MP (brush of 100 strokes) | 2.9 s | 0 | 19–22 ms | 11 pictures a second |
| Export 40 MP JPEG, first after start | 2.4 s | 1 (205 ms) | 206 ms | |
| Export 40 MP JPEG, again | 0.4 s | 0 | 53 ms | |
| Export 40 MP TIFF, 16-bit | 2.4 s | 1 (2.1–2.2 s) | **2.1–2.2 s** | |
| Export 40 MP HDR JPEG | 1.4 s | none reported | **0.54 s** | |
| Export 40 MP HDR PNG | 1.5–1.6 s | 1 (66–87 ms) | **1.2 s** | |
| Export 26 MP TIFF, 16-bit | 1.6–1.8 s | 1 (1.5–1.7 s) | 1.5–1.7 s | |
| Export 26 MP HDR JPEG / HDR PNG | 1.0–1.4 s | none / 1 (61–77 ms) | 0.38–0.71 s / 0.86–1.15 s | |

### WebGL (the fallback; Safari before 26 and Firefox on most machines)

| Scenario | Wall time | Long tasks | Longest stall |
|---|---|---|---|
| Open 26 MP RAF, to full size | 1.9–2.7 s | 2–3, 300–550 ms in all (longest 225–275 ms) | 226–281 ms |
| Open 40 MP RAF, to full size | 2.6–2.8 s | 3, 360–375 ms in all (longest 227–247 ms) | 233–254 ms |
| Open 40 MP JPEG, to full size | 1.1 s | 2–3, 295–398 ms in all | 227–282 ms |
| Slider drag, full size, 40 MP | 2.9 s | 0 | presented gap 8.3 ms median, 16.7 ms 90th; 8–13 pictures a second |
| Brush stroke, full size, 40 MP | 2.9 s | 0 | 18–22 ms |
| Export 40 MP JPEG | 3.1–5.3 s | longest 2.1–2.8 s | 2.1–2.8 s |
| Export 40 MP TIFF, 16-bit | 2.6–2.7 s | longest 2.6–2.7 s | 2.6–2.7 s |
| Export 40 MP HDR JPEG | 4.5–4.6 s | longest 3.4–3.5 s | 3.4–3.5 s |
| Export 40 MP HDR PNG | 1.6–1.7 s | longest 1.5 s | 1.5 s |
| Export 26 MP JPEG / TIFF / HDR JPEG / HDR PNG | 0.25–1.5 / 1.8–1.9 / 1.2–1.5 / 1.1–1.3 s | 0.07–0.23 / 1.8–1.9 / 1.0–1.25 / 1.0–1.2 s | the same |

### Where the time goes (one profiled run of each, 40 MP)

- **Opening, WebGPU.** Of 3.0 s, the main thread is idle for 2.2 s. The
  rest is in slices under 50 ms: one engine function 0.20 s (not
  symbolised; it runs once per uploaded band), copying bands into wasm
  memory 36 ms, `writeTexture` 13 ms, and React's development runtime
  0.22 s, which a production build does not have. The one long task
  comes with the engine's start.
- **Opening, WebGL.** `texSubImage2D` 0.33 s, and 0.27 s waiting for
  shaders to compile (`getShaderParameter`, `getProgramParameter`).
- **TIFF, WebGPU.** 2.3 s inside wasm in one task: the encoder.
- **HDR files, WebGPU.** 0.9 s (JPEG) and 1.3 s (PNG) inside wasm, and
  `convertToBlob` 0.14 s.
- **Exports, WebGL.** `readPixels` 0.4 to 1.4 s, which blocks until the
  GPU is done, and 1 to 2.5 s inside wasm.

### What this means

1. **Editing on WebGPU has nothing to gain on the main thread.** A drag
   and a brush stroke block nothing today, which is what #1860 found for
   the drag (`docs/photonamous-setup.md`, "A drag at full size"). A
   worker cannot make the GPU faster, so pictures a second will not
   rise. The job there is to not make it worse.
2. **Exports are where the page stops**, on both renderers, once per
   file. A batch of fifty is fifty stalls. This is the measured gain.
3. **Opening a photo** costs the page 70 ms once on WebGPU and a quarter
   of its frames for a second or two; on WebGL a third to half a second.
   A real gain on WebGL, a small one on WebGPU.
4. **Long tasks under-report.** The HDR exports on WebGPU stall the page
   for 0.5 to 1.2 s while the Long Tasks API reports little or nothing.
   The profile shows the time is main-thread wasm. Probably the work
   resumes inside animation-frame callbacks, which that API does not
   count (not confirmed). The frame gap is the number to trust, and
   stage 3 adds `long-animation-frame` entries to the spec.

Not measured: a batch export, a tiled export, the detail view of a photo
larger than the GPU, the previews and histogram that follow each edit,
the first use of each develop shader on WebGL (they compile lazily and
synchronously), a 16-bit PNG and the baked RAW decode. Each is
synchronous work on the main thread today.

Raw series, the spec patch and the browser probe are in the sessions'
shared notes folder (`engine-worker-*`), outside the repository.

---

## 3. Inventory

**Entries into the engine.** Seven files import the engine package
(`@lopsy/engine-web/pkg/…`): `develop-engine.ts`, `wasm.ts`,
`export-photo.ts`, `engine-files.ts`, `raw/raw-decode.ts`,
`raw/raw-worker.ts` and `app/export-capabilities.ts`. Three more import
Lopsy's helpers beside it (`renderer-choice.ts`, `engine-status.ts`,
`texture-limit.ts`). About 130 wasm exports are in use;
`develop-engine.ts` alone has 221 call sites of 117 names.

| Family | Returns a value at once | How often | Large data |
|---|---|---|---|
| Lifecycle: `createEngine`, `rendererName`, `engineId`, `maxTextureSize`, `setDevelopWorkingSpace`, `free` | yes (4) | per engine | the canvas |
| Document and layers: `setDocumentSize`, `addLayer`, `updateLayer`, `flipLayer`, `getLayerEngineBounds`, `getCompositeSize` … | yes (the two reads, 5 sites) | per recipe change | none |
| Layer resample (Straighten, lens): `beginLayerTransform`, `compositeLayerTransform…`, `lensSourceWindow`, `lensWindowBound` | yes | once a picture | none |
| Uploads: `uploadLayerPixelsF32Rect`, `…F32Window`, `…CompressedU16`, `…FromCanvas`, `decodeAndUploadImage`, `decodeAndUploadRawBaked` | yes (sizes, metadata) | per band, per file | `Float32Array` bands, file bytes, a canvas element |
| Recipe setters: `setRawDevelop`, `setDevelopTone/Look/Curves`, `setImage…` (about 40), the areas' setters | no | per pointer move in a drag or a stroke | 4096-entry curve tables, stroke arrays |
| Screen: `setViewport`, `setScreenOutput`, `screenIsHdr`, `setDevelopHdr`, `holdScreen`, `setScreenRegion`, `developApron` … | yes (`developApron`, 5 sites; `screenIsHdr`) | per pan or zoom event | none |
| Rendering: `render`, `renderPicture`, `showPicture` | yes (bool) | per animation frame | none |
| Readbacks (already Promises, ordered in `wasm.ts`): `sampleColor`, the histograms, `sampleNeutralWhiteBalance`, `sampleMaskReference`, `readSceneStatistics`, `readHeldExportU16`, `readHeldExportF32`, `readHeldExportU8` (an export's held pictures, a strip or tile part at a time; review 6.9) | later | `sampleColor` per pointer move; the rest per settle or per export | parts of pictures as `Uint16Array`, `Float32Array` and `Uint8Array` |
| Export: `holdExport` (one render of the export's pictures, held on the GPU), `assembleGainMapJpeg`, `buildIccProfile`, `setExportFrame/Sharpen/Watermark`; the encoders (`ExportPicture`) run in the encode worker | yes: long synchronous calls | per export | files, the watermark's canvas |
| RAW: `rawPlan…Bands`, `rawWhiteBalance`, `rawTemperatureForKelvin`; in the decode workers `rawPrepare`, `rawRender…Band` | yes | per file, per band | the plane and bands, transferred |

`PhotoEngine` uses the result of a synchronous wasm call at once in 33
places. Fifteen of them read engine state in the middle of an algorithm
(`getLayerEngineBounds` inside the Straighten and lens resamples,
`developApron` on every view change while the detail shows, `renderPicture`
and `showPicture` in the frame loop).

**Page-only things on the engine's path** (what cannot run in a worker as
written):

| Where | What |
|---|---|
| `develop-engine.ts:769-784` `decodeToCanvas`; `:3352-3375` the image tile source | `document.createElement('canvas')` for the browser's decode |
| `develop-engine.ts:1247-1253, 2724-2750` | `ResizeObserver`, `getBoundingClientRect`, `window.devicePixelRatio` |
| `develop-engine.ts:1220, 3975` | the `lopsy-gpu-lost` event on `window` |
| `develop-engine.ts:1222-1246, 3236-3240, 3460`; `wasm.ts:120-127` | the development handles on `window` |
| `engine-status.ts`, `@lopsy/engine-web/display` | `matchMedia` for Display P3 and HDR |
| `watermark-canvas.ts:78-81` | `document.fonts.load`, `document.createElement('canvas')` |
| `export-photo.ts:51-62` | an `HTMLCanvasElement` handed to `setExportWatermark` |
| `develop-override.ts`, `renderer-choice.ts` | `location.search` (a worker's is its own script's), `sessionStorage` |
| `use-photo-engine.ts:113-116` | `webglcontextrestored` on the page's canvas element |

Everything else on the path already works in a worker:
`OffscreenCanvas`, `convertToBlob`, `createImageBitmap`, 2D text,
`requestAnimationFrame`, `fetch`, nested `Worker`s (section 6).

---

## 4. Where the boundary goes

**(a) `PhotoEngine` whole in the worker, a client with the same surface
on the page.** The 33 synchronous reads stay synchronous, and the class's
own invariants (`withHeldDocument`, `catchUpLayer`, the upgrade slot, one
picture at a time) are untouched. The cost is about eighteen getters to
mirror.

**(b) A thin proxy over the wasm exports, `PhotoEngine` on the page.**
Rejected. The fifteen state reads would each become an `await`, which
turns `setView`, `applyAngle`, `layout` and `applyRecipe` asynchronous
and reaches every caller. One `setRecipe` fans out to dozens of setters
per pointer move, each a message. And the frame loop would pace the GPU
from the wrong side of the boundary.

**(c) Chosen: (a), with the view on the page.** The Edit view reads the
view and writes it in the same event (`EditView.tsx:611`,
`engine.setZoom(engine.getView().zoom * …)`; also 949 and 968). With a
mirror alone, two wheel events between replies would both start from the
same stale zoom and one would be lost. The view maths are already pure
functions in `src/engine/viewport.ts` (`clampZoom`, `fitView`,
`zoomAround`, `panBy`), and need only the canvas's CSS size, which the
page measures anyway, and the image's size, which is mirrored. So the
client works the view out, calls the listeners at once, and sends the
result; the worker applies it with `PhotoEngine`'s existing `setView`.
This is also Seamus's rule in small: the handles and the readout follow
the pointer at once, the picture follows.

### The module: `src/engine/link/`

```ts
// protocol.ts (a sketch; the names may change, the shape should not)
export type ClientMessage =
  | { t: 'create'; seq: Seq; engine: EngineRef; canvas: OffscreenCanvas | null; options: DevelopEngineOptions; size: CanvasSize }
  | { t: 'set'; seq: Seq; engine: EngineRef; call: SetCall }            // setRecipe, setCropEditing, applyView, resize, …
  | { t: 'call'; seq: Seq; engine: EngineRef; op: OpId; m: CallName; args: … } // load, exportImage, readHistogram, sampleAt, …
  | { t: 'abort'; seq: Seq; op: OpId }
  | { t: 'status'; seq: Seq; display: DisplayInfo; isHdrView: boolean }
  | { t: 'dispose'; seq: Seq; engine: EngineRef };

export type HostMessage =
  | { t: 'ok'; op: OpId; m: CallName; value: … } | { t: 'err'; op: OpId; error: WireError }
  | { t: 'started'; engine: EngineRef; facts: EngineFacts }              // renderer, texture limit: constant for its life
  | { t: 'state'; engine: EngineRef; ack: Seq; state: Partial<EngineState> } // what the getters read, as of `ack`
  | { t: 'progress' | 'reduced' | 'note'; op: OpId; … }                  // load's and export's callbacks
  | { t: 'lost' | 'restored'; engine: EngineRef };

// transport.ts
export interface Transport<Out, In> {
  post(message: Out, transfer?: readonly Transferable[]): void;
  onMessage(listener: (message: In) => void): () => void;
  close(): void;
}
export function inProcessPair<A, B>(options?: { clone?: boolean; deliver?: 'microtask' | 'sync' | Scheduler }): [Transport<A, B>, Transport<B, A>];
export function workerTransport<A, B>(worker: Worker): Transport<A, B>;
```

- **The host** (`host.ts`) owns the `PhotoEngine`s. It applies messages
  in the order they arrive, calls setters at once, starts a call and
  answers when it settles, and after each message (and each view
  notification from the engine) sends the fields of `EngineState` that
  changed, with `ack`, the last command it applied. It never reads the
  recipe.
- **The client** (`client.ts`) implements `DevelopEngine`.
  - Getters read the facts or the mirror.
  - `setRecipe` coalesces: while one is out and not acknowledged, a newer
    one replaces the one waiting, so the latest edit wins as it does in
    `invalidate` today. Any other command sends a waiting recipe first,
    so order holds across commands. It returns a Promise that resolves
    when a state acknowledging it (or a later recipe) arrives.
  - `AbortSignal`s become `abort` messages; `onProgress`, `onReduced` and
    `onNote` are kept by operation and called from events, which arrive
    before the reply as they do today.
  - A view from the worker (a refit after a load or a crop) is adopted
    only when it acknowledges the client's last view; until then the
    local one wins.
  - `isScreenCurrent` (and perspective's `isLayerCurrent`) are false
    while any command is unacknowledged, so a test can never pass early
    on a stale "current".
  - A lost device: `isLost()` turns true, the listeners run once, and
    every call outstanding rejects.
- **What crosses, and how.** Recipes and options by structured clone (a
  recipe holding 300 brush strokes of 20 points clones in 0.3 ms in
  Node). `Blob`s by reference: the source of `load` and an export's
  result are handles, not bytes. Transferred, not copied: the screen's
  `OffscreenCanvas` once, and the histograms' buffers. No decoded picture
  crosses at all.
- **Completeness.** `treatment.ts` holds one entry per `DevelopEngine`
  method (`'fact' | 'mirror' | 'command' | 'request' | 'view' | 'event'`)
  with `satisfies Record<keyof DevelopEngine, …>`: a method added to the
  interface by another branch fails `tsc` until it is classified.

### Every `DevelopEngine` method

| Treatment | Methods | Call sites outside the engine |
|---|---|---|
| Fact (constant for the engine's life) | `hdrWhiteBin`, `canExportHdr`, `largestDrawnSide`, `rendererName` | 7 |
| Mirrored | `photoInfo`, `workingScale`, `isFullResolution`, `fullSizeNote`, `isLoadingFullResolution`, `isLoadingDetail`, `imageSize`, `fullImageSize`, `ownFramedSize`, `fullResolutionSize`, `areaFrame`, `tiledExportSize` | 26 |
| On the page (the view) | `getView`, `onViewChange`, `fit`, `setZoom`, `panBy`, `setFitInsets` | 18 |
| Command | `setRecipe`, `setCropEditing`, `prepareCrop`, `setInteractive`, `setAreaOverlay`, `setViewGesture`, `setClippingWarning`, `setGrainSeed`, `setDetailMaskView`, `openFullResolution`, `cancelFullResolution`, `dispose` | 26 |
| Request (already a Promise) | `load`, `ensureFullResolution`, `readHistogram`, `readHdrHistogram`, `sampleAt`, `sampleWhiteBalance`, `sampleMaskReference`, `autoTone`, `renderPreview(s)`, `exportImage` | 20 |
| Event | `isLost`, `onLost` | 2 |

**Reading a getter right after a setter.** A view getter after `setZoom`,
`panBy` or `fit`: the new value at once, as today. A size after
`setRecipe`: the old value until the state that acknowledges it arrives.
The Edit view already lives with that, because a Straighten or lens
resample waits for the next picture and the sizes with it
(`isLayerBehind`), and it hears of new sizes as a view change. The export
renderer is the one caller that reads a size in the next statement
(`export-renderer.ts:263-264, 316-319, 383-387, 442`): its four
`setRecipe` calls gain an `await`. Those are the only call sites whose
behaviour changes.

### What `develop-engine.ts` becomes

It stays the engine's core and is not split now: the perspective branch
has 25 hunks in it and noise reduction 6. The edits, by stage:

- Stage 1: `createDevelopEngine` moves to a new `src/engine/engine.ts`
  (which the page imports, so the page need not load the glue in worker
  mode) and the old function becomes the host's `startPhotoEngine`. The
  `ResizeObserver` and `measure` move to the client; `applySize` becomes
  a public `resize(size)` and `setView` a public `applyView(view)`.
- Stage 2: canvas types widen to `HTMLCanvasElement | OffscreenCanvas`;
  the two `document.createElement('canvas')` decodes use `OffscreenCanvas`.
- Stages 3 and 4: `window` becomes `globalThis` for the lost-device event
  and the development records.

A split of the file is its own refactor, after this stack and the three
feature branches.

---

## 5. The canvas

### What the browser host must change (all additive)

1. **A context from an `OffscreenCanvas`.** `GpuContext::new` takes a
   canvas enum (`Element | Offscreen`) on both backends.
   WebGL: `OffscreenCanvas::get_context("webgl2")`
   (`engine/src/gpu/webgl/context.rs:21`). wgpu:
   `SurfaceTarget::OffscreenCanvas` (`engine/src/gpu/wgpu/context.rs:147-160,
   380-385, 434`); the variant is in the pinned wgpu 30.0.1
   (`src/api/surface.rs:340`), and its WebGPU backend finds
   `navigator.gpu` in a worker (`src/backend/webgpu.rs:1252`). The
   `web-sys` features gain `OffscreenCanvas`.
2. **`screen_size` on WebGL** casts the canvas to `HtmlCanvasElement` and
   fails otherwise (`engine/src/gpu/webgl/pass.rs:214-219`): it reads
   either kind.
3. **External images.** `ExternalImage` (an `HtmlCanvasElement` on both
   backends) becomes an enum; the upload gains the `OffscreenCanvas` form
   (`ExternalImageSource::OffscreenCanvas` exists in wgpu 30.0.1). New
   exports `uploadLayerPixelsFromOffscreenCanvas` and
   `setExportWatermarkOffscreen` beside the existing two.
4. **`createEngineOffscreen(canvas)`** beside `createEngine`
   (`engine/hosts/wasm/src/lib.rs:77-93`).
5. **`announce_gpu_lost`** returns early with no `window`
   (`lib.rs:59-71`), so a worker would never hear of a lost wgpu device.
   It dispatches on the global scope instead, which on a page is `window`.

Nothing else: WebGL's deferred reads already fall back to a timer with no
window (`engine/src/gpu/webgl/read.rs:56-68`).

### On the page

- **Transfer.** `canvas.transferControlToOffscreen()` happens in the
  client, before anything asks the element for a context. It cannot be
  undone: a transferred element never gives the page a context again, and
  a worker that ends takes the canvas with it. So the placement (worker
  or page) is decided before the transfer, once per page load, and a
  restarted engine gets a new element, which `use-photo-engine.ts`
  already does for `RendererChangedError`.
- **Size.** The page's `ResizeObserver` measures and sends `resize`; the
  worker sets the canvas's width and height. For one frame the old
  picture may show stretched to the new box.
- **The display.** A worker has no `matchMedia`, `devicePixelRatio` or
  `ResizeObserver` (probed in four browsers). The page sends the display's
  state (Display P3, HDR, the HDR switch) and the ratio.
- **A lost device.** `webglcontextlost` fires on the `OffscreenCanvas` in
  the worker (probed in four browsers), where `PhotoEngine` already
  listens on its canvas. The client turns the worker's `restored` into
  `webglcontextrestored` on the page's element, so `use-photo-engine.ts`
  is unchanged.
- **WebGPU could not start.** The worker falls back to WebGL and says so;
  the client records it for the tab as today and throws
  `RendererChangedError`, and the Edit view starts again on a new canvas.

### Browsers

Probed today with a throwaway page and worker (a transferred canvas drawn
with WebGPU and with WebGL2, an HDR configuration, encoding, 2D text,
animation frames, a lost context) in headless Chromium 145, Brave 158,
and Playwright's Firefox 146 and WebKit 26.0; the rest is from MDN's
compatibility data. "Probed" under Safari means Playwright's WebKit, not
Safari itself.

| | Chrome, Brave | Safari | Firefox |
|---|---|---|---|
| `transferControlToOffscreen` | 69 | 16.4 | 105 |
| WebGL2 on an `OffscreenCanvas` in a worker, float targets | 69; probed | 17; probed in Playwright's WebKit | 105; probed |
| WebGPU in a worker on a transferred canvas | 113; probed, it presents | 26 (not probed: Playwright's WebKit has no WebGPU) | 141 on Windows, 145 on Apple silicon (Playwright's is blocklisted) |
| An HDR canvas (`rgba16float`, extended tone mapping) in a worker | configures, probed; not seen on an HDR display | no | no |
| `convertToBlob` JPEG and PNG in a worker | probed | probed | probed |
| `convertToBlob` WebP | probed | no (a PNG comes back, as on the page; `webp-support.ts` already handles it) | probed |
| 2D text, `self.fonts`, `FontFace` in a worker | probed | probed; weight not honoured before 18.4 | probed |
| `requestAnimationFrame` in a worker | probed | probed | probed |
| A worker made by a worker | probed | probed (15.5) | probed |
| `drawingBufferColorSpace` set to Display P3 in a worker | probed | probed | probed |
| A message there and back, idle | under 0.1 ms median, 0.2 ms at most | 1 ms median | under 1 ms |

**Brave.** WebGPU in a worker works as in Chromium. Under default Shields
Brave changes the low bit of some values read back from a canvas, on the
page and in a worker alike (the probe saw 255, 1, 1 for a pure red).
That is today's behaviour for 8-bit exports made through a canvas; a
worker does not add to it. Whether the bytes `convertToBlob` writes
differ between page and worker is not verified; stage 3 compares a JPEG
with the engine's own 16-bit PNG in both.

**Where a worker engine is not possible**, the in-process transport runs
the engine on the page, exactly as stage 1 does. `engine-placement.ts`
decides once per page load, before any canvas is transferred:
`?engine=page|worker`, then the build's default (`PHOTONAMOUS_ENGINE`, as
`PHOTONAMOUS_RENDERER` is), then a note in `sessionStorage` that the
worker failed in this tab, then the browser. The worker reports what it
found when it starts (animation frames, a context of the chosen kind on
an `OffscreenCanvas`); a start that fails or times out falls back to the
page for the rest of the load.

---

## 6. RAW decode workers

Today `decodeRawInWorkers` (`raw/raw-decode.ts:240-298`) runs on the
page. The first worker prepares the frame and transfers the whole plane
back (160 MB for a 40 MP mosaic, `raw/raw-worker.ts:70-76`); the page
cuts each band out of it with `plane.slice`, a copy on the main thread
(`raw-decode.ts:164, 195, 360`), transfers it to a worker, and uploads
each rendered band itself (`develop-engine.ts:1547-1550`).

`PhotoEngine.decodeRaw` is what calls it. So when an engine runs in a
worker, the decode runs there too and its workers become that worker's
own: the plane, the slices and the uploads leave the main thread with no
change to `raw-decode.ts`, which uses only `Worker`, `fetch`,
`WebAssembly.compileStreaming` and `navigator.hardwareConcurrency`. No
port between workers is needed, and no separate stage.

- A worker can make workers in all four browsers probed. Vite building a
  module worker inside a module worker (`worker.format` is already `'es'`,
  `vite.config.ts:52-55`) is not verified; the built site's tests
  (`npm run test:e2e:site`) settle it in stage 3.
- Stage 5 lets the engine worker compile the module once and hand it to
  its decoders, as the page does today (`raw-decode.ts:72-98`), and adds
  the fallback for a browser that cannot nest workers: the page makes the
  decoders and hands the engine worker one end of a `MessageChannel` to
  each, so bands still go straight to the engine.

**`docs/pixel-data-debt.md`.** Its list and its check
(`apps/lopsy-web/scripts/check-pixel-debt.mjs`) cover Lopsy's sources
only; Photonamous' rule is a sentence in its `CLAUDE.md`. Nothing in the
list changes. What changes in fact: decoded pixels stop passing through
the main thread, and the protocol carries none. The plane is still cut in
TypeScript, in the engine worker; letting the preparing worker keep the
plane and cut bands itself is a later step outside this plan.

---

## 7. Exports, tiles and batch export

`src/engine/export-renderer.ts` is a scheduler over a `DevelopEngine` with
an idle timer; it stays on the page and only its four `await`s change.
Everything under `exportImage` moves with `PhotoEngine`: the `encode…`
methods, tiles (`encodeTiled`, `tileCanvas`, `fillTileLayer`),
`drawAtSizes`, the gain map's JPEG, `tagColor` and the EXIF insert on
whole files, and the wasm encoders that section 2 found holding the page.
`convertToBlob` and `createImageBitmap` work in a worker everywhere.

**The watermark.** `drawWatermarkWith` already takes its font loader and
its canvas as arguments (`watermark-canvas.ts:34-39, 88-120`). In a
worker the loader is `self.fonts` with Inter's two self-hosted files
registered as `FontFace`s, and the canvas an `OffscreenCanvas` handed to
`setExportWatermarkOffscreen`. Monospace stays the device's own face.
Glyph positions may differ by a fraction from the page's (not verified);
the canvas's mark and the engine's come from the same worker, so the
specs compare like with like.

**A worker of its own.** The export renderer's engines (`tiledExports`,
never shown) run in a second worker, not the Edit view's. A long export
on the screen's worker would stop the Edit view's picture for its length;
the controls would keep moving but nothing would follow. A second worker
costs a second wasm heap while it lives, and gives it back: wasm memory
never shrinks, so today an export's heap stays with the page for good,
and with a worker it ends when the renderer's idle timer (20 s) disposes
the engine. Cancel can then end the worker outright, where today a
non-tiled export ignores its signal.

The screen engine's own exports (Edit in Lopsy, the split view's before,
the previews after an edit) stay with the screen engine wherever it is.

---

## 8. Pointer-driven work

| Interaction | Today | With the engine in a worker |
|---|---|---|
| Slider drag | `setRecipe` per input event; the costly passes held off (`setInteractive`) | one coalesced `setRecipe` out at a time; the page clones the recipe per send |
| Brush stroke | strokes travel in the recipe; the masks' keys are built on the page per move | the keys and the mask upload move to the worker; the page pays the clone (0.3 ms at 300 strokes) |
| Crop | `setCropEditing`, `prepareCrop` per move; the crop drawn in the DOM | commands; mirrored sizes |
| Straighten and its grid | the angle per move; the resample waits for the next picture | unchanged, in the worker |
| White-balance and range pickers | one request per click, already a Promise | a request |
| Pixel readout | `sampleAt` per pointer move, already a Promise | a request; one round trip more |
| The detail of a photo larger than the GPU | `setView` → `followDetail` → `developApron` | in the worker, unchanged |
| Pan and zoom | `setZoom` / `panBy` and `getView` per event | worked out on the page, then sent; the worker draws |

- **The hop.** A message there and back to an idle worker is under
  0.1 ms in Chromium and Brave. It grows when the worker is in a long
  synchronous call (a band upload, a WebGL readback), which is when the
  picture is late anyway.
- **The frame loop** lives in the worker, on its own animation frames.
  `invalidate`, `drawFrame` and `gpu-work.ts` are unchanged: the device
  queue and the fence they read belong to the canvas the worker owns.
- **Overlays against the picture.** The crop box, the masks' handles and
  the grid follow the page's view at once; the canvas follows on the
  worker's next frame. Expect up to a frame of difference during a pan or
  zoom, where today both land together. Stage 4 measures it from a trace;
  if it shows, the client can hold its listeners by one frame.
- **Not known:** whether frames a worker commits to an `OffscreenCanvas`
  free the page's own frames from the canvas's swap wait that #1860
  worked around. It might let the slow-picture path go; it is kept until
  measured.

---

## 9. State the page reads synchronously today

| State | Under the design |
|---|---|
| `isPending`, `isSlow` (`gpu-work.ts`) | private to `PhotoEngine`; go with it |
| `isScreenCurrent` | mirrored, and false while a command is unacknowledged |
| Render counts (`window.__lopsyRenderCounts`) | the worker's object is the truth; development builds mirror it on the page, with a baseline so a spec's reset still works |
| `engine-status.ts` (the status bar) | the page owns it. The worker has a replica fed with the page's display and HDR switch, so `PhotoEngine` reads it unchanged, and sends back what only it learns (the canvas is HDR, the GPU is 8-bit) |
| `texture-limit.ts` | the page's, fed from the engine's facts when it starts |
| `renderer-choice.ts` | the page chooses as today, from the URL and `sessionStorage`, without loading wasm; the worker is told the choice |
| `develop-override.ts` | the worker is given the page's query string before the engine is imported |
| `webp-support.ts`, `app/export-capabilities.ts` | stay on the page |
| `window.__photonamousEngine`, `__photonamousScreenEngine`, `__photonamousDetail`, `__photonamousTiles`, `__photonamousParkedReads` | installed on the page by a development-only mirror (`link/dev-mirror.ts`): values come with the state events; `holdPictures`, `loseDevice` and `setView` return Promises, which `page.evaluate` awaits |

**The e2e specs.** With the mirror, the specs that use these handles
(13 for the screen engine's, 19 that hold the working image) do not
change. Four do: `display-p3.spec.ts` and `hdr-display.spec.ts` ask the
Edit view's canvas element for its context, which throws once it is
transferred, and read a development member instead; `edit-speed.spec.ts`
and `edit-lens-cost.spec.ts` time renders by patching GPU prototypes on the
page, and read a development-only probe in the worker's host instead.
One spec is new (`engine-worker.spec.ts`: placement, a start that fails
and falls back, a lost device in a worker).

---

## 10. Lopsy, and cross-origin isolation

**Lopsy.** Every host change in section 5 is an addition or widens a
type:

| Shared piece | Change | Why Lopsy is as it was |
|---|---|---|
| `createEngine` | none; `createEngineOffscreen` beside it | Lopsy calls `createEngine(canvas)` |
| `GpuContext::new` | takes the canvas enum | `createEngine` wraps the element; `headless()` (the CLI host) is untouched |
| The canvas uploads | new exports beside the old | the old signatures stay |
| `announce_gpu_lost` | dispatches on the global scope | on a page that is `window`, where Lopsy listens |
| `vite-plugin-renderer.ts`, `readback-order.ts`, `display.ts`, `screen-output.ts`, Lopsy's `renderer-choice.ts` | none | Photonamous adds a plugin instance to its own `worker.plugins` |

What would show a regression: `npm run wasm:test` and `wasm:test:wgpu`,
Lopsy's Vitest, `npm run lint` (the GL-debt check: new GL calls stay in
`engine/src/gpu/webgl/`), and Lopsy's e2e on both renderers for the
canvas, loss and export paths (`hdr-canvas`, `renderer-choice`, the three
`webgl-context-loss-*`, `gpu-transfer-watchdog-1380-1383`,
`new-document-max-texture-size`, `export-formats`).

**Cross-origin isolation.** The design needs no `SharedArrayBuffer`, so
no COOP or COEP headers; `public/_headers` already says why they must
stay off (the sign-in popup, the Drive picker, the handoff to Lopsy).
A shared buffer was tempting in one place, to make the getters
synchronous by having the page wait on the worker, which is the very
blocking this work removes. The mirror does the job.

---

## 11. Measurement

Before: section 2. After: the same series with the engine in a worker,
side by side, in stage 6, and the export rows already in stage 3.

`e2e/edit-speed.spec.ts` is the tool. For these numbers it was patched
locally (not committed; the patch is with the raw series) to watch the
main thread during `auto` (a photo opened as a person opens it), a
continuous brush stroke, and each export. Stage 3 commits that watch and
adds:

1. `SPEED_ENGINE=page,worker`: each series both ways.
2. `long-animation-frame` entries beside long tasks (section 2, point 4).
3. A development-only probe in the worker's host for what the page can no
   longer see: each screen render's start, return and GPU-done time, and
   texture bytes.
4. The round trip (`ping`), idle, in a drag and during a full-size load.
5. A batch export and a tiled export (`?texture-limit=`), which section 2
   does not have.

The targets: exports and opening with no stall over 50 ms on either
renderer; the drag and paint rows no worse than before (presented gap
8.3 ms median, 16.7 ms 90th); first picture and full size no later than
before by more than the worker's start.

---

## 12. Stages

A GitHub stack, each PR shippable alone. Every stage: `npm run
typecheck:photos`, `lint:photos`, `test:photos`, the engine tests it
names, and its targeted e2e as one Playwright call per renderer with
`--workers=4`.

### Stage 1. `refactor(photonamous)`: the engine behind one interface, on the page

- **New:** `src/engine/link/{protocol,transport,client,host,state,errors,treatment}.ts`,
  `link/testing/fake-core.ts`, `src/engine/engine.ts`.
- **Changed:** `develop-engine.ts` (section 4), three imports, four
  `await`s, `export-renderer.test.ts`'s fakes.
- The in-process transport delivers on a microtask, and in development
  and tests clones every message as a worker would, so anything that
  cannot cross fails here first.
- **Unit tests** (Vitest, Node, the fake core): order (a request after a
  setter sees it); coalescing (three recipes while one is out reach the
  engine as the first and the last, and all three Promises resolve; a
  command after a waiting recipe arrives after it); the view (local
  changes at once; a refit from the engine adopted only once it
  acknowledges the client's view); the mirror (fresh after its ack;
  never "current" with a command out); cancellation (an abort reaches the
  engine's signal); errors (each class comes back as itself); a lost
  device (listeners once, calls outstanding reject); transfer (a
  histogram's buffer is detached on the host's side); callbacks before
  the reply; `dispose`; the treatment table complete.
- **e2e, both renderers:** `edit-view`, `zoom-gestures`, `edit-full-size`,
  `edit-crop-full-resolution`, `edit-framing`, `edit-detail`,
  `edit-oversize`, `edit-slow-picture`, `edit-render-budget`,
  `screen-views`, `gpu-lost-engines`, `renderer`, `edit-lens`,
  `export-frame`, `export-tiles`, `export-output`, `raw-parity`,
  `mobile-layout`.
- **Could go wrong:** a read straight after a write that section 4
  missed; the page's fit and the engine's refit disagreeing; the first
  measure changing now the observer is the client's.
- This stage changes no behaviour a person can see, but it does change
  timing: a setter lands a microtask later. It is not a no-op.

### Stage 2. `feat(engine)`: an engine on an `OffscreenCanvas`

- Two commits: the host (section 5, items 1 to 5), then Photonamous'
  decodes and watermark on `OffscreenCanvas`.
- **Tests:** `npm run wasm:test`, `wasm:test:wgpu`; `watermark-canvas.test.ts`;
  e2e in page mode on both renderers: `edit-view`, `export-output`,
  `export-frame`, `export-tiles`, `edit-oversize`, `display-p3`,
  `export-color`; Lopsy's list from section 10.
- **Could go wrong:** an upload from an `OffscreenCanvas` differing by a
  step from an element's (colour conversion, premultiplication); a
  watermark glyph moving.

### Stage 3. `feat(photonamous)`: export and preview engines in a worker

- **New:** `link/worker-transport.ts`, `src/engine/engine-worker.ts` (the
  entry: it is given the page's query, renderer and display, then imports
  the engine and runs the host), `engine-placement.ts`, `page-search.ts`,
  the tiles' and parked reads' part of `link/dev-mirror.ts`,
  `e2e/engine-worker.spec.ts`.
- **Changed:** `engine.ts` (placement; engines that are not the screen's
  go to the export worker, which ends with its last engine),
  `vite.config.ts` (the renderer plugin for workers),
  `playwright.config.ts`, `engine-status.ts`, `develop-override.ts`,
  `renderer-choice.ts`, `watermark-canvas.ts` (the worker's fonts),
  `edit-speed.spec.ts` (section 11).
- No canvas is transferred: the worker makes its own. No view, no resize,
  no HDR canvas, no overlays. The RAW decode for an export moves with it.
- On by default in Chromium once its list passes; `?engine=page` turns it
  off (decision 4).
- **e2e, both renderers, both placements:** `export-batch`, `export-frame`,
  `export-tiles`, `export-tiff`, `export-hdr`, `export-color`,
  `export-options`, `export-output`, `library-previews`,
  `gpu-lost-engines`, `file-error-tracking`, `raw-parity`; and
  `npm run test:e2e:site` (the built worker, the CSP's `worker-src`, the
  service worker's precache, nested workers in a production build).
- **Could go wrong:** the worker's bundle resolving the glue to the WebGL
  build because no selector ran in it; nested decode workers failing in
  the built site; a worker with no canvas on the page getting no
  animation frames (the entry installs a timer in their place); two wasm
  heaps while the Edit view is open.
- **Measured here:** the export rows of section 2, again.

### Stage 4. `feat(photonamous)`: the Edit view's engine in a worker, behind `?engine=worker`

- **Changed:** `engine.ts` (the transfer, the canvas registry, `restored`
  re-dispatched on the element), `develop-engine.ts` (`globalThis`), the
  rest of `dev-mirror.ts`, `display-p3.spec.ts`, `hdr-display.spec.ts`,
  `edit-lens.spec.ts`.
- Off by default.
- **e2e:** stage 1's list, each renderer in both placements; Playwright's
  Firefox and WebKit in worker mode, to learn whether they can join.
- **Could go wrong:** an HDR canvas that configures in a worker and shows
  SDR (decision 6); overlays a frame apart from the picture; a getter
  read after a setter in the Edit view that only a busy worker exposes; a
  lost device not reaching the page.

### Stage 5. `perf(photonamous)`: one compiled module for a worker and its decoders

- `raw-decode.ts` takes its workers and its module from a seam; the page
  makes the decoders where a worker cannot.
- **e2e, worker mode:** `edit-raf`, `edit-dng`, `edit-arw`, `import-cr2`,
  `import-nef`, `raw-parity`, `edit-full-size`, `export-tiles`.

### Stage 6. `feat(photonamous)`: the worker by default, and the documents

- The default for the screen engine, per browser, on the numbers.
- `apps/photonamous/CLAUDE.md` (a section "The engine's thread": `link/`
  is the only boundary, a new method is classified in `treatment.ts`, no
  wasm call from app code), `FEATURES.md` where it names the thread,
  `docs/photonamous-spec.md` (E1, S4, the deviation),
  `docs/photonamous-setup.md` (measuring both ways),
  `docs/pixel-data-debt.md` (a paragraph on where Photonamous' buffers
  live), `MEMORY.md`.
- **Gate:** section 2's table repeated; no drag or paint row worse.

### Collisions with the work in flight

- **Perspective** (`origin/theseamusjames/photo-perspective`): in
  `develop-engine.ts` it changes the imports, adds `isLayerCurrent()` to
  the interface, and rewrites `layout`, `applyRecipe`, the angle and lens
  section and the tile code. It touches neither the host nor
  `use-photo-engine.ts`.
- **Noise reduction** (`theseamusjames/photo-noise-reduction`, not on
  `origin`): `load()` gains a `facts` argument, four lines of
  `export-renderer.ts` change, and the engine's denoise shaders. No host
  file.
- **Spot removal:** no branch yet; it will add methods and pointer-driven
  engine work.

Stage 1's edits to `develop-engine.ts` sit in the constructor, the view
section, `createDevelopEngine` and the class line, which perspective's
hunks do not reach. Stage 2's two decode edits overlap one perspective
hunk (the image tile source). Noise reduction's `facts` is one line in
the protocol and one in the client; its four lines and stage 1's four
`await`s are in the same functions of `export-renderer.ts`. Perspective's
`isLayerCurrent` becomes a mirrored getter. None of these is large,
whichever lands first. Spot removal should start on top of stage 1, under
one rule: no wasm call from app code; a new engine call is a `PhotoEngine`
method on `DevelopEngine`, classified in `treatment.ts`.

---

## 13. Decisions needed

1. **Order: exports first.** The brief expected the Edit view's engine
   to move first. The numbers say the export engine is where the page
   stops, and it is the simpler move (no transferred canvas, no view, no
   HDR). Recommended: stages as numbered here.
2. **Stage 1 against the branches in flight.** Recommended: build stages
   1 and 2 now, and I rebase them over perspective and noise reduction
   as those merge, so those branches take no conflict from this. The
   other way is to wait for both to merge before starting.
3. **`setRecipe` returns a Promise**, and the export renderer awaits it.
   The alternative is a separate `whenCurrent()`. Recommended: the
   Promise.
4. **Defaults.** Recommended: the export worker on by default in
   Chromium as soon as stage 3 passes; the Edit view's worker off until
   stage 6's numbers, then on per browser. Safari and Firefox stay on the
   page until their runs pass in worker mode.
5. **Delivery on the page.** The in-process transport delivers on a
   microtask, so page mode and worker mode order things the same way and
   one set of tests covers both. The alternative is synchronous delivery
   on the page: stage 1 would then change no timing at all, but the two
   modes would differ. Recommended: the microtask.
6. **HDR.** A worker's HDR canvas configures in Chromium and Brave, but
   nobody has looked at one on an HDR display. In stage 4 Seamus looks.
   If it shows SDR, recommended: keep the Edit view's engine on the page
   on HDR displays rather than lose HDR.
7. **A worker that hangs.** Recommended: Cancel ends the export worker;
   the screen worker is ended after 30 s with a command out and no
   answer, reported as a lost GPU, and the Edit view starts again. No
   limit shorter than that: a 100 MP encode on WebGL may honestly take
   ten seconds.
8. **Whether stage 4 is worth it at all.** On WebGPU it buys 70 ms at
   engine start and smoother frames while a photo loads; on WebGL a third
   to half a second per photo opened. It costs the transfer's
   irreversibility, the mirror for a dozen test handles and a frame of
   overlay skew to watch. Recommended: build it behind the switch, as
   asked, and let stage 6's numbers decide the default.

---

## 14. Risks, and what this plan does not do

- **The gain is where section 2 says and nowhere else.** A worker does
  not make a picture come sooner. If the hope was a faster drag, this is
  not that.
- **Two heaps.** While an export runs beside the Edit view there are two
  wasm heaps where there was one. The export's is returned when its
  worker ends.
- **Start-up.** A worker's start (its chunk, wasm, adapter and device) is
  new time before the first export, and in stage 4 before the first
  picture unless the worker is started early, where `main.tsx` already
  prepares the engine. Measured in stages 3 and 4.
- **Debugging.** Two consoles, and a stack cut at the boundary; in
  development the error carries the worker's stack.
- **Errors and analytics.** `track.error` runs on the page from errors
  the client rebuilds with their class and sentence; nothing in the
  engine sends analytics. An uncaught error in a worker ends it and is
  reported as a lost GPU.
- **Offline.** The worker's chunk is precached like every built file;
  `offline.spec.ts` proves it. `keepForOffline` stays on the page.
- **Development.** Vite does not hot-replace a module inside a worker;
  an edit to the engine reloads the page (not verified).

Not done here: a proxy over the wasm exports; any dependency (no
Comlink); `SharedArrayBuffer`; splitting `develop-engine.ts`; moving the
export scheduler into the worker; removing the slow-picture path before
it is measured; turning the Edit view's worker on in the PR that adds
it; anything in Lopsy.

**Not verified:**

1. An HDR canvas owned by a worker shown on an HDR display.
2. WebGPU in a worker in Safari 26 itself and in Firefox on a machine it
   is not blocklisted on.
3. Vite building a module worker inside a module worker, in development
   and in the production build.
4. Whether a worker with no canvas on the page receives animation
   frames.
5. Whether `drawImage` from a canvas a worker resized and drew within one
   task copies the frame just drawn, as `drawOne` relies on on the page.
6. A 2D decode uploaded from an `OffscreenCanvas` against one from an
   element, pixel for pixel.
7. In Brave, whether `convertToBlob`'s bytes differ between a page and a
   worker.
8. Inter at weight 600 on an `OffscreenCanvas` in Safari before 18.4.
9. Why the Long Tasks API misses the HDR exports' stalls.
10. Whether worker-committed frames free the page from the canvas's swap
    wait.

---

## 15. Progress, and decisions taken while building

### Decided

1. **The worker engine is shelved** (Seamus, 2026-11-30). Six PRs, a
   mirrored interface and a host change, for stalls that on WebGPU happen
   only during exports, is the wrong trade. None of stages 1 to 6 is
   built.
2. **The export encoders move to a worker instead.** Section 2's profile
   puts the export stalls in CPU encoders running in wasm on the main
   thread, not in GPU work: the 16-bit TIFF and PNG encoders, the PQ PNG
   encoder and the gain map. Each is a plain function over a pixel
   buffer, so each can run in a CPU-only worker with its own instance of
   the module, as the RAW decoders do, with the buffer transferred. One
   PR, no `OffscreenCanvas`, no host change beyond new exports, nothing
   in Lopsy.

### Done

- **The export encoders in a worker** (`apps/photonamous/src/engine/encode/`;
  `apps/photonamous/CLAUDE.md`, "Export encoders"). The engine's 16-bit
  exports gained a read and an encode apart (`readExportU16`,
  `encodeTiff16`, `encodePng16`), which give the joined exports' bytes.
  A worker that cannot start leaves the encode on the page, as before.

### Verified

Section 2's export rows again, the same day, the same files and window,
two runs each (load average 18 to 30). The longest stall of the page
during one export, before and after:

| Export | WebGPU, 40 MP | WebGPU, 26 MP | WebGL, 40 MP | WebGL, 26 MP |
|---|---|---|---|---|
| TIFF, 16-bit | 2.1–2.2 s → 0.09–0.10 s | 1.5–1.7 s → 0.07–0.20 s | 2.6–2.7 s → 0.71–0.72 s | 1.8–1.9 s → 0.45–0.54 s |
| HDR PNG | 1.2 s → 0.17 s | 0.86–1.15 s → 0.11 s | 1.5 s → 0.48–0.50 s | 1.0–1.2 s → 0.30–0.37 s |
| HDR JPEG | 0.54 s → 0.20 s | 0.38–0.71 s → 0.11–0.27 s | 3.4–3.5 s → 1.8 s | 1.0–1.25 s → 0.78–0.93 s |
| JPEG | 0.05–0.21 s → 0.05–0.19 s | 0.05–0.11 s → 0.04–0.12 s | 2.1–2.8 s → 0.76–0.85 s | 0.07–0.24 s → 0.07–0.23 s |

- An export takes as long as it did (a 40 MP TIFF 2.2 to 2.3 s on
  WebGPU): the work moved, it did not shrink.
- The 40 MP JPEG on WebGL is larger than a drawing buffer there, so it
  is made from the 16-bit PNG and gains with it.
- What is left on WebGPU is the read's copy out of the engine and, for
  the HDR JPEG, the base picture's own encode.
- Memory: the browser's peak, all processes, during a 40 MP TIFF or HDR
  JPEG was about 1 GB higher than before (6.1–6.3 GB against 4.9–5.6 GB
  for the TIFF), since the picture is for a moment in the page's hands
  and in the worker's. The worker ends 10 s after its last file.
- The worker's TIFF and PQ PNG are the page's byte for byte
  (`e2e/export-tiff.spec.ts`), and the production build encodes in its
  worker within the CSP (`e2e/site.spec.ts`).

### Not done

- WebGL exports still block in `readPixels` while the GPU finishes (the
  0.5 to 1.8 s left above), and opening a photo on WebGL still costs the
  page a third to half a second. A worker engine is what would remove
  those.
- Tiled exports encode in the encode worker since review 6.8: each tile's
  kept part is read from the engine and assembled there.
- Cancelling an ordinary export still waits for its file: the encoders
  take a signal and end their worker on it, but `export-renderer.ts`
  passes one only to tiled exports.
- Firefox and WebKit were not run.

# Photonamous — development rules

A photo library and RAW editor that keeps originals in the user's Google
Drive (or a local folder) and renders edits with the Lopsy engine. This is
a proof of concept of `docs/photonamous-spec.md`; read the spec before
changing the design. The repository's map and the rules that apply
everywhere are in the root `CLAUDE.md`. Running, Google setup, deploying
and testing: `docs/photonamous-setup.md`. What the app does today, feature
by feature: `FEATURES.md` (current behaviour only; keep it up to date when
you change what users see).

## Where things are

| Path | What |
|---|---|
| `apps/photonamous/` | The app: React, TypeScript, Vite |
| `packages/photos-core/` | Storage adapters, the library database, import, export, caches, search, XMP. Plain TypeScript, no React; its tests run in Node |
| `packages/photos-core/README.md` | The maintainer's guide: module map, on-storage format, invariants, undo, untrusted input, testing |
| `packages/photos-core/src/storage/types.ts` | The storage contract every backend implements |
| `packages/photos-core/src/library/types.ts` | The data model and `LibrarySession`, the only way the UI changes the library |
| `packages/photos-core/src/library/recipe.ts` | The edit recipe (its parts: `recipe-schema.ts`, the one description of its fixed leaves; `recipe-paths.ts`, the parser; masks, strokes, spots, groups) |
| `packages/photos-core/src/import/types.ts` | Import contracts |
| `packages/ui/` | `@lopsy/ui`, shared with Lopsy: tokens, reset and fonts, the Slider, the Menu, the Drawer, the status bar, and the keyboard and focus helpers (`a11y/`) |
| `packages/engine-web/` | `@lopsy/engine-web`, shared with Lopsy: the engine's two wasm builds (`pkg/`, `pkg-wgpu/`) and their build scripts, the renderer choice and its Vite plugin (`vite/`), ordered readbacks, the display, the tone curves and the colour grade block |
| `packages/image-metadata/` | `@lopsy/image-metadata`, shared with Lopsy: the colour profile and comments written into browser-encoded PNG and JPEG files |

The engine is the wasm package `pnpm run wasm:build` (or `wasm:build:dev`)
writes into `packages/engine-web/pkg/` (WebGL) and `pkg-wgpu/` (WebGPU);
this app imports it as `@lopsy/engine-web/pkg/…` (and `pkg-wgpu/…`,
which falls back to the WebGL build where the wgpu one is not built).

**Two builds, one page.** As in Lopsy, `@lopsy/engine-web/pkg/lopsy_wasm`
resolves to a generated module that forwards each call to the build this
page load chose: the package's `vite/vite-plugin-renderer.ts` (imported
by path in `vite.config.ts`: Vite's config loader leaves a package import
to Node, which cannot load its TypeScript), given this
app's choice module, `src/engine/renderer-choice.ts` (`?renderer=`, else
`PHOTONAMOUS_RENDERER`, else WebGPU where the browser offers an adapter;
a wgpu engine that fails to start changes the page to WebGL at once, or,
when wgpu engines were made before it, once every one is freed:
`engine-start.ts` counts them, so free every engine through
`releaseEngine` and let a lost one go without waiting for an idle). On
the wgpu build `createEngine` returns a Promise and readbacks answer
later, and the glue's declarations are the WebGL build's: import
`createEngine`, `rendererName` and the readbacks from `src/engine/wasm.ts`,
which types them for both builds and orders reads as Lopsy's
`asyncReadback` does (`@lopsy/engine-web/readback-order`).
ESLint refuses them from the glue. A new readback the app uses goes in
`wasm.ts` and in that ESLint list. The RAW workers load the glue by its
`.js` name, past the selector, for the build the page runs. The page and
each worker check the package's `engineAbi()` against `engine-abi.ts`
before using it, and `develop-layouts.test.ts` checks every float
layout, limit and code the app builds by hand against the engine's
`developLayouts()`: a new positional layout goes in both. Free an engine
with `freeEngine` (`wasm.ts`), so its parked reads are dropped.

**Three engines.** The e2e suite runs in Chromium by default, and in
Playwright's Firefox or WebKit with `PHOTONAMOUS_BROWSER=firefox|webkit`
(`e2e/gpu-args.ts`; neither offers a WebGPU adapter there, so both run
WebGL). Specs import `test` and `expect` from `e2e/test.ts`, not from
`@playwright/test`: in WebKit it gives each test a persistent context,
without which the browser's private file system does not open (the specs
with configs of their own, site, offline and roundtrip, run in Chromium
only and keep Playwright's). A spec
that needs Chromium (its flags, CDP) skips itself elsewhere with the
reason (`isChromium`). `docs/photonamous-setup.md` has the details.

**Colour.** Every engine is made by `createDevelopEngine`
(`src/engine/develop-engine.ts`), which turns on the engine's linear
Rec. 2020 working space where the GPU renders to float targets (not on the
8-bit fallback) and tells it what the canvas is (`setScreenOutput`): Display
P3 where the display has it (`@lopsy/engine-web/display`, watched), else
sRGB. Anything copied out of the canvas (previews, 8-bit exports) sets the
canvas to its file's space first; nothing relies on the browser converting
it. A file space no canvas holds (Adobe RGB (1998) compatible) is drawn on
an sRGB canvas with the engine rendering for the file
(`setCanvasFileOutput`), and the encoder's own tag is replaced by the
file's profile (photos-core `export/color-tag.ts`). The export spaces
are sRGB, Display P3, Adobe RGB (1998) compatible, Rec. 2020 and ProPhoto
(ROMM RGB); the last two only in 16-bit files (photos-core
`colorSpacesFor`), each profile built by the engine from the primaries
its output step renders with (`buildIccProfile`). Browser-encoded PNG
and JPEG files are tagged with Lopsy's inserters
(`@lopsy/image-metadata`), a WebP with photos-core's `export/webp.ts`,
which rewrites the browser's simple RIFF into the extended form to hold
the profile and EXIF. Not every browser's canvas encodes WebP
(`src/engine/webp-support.ts` asks once): where it cannot, the format is
not offered, and a blob of another type is an error, never the file. The
status bar's engine and display state is `src/engine/engine-status.ts`.

**The develop engine's parts** (review 9.20). `createDevelopEngine`
returns `PhotoEngine` (`develop-engine.ts`), which holds the photo's
layer, its sizes, the recipe applied and the tile run, and gives each
other part of the work to a module of its own over a narrow host
interface; the parts that hold no engine are tested in Node.

| File | What |
|---|---|
| `develop-engine-api.ts` | `DevelopEngine`, its options and answers, the window hooks; callers import them from `develop-engine.ts` |
| `engine-start.ts` | Loading the module, starting an engine (the WebGL fallback), `EngineLostError`, the lost-device event |
| `frame-scheduler.ts` | Every render and the screen's frames: `invalidate`, `drawFrame`, a slow picture drawn apart (Node tests) |
| `screen-view.ts` | The view (zoom, pan, fit, insets), the canvas's size, the view's listeners (Node tests) |
| `canvas-spaces.ts` | The canvas's colour space and HDR, followed and held for a copied draw (Node tests) |
| `canvas-draws.ts` | Draws copied out of the canvas: previews, 8-bit exports, a tiled export's 2D canvas |
| `photo-decode.ts` | What a load decides before the engine: working edges, PNG and Lopsy layer headers, the browser's decode (Node tests) |
| `kept-sources.ts` | The RAW file a load prepared and the detail's tile source, kept while used (Node tests) |
| `raw-photo.ts` | A RAW photo's develop state, its RAW stage sent, the camera profiles the user added |
| `recipe-sync.ts` | The recipe's keyed sends: refusals, the areas and spot fixes, the 8-bit fallback's stages |
| `own-geometry.ts` | The layer geometry as numbers: the layout, the photo at its own size, a tile's windows (Node tests) |
| `tile-source.ts` | Where a tile's pixels come from and the tile's layer (`fillTileLayer`) |
| `detail-controller.ts` | The detail at 100 %, and reads of the held document (`withHeldDocument`) |
| `export-plan.ts` | What an export is before the engine is touched: spaces, sizes, tiles or not, strips (Node tests) |
| `photo-exports.ts` | The encoders: frame and export photo, 8-bit, 16-bit and HDR files, the tag |

A new part of the engine's work goes in the module it belongs to, or a
new one, with what it asks of the engine named in its host interface,
not as more fields of `PhotoEngine`.

**HDR.** One edit, two ways out (plan decision 1), at one peak,
`HDR_PEAK` (4, two stops above SDR white) in `export-plan.ts`. Only
the Edit view's engine (`createDevelopEngine(canvas, { isScreen: true })`)
asks for an HDR canvas (`setScreenOutput(…, true)`: wgpu, the working
space and `(dynamic-range: high)`), learns the truth from `screenIsHdr`,
and keeps the SDR canvas when the request fails; the export and preview
engines never ask, and a copy out of the canvas is always taken from an
SDR configuration. `engine-status.ts` holds whether the canvas is HDR and
the status bar's HDR switch (`setDevelopHdr`; in memory, never stored),
and the histogram reads `readHdrHistogram` only while both are on. Auto
tone and every other statistic read the SDR rendering. HDR files
(`hdr-png`, `hdr-jpeg` in photos-core's `ExportFormat`) are made by
`encodeHdr` at the document's full size or smaller, never larger: the
engine renders the HDR picture (reduced on the GPU before the output step
when smaller) and, for the gain-map JPEG, the 8-bit sRGB picture from the
same render, and holds them (`holdExport`); the encoder's worker
assembles them from strips and makes the PQ PNG, or the gain map, whose
grey PNG the browser encodes; the base is the ordinary sRGB JPEG export at
that size, and `assembleGainMapJpeg` joins them.

**Recipe to engine.** `src/engine/develop-stages.ts` is the one place
that maps the recipe's tone, colour and curves onto the engine, and it
has two paths, chosen once per engine with the working space
(`developPathFor`). The photo's own stages go to the engine whole, in one
`setDevelopParams` (`DevelopParams`, `sendDevelopParams` in
`develop-engine.ts`): the engine checks all of it before it changes
anything and compares each stage with what it holds, so the app sends the
whole of it on every change and keeps no key of what it sent. With the
working space ('linear') it carries the tone, the look, the black and
white mix and the curves (the recipe's points: the engine samples them,
`lopsy_core::curve`, as the editors draw them, `develop-layouts.test.ts`);
per mask `setDevelopAreaLook` and `setDevelopAreaCurves` (points too),
Auto tone from
`readSceneStatistics` + `autoToneScene`, and a photo that is not RAW's
Auto white balance from `readSceneNeutral` (the photo before edits) +
`scene-white-balance.ts`; the fallback has no Auto white balance for
those. Without it ('legacy', the 8-bit
fallback): Lopsy's image adjustments (`recipe-to-adjustments.ts`), the
256-entry curves LUT, `setImageColorMixer`, `setImageColorGrading`, the
`setImageArea…` look setters and the histogram's `autoTone`; with the
working space on these change nothing. Keep the two apart
(`developParams` in `develop-engine.ts`, `LegacyStageSync` in
`recipe-sync.ts`) so
the fallback can be deleted in one cut. Detail, local contrast, haze, the
finish (`setDevelopParams` on both), the masks' built-in sliders and the
RAW develop stage take the same calls on both; Edge Fringing is the
working space's only. A RAW photo's exposure and white balance stay in
`setRawDevelop`; the params' `tone` carries them only for other photos.

**The RAW path.** RAF, DNG, Sony ARW, Canon CR2 and Nikon NEF open
through the engine's format-neutral RAW interface (`raw…` exports), and
nothing in `src/engine` or `src/edit` names a format: what differs comes from the
file's description (`src/engine/raw/raw-format.ts`, `RawDescription`).
`rawPrepare` runs in a worker (`raw/raw-worker.ts`), bands are planned
with `rawPlanBands` and rendered by every worker (`raw/raw-decode.ts`; a
plane row is `planeWidth × samplesPerPixel` values). Bands come to the page
as half floats where its textures are float (`takeHalves`), and the page
copies them in without converting (`uploadLayerPixelsF16Rect`, through
`raw/pixel-upload.ts`); a tile's bands only as their part inside its
window (`cropTo`). The white balance
follows the description's model (`raw/raw-white-balance.ts`): a fixed
matrix takes `wbRatioFor` and the profile's matrix; one that follows the
white asks `rawWhiteBalance` for each white's gains and matrix; Kelvin is
fitted, measured or absent. The Profile menu is the description's
profiles by their roles (`profiles.ts`; the camera's entry is the
recipe's `standard`). The baked decode (`decodeRawBaked`) is
only a fallback: a file `rawPrepare` refuses, and a format that renders
no finished bands (`rawRendersFinishedBands`) on a GPU without float
targets. It runs in a worker of its own, as does the engine's PNG decode
(`decodePngPicture`), and the page uploads what they made a band of rows
at a time (`decodeBakedOffPage`, `decodePngOffPage`); nothing decodes a
whole picture on the page's thread but the browser. When the baked
decode refuses the file too, its sentence is the
Edit view's load error (`LoadStatus`): that is how a Canon sRAW or a
High Efficiency NEF says why it does not open. Import (photos-core's
`detectFormat`) knows a format by its bytes as the engine's `sniff`
does, and turns away what it can tell the engine will refuse from the
header alone (an SR2, a COOLPIX NRW; a CR3 is not a TIFF); a variant
only the decoder can tell (an sRAW, a High Efficiency NEF) imports with its
preview. `e2e/raw-parity.spec.ts` pins every format's render exactly.

**Formats the browser decodes.** JPEG, PNG, WebP, AVIF, HEIC/HEIF and
JPEG XL reach the engine through the browser's decode, never a decoder of
our own (HEVC carries patent licensing): `src/engine/browser-decode.ts`
draws a picture with more than 8 bits or a gamut wider than sRGB on an
sRGB half-float canvas, which holds extended sRGB and which the engine's
float upload keeps (the working space decodes it; an 8-bit sRGB picture
keeps the plain canvas; a canvas clips to its own gamut, so not a Display
P3 one, which is only the fallback: in half floats where the browser's
half-float sRGB canvas clips a drawn picture to sRGB, as Chromium 145
does, and of 8 bits without half floats), and turns a decode that fails for
AVIF, HEIC or JPEG XL into photos-core's `BrowserCannotDecodeError`,
whose sentence says why and where the photo opens. A format that failed
is not downloaded to be tried again in that page load (`isKnownUndecodable`:
the Edit view says why at once; `preview-refresh.ts` passes it by).
Import reads their metadata from the file's boxes (photos-core
`import/heif.ts`, `import/jxl.ts`), imports them in every browser, and
takes a HEIC's own JPEG as the preview where the browser cannot decode
the file (`EmbeddedPreview.fallback`). An HDR picture is edited as the
browser's SDR rendering, with a colour note. `e2e/import-modern-formats.spec.ts`
covers it.

**The working image and the full size.** The Edit view's engine opens a
photo on a working image sized to the view, and `src/edit/EditView/use-full-size.ts`
asks for the full size a moment after the photo is ready
(`openFullResolution`), which replaces it with the view kept
(`swapInLayer`). A RAW file is prepared once: the load keeps it
(`kept-sources.ts` `KeptRaw`, `raw-decode.ts` `PreparedRaw`), and the full
size, the detail's tiles and an export engine's tiles render from it; its
band workers end a few seconds after its last render, its plane a minute
after (five seconds after the open when nothing asks, as in a phone-sized
window), and both go with the photo. Not in a phone-sized window, and not for a photo larger
than the GPU can edit: those keep the working image until a zoom to 50 %,
a crop or an export asks (`ensureFullResolution`). Leaving a photo ends
its load (`cancelFullResolution`). The export and preview engines are not
part of this. A development build's `?full-size-delay=never` holds the
working image (`develop-override.ts`): an e2e test of the working image,
of the swap, or of edits to a camera file asks for it
(`openHarness(page, { fullSize: 'held' })`), and `e2e/edit-full-size.spec.ts`
covers the load that starts by itself.

**One picture at a time.** The screen's renders go through `invalidate`
and `drawFrame` in `src/engine/frame-scheduler.ts`, never out of a pointer
handler: a control's value and the engine's state change at once, and the
picture follows when the GPU is free. `src/engine/gpu-work.ts` says,
from the engine's own marks (`markGpuWork`, `isGpuWorkDone`: the page
never touches the canvas's graphics context), whether the GPU is still
drawing the last render (`isPending`: a frame
then renders nothing and asks again on the next) and whether a picture is
slow (`isSlow`: it is composited apart from the screen with the engine's
`renderPicture`, and a later frame shows it with `showPicture`). Without
this a drag at full size queues pictures on the GPU and the browser holds
the page's own frames, the slider's thumb with them, to the picture's
rate (`docs/photonamous-setup.md`, "A drag at full size"). A read that
needs the frame now still draws it (`renderFrameNow`); the hover readout
does not (`readoutAt` reads the frame as last drawn), and a press on the
photo drops the read a hover armed. Do not add per-move
work that only the settled value needs: the histogram and the previews
already wait out a drag, and so does the resample of the photo's layer
for Straighten, perspective and the lens corrections (`applyAngle`, below). Tests hold
the GPU with the development handle's `holdPictures` and wait on
`isScreenCurrent` (`e2e/edit-slow-picture.spec.ts`, with the helpers in
`e2e/screen-pictures.ts`); a screenshot of the canvas straight after a
change may be a frame or two early, so wait on `isScreenCurrent` or poll.

**Lens corrections.** A file's lens data arrives as the description's
`lens` (`src/engine/lens.ts`, `LensDescription`: a warp for each colour
plane, a radial fall-off, a gain map, or radial curves where the file
gives tables of radius knots: a RAF's, `raf::lens`, and a Sony ARW's,
`arw::lens`), and the recipe's `lens` group
adds the switch for it and three manual sliders. The switch,
`lens.profile`, is null until set: then the photo has what it opens
with, which is all of the file's corrections unless the description's
`opening` says less (`lensDataInUse`, the one place that resolves it; a
Sony ARW says which corrections its camera had on, and opens with those
alone, by curves of their own; `lensDataState` is how the switch reads,
mixed when that is part of the data). True is all of the file's
corrections, false none. `lensSettings` in that
file is the one builder of what the engine's lens pass takes
(`engine/src/develop/mod.rs`, "Lens"); it returns nothing when no
correction and no perspective is in use, and then every call is the one
it was before lens corrections existed: keep it so (`lens.test.ts` pins
its output without a perspective). The pass is a resample of the photo's
layer from the framed image the engine keeps, made by the engine's photo
module (`engine/src/photo`, `resamplePhoto`), which `develop-engine.ts`
`applyAngle` asks where Straighten is: with a correction the lens pass
turns the layer too, so the photo is resampled once. The module owns the
kept copy (released at 0° with no lens pass, and with the layer), the
size the layer grows to and the transform session; `restorePhoto` puts
the framed image back (before Rotate, Flip or a new layer) and
`turnPhotoWindow` makes a tile's layer. Perspective (the recipe's
`framing.perspective`, stored on the unrotated photo) is in the same map:
`toSource` is `geometryToSource`, the turn undone and then the
perspective, and a perspective alone takes the pass with the lens fields
at the identity. The order is lens, Rotate and Flip, perspective,
Straighten, crop. A plain Straighten with neither still takes the affine
turn. The frame geometry is `lopsy_core::frame_geometry` (the one copy):
`src/engine/perspective.ts` and `crop.ts` call it through the engine's
`photo…` exports, so the engine's module must be loaded (the Edit view has
it; the Export dialog waits for it, `whenFrameGeometryReady`; unit tests
load it with `engine-for-tests.ts`). `geometryCrop` (and
`geometryCropPixels`, `geometryCropSize`) is the one place the kept
rectangle is decided: the user's crop inside the largest rectangle of the
frame's aspect the corrected, turned picture fills, Straighten's
inscribed rectangle without a perspective; `layout` (with the tilt the
layer was made with, `appliedTilt`), `prepareCrop`, `ownGeometry` and
`framing-geometry.ts` `editedSize` (the Export dialog's sizes) all ask it.
A tile's source window comes from `lensSourceWindow` (`own-geometry.ts`
`tileWindows`)
and tiles are planned with `lensWindowBound`; the detail view's key
includes the lens settings, the perspective among them. A resample of the layer
the screen's recipe asks for, the lens pass or Straighten's plain turn
alike (`layer-step.ts`), waits for the next render (`isLayerBehind`,
`catchUpLayer`, called by every render and every read of the held
document), so a drag costs one resample a picture however many pointer
moves come between two (the render counts' `lensResamples` and `turns`);
a new render or read path must go through one of those two. Until then
the layout and the areas stay the picture on screen's, and the Edit view
hears of the new ones as a view change. The export and preview engines
resample at once. The corrected picture
keeps the frame's size, and crop rectangles and the masks' areas are
normalized to that corrected frame, after the lens and the perspective,
so `areas.ts` `sourceToDoc` and `docToSource` stay the one mapping
between stored coordinates and document pixels: a new mask or on-photo
tool calls them and needs to know nothing about the lens or the
perspective. A change of perspective moves the picture under an existing
mask; the mask stays where it is on the frame. `e2e/edit-lens.spec.ts`
covers the switch, the sliders, exports, tiles and the detail view on
real DNGs, a real RAF and an ARW from `LOPSY_ARW_SAMPLES`;
`e2e/edit-perspective.spec.ts` covers
perspective's geometry, crop, exports, tiles and detail on drawn pictures.

**Photos larger than the GPU.** One threshold, in `src/engine/full-size.ts`:
a photo whose own long edge is larger than `editableLimit(textureLimit)`
opens at the largest size the GPU can edit (the held image), and the
export renderer's engine, created with `tiledExports`, makes its exports
larger than that at its own size in tiles (`src/engine/tile-plan.ts`,
`develop-engine.ts` `encodeTiled`; plan section 10). A photo that fits
takes today's path, the same calls in the same order: keep the tile code
behind that decision, and keep the Edit view's engine off it. A tile's
pixels come from the RAW frame (`raw-decode.ts` `PreparedRaw.renderWindow`)
or the
browser's decode, never cropped in TypeScript; its reads go into the
encoder worker's whole-picture assembly (a tile's kept part read from the
pictures the engine holds for it, `holdExport`) or a 2D canvas. Development builds take `?texture-limit=N` to
act as a GPU of that limit (`develop-override.ts`), which is how
`e2e/export-tiles.spec.ts` reaches tiles on any machine; it compares
tiled exports with whole ones, the same bytes on a hardware GPU
(`PHOTONAMOUS_GPU=hardware`) and SwiftShader's measured rounding
otherwise. The Edit view's engine shows such a photo's part on screen at
its own size when zoomed in (the detail, `src/engine/detail-view.ts`):
one tile as the engine's document, shown within the whole
(`setScreenRegion`), while the class's sizes and view keep describing the
held document. Anything that reads an engine (histograms, Auto tone,
the white-balance picker, the pixel readout, exports and previews on the
export renderer's engine) goes through `lease`: one at a time, a lost
GPU refused with `EngineLostError`, and the held document read through
`withHeldDocument` (`detail-controller.ts`), which holds the screen's frame (`holdScreen`) while
it reads the held one; a new reader must too. A read that needs another
recipe than the screen's (Auto tone, Auto black & white mix) passes it
to the lease, which holds the screen, draws no frame and keeps a
`setRecipe` until it puts the screen's back: a read never changes what
the engine holds.

**What the Edit view renders elsewhere** (plan decision 85, review D2).
Its stored previews, its Export JPEG, Edit in Lopsy's and Done's 16-bit
PNG and the split view's before are rendered on an export renderer's
hidden engine (`use-photo-engine.ts` `useEditRenderer`, made without
tiles), never on the Edit view's own: the screen's engine only ever
holds the screen's recipe. `e2e/edit-detail.spec.ts`
compares the detail's canvas with the whole render's.

**Export frames.** A fixed size for the file, a border and the film edge
are an export's frame (photos-core `export/frame.ts`: the settings, and
`frameLayout`, which works out the file's size and the photo's and
border's rectangles as numbers). The engine draws it (`setExportFrame`,
`engine/CLAUDE.md`): `photo-exports.ts` `encode` sets it for one file and
clears it, and every way out is then framed, the canvas's draw and the
engine's reads alike. The photo is rendered at the size of its rectangle
exactly as an export without a frame is, so nothing about the photo's own
render changes. A framed export is never made in tiles: it comes from the
held image, and the dialog says so (`export-form.ts` `framedDeviceNote`).
The dialog's preview is the same call at a smaller size
(`export-renderer.ts` `renderExportPreview`), from the working image: a
new option that changes the picture must reach both through
`ExportSettings`, never be drawn by the dialog. `e2e/export-frame.spec.ts`
compares the canvas's frame with the engine's read and the preview with
the export; `e2e/export-samples.config.ts` makes pictures of the dialog
and sample exports to look at, and with `EXPORT_BATCH_PHOTOS` exports a
whole folder of real files and writes what it measured
(`export-batch.record.ts`).

**The export's photo.** Output sharpening and the watermark are drawn by
the engine on the photo at its exported size, after the resize and
before the frame (`engine/CLAUDE.md`, "The export's photo"), while they
are set: `photo-exports.ts` sets them for one file beside the frame and
clears them (`src/engine/export-photo.ts`), so the canvas's draw and
every engine read carry them, tiles at the photo's own size included
(set before `developApron` is read: sharpening adds to the apron). The
sharpening's numbers are photos-core's table (`export/sharpen.ts`),
in pixels of the file, so a preview shows it only at the file's own
size. The watermark's glyphs reach the engine as a canvas, never as
pixels: the browser draws the text on an `HTMLCanvasElement` laid out
for that photo's size (`src/engine/watermark-canvas.ts`, photos-core
`export/watermark.ts`), and the engine takes the element and uploads it
as a texture (`setExportWatermark`). Only Inter is self-hosted; the
Monospace choice is the device's own face. Where the browser resizes the
picture after the engine (a tiled export at another size than the
photo's own, `encodeFromPng16` at another size) the engine's pass would
run at the wrong size: the state is left unset, the mark is drawn over
the resized 2D canvas (`drawMarkOn`, the same source-over) and
sharpening is left out with a note (`UNSHARPENED_NOTE`). The dialog's
preview has two views of the same call (`ExportPreviewOptions`): fitted,
and `'actual'`, a centre crop of the photo at the file's pixels, drawn
with the viewport panned to it (`src/engine/export-crop.ts`). The gamut
warning (`setGamutWarning`, a screen-only view for the file's colour
space) is on for a preview's draw alone; `ExportOptions.crop` and
`gamutWarning` are for previews, and a unit test holds that an export
never passes them. `e2e/export-frame.spec.ts` and `export-tiles.spec.ts`
compare each of these with the file; `e2e/export-output.spec.ts` walks
the dialog's controls.

**Preview a print.** A screen-only view, not part of the recipe
(`src/edit/print-preview.ts`, the store and `usePrintPreviewOnEngine`;
the top bar's `edit/PrintPreview`). The engine reads ICC profiles
(`describePrintProfile`) and bakes the chosen one into a table
(`setPrintPreview`, `engine/CLAUDE.md`); `develop-engine.ts`
`setPrintProfile` sends it and `setPrintView` shows it through
`ScreenViews`, so every export and preview holds it off as it holds the
clipping warning. The profiles reach the Edit view as a
`PrintProfileShelf`: the library's (photos-core
`library/print-profiles.ts`: the files under `Library data/print
profiles/`, the records as synced settings `printProfile.<id>`, through
the backend's `addPrintProfile`, `readPrintProfile` and
`removePrintProfile`), or the harness's in memory. Without a shelf (the
Grade screen) the control is not shown. `e2e/edit-print-preview.spec.ts`
adds the SYNTHETIC fixture (`e2e/print-profiles.ts`) and compares exports.

**Export encoders.** The 16-bit TIFF and PNG, the PQ PNG and the gain map
are assembled and encoded in a worker (`src/engine/encode/`:
`encode-worker.ts`, a module worker with its own instance of the engine's
module, compiled once with the RAW workers' by `raw-decode.ts`
`compileWasmModule`), so a large export neither stops the page nor grows
the page's WASM memory, which never shrinks (review 6.8, 6.9). The engine
renders the export's pictures once and holds them on the GPU
(`holdExport`: the 16-bit picture, or the HDR one and, for a gain-map
JPEG, the 8-bit one from the same render; at the export frame's size when
one is set); `photo-exports.ts` reads them a strip of about 32 MB at a
time (`readHeldExportU16`, `…F32`, `…U8` in `wasm.ts`; a tiled export
reads each tile's kept part the same way) and writes each into a session
of `exportEncoder` (`export-encoder.ts` over `encode-client.ts`), which
assembles the whole pictures in the worker (`ExportPicture`) and encodes
the file there. Parts are transferred, never copied; sessions run one at
a time; the worker ends after 10 s with nothing to do, which gives its
memory back. A worker that cannot be made, fails before it is ready or
does not answer its start in 15 s is not tried again for the page load:
the sessions are then assembled on the page's instance of the module, the
same calls, as a development build's `?encode-worker=off` does
(`develop-override.ts`). A session that fails in the worker rejects with
the engine's message, and an abort ends the worker with
`DecodeAbortedError`. `e2e/export-tiff.spec.ts` checks the worker's TIFF
against the page's, byte for byte. Without the working space (the 8-bit
fallback) no output step renders a file's space and the picture holds
sRGB numbers, which written as they are would be under the other space's
tag: for a 16-bit Display P3 or Rec. 2020 file, and the P3 PNG an 8-bit
P3 file is drawn from, the picture is held as sRGB and the file says so
(`pixelSpaceOf`, the file's `pixelSpace`), and the encoder converts on
the CPU as it encodes (`encodeTiff16To`, `encodePng16To`).
`e2e/export-color-fallback.spec.ts` checks each file's numbers there,
and that the worker's files are the page's, byte for byte.

The UI this app shares with Lopsy is `packages/ui` (`@lopsy/ui`, see its
`README.md`): the design tokens, reset and fonts (`src/styles/index.css`
imports them), the Slider, the Menu, the StatusBar, and the keyboard and focus helpers
(`@lopsy/ui/a11y/…`). It is Lopsy's as much as this app's: don't restyle
it here, and don't change it for this app's sake alone. A component Lopsy
could use too goes there; one only this app uses stays here.

**The mobile layout.** One breakpoint, `MOBILE_QUERY` in
`src/app/mobile.ts`: a window at most 760 px wide, or at most 500 px tall
(a phone on its side). A component that renders different elements there
asks `useIsMobile()`; a stylesheet that only lays the same elements out
differently writes the same query, `@media (max-width: 760px),
(max-height: 500px)`, since CSS cannot share one: change it in every
place at once. `MOBILE_LANDSCAPE_QUERY` is the phone on its side, where
the Edit view's drawer goes beside the photo. Touch queries (`hover:
none`, `pointer: coarse`) are only for what really is touch: the selected
tile's Edit button, the sidebar's row buttons. The side columns become
`@lopsy/ui/Drawer`s (the library's are modal; the Edit view's sit under
the photo, which stays in use). A row of cards that scrolls sideways has
`edit/CardDots` under it: a card is a child of the row with an
`aria-label` or a `data-card-name`. `FEATURES.md`, *On a phone*, says what a
phone gets; `e2e/mobile-layout.spec.ts` walks it at three sizes.

**The Edit view.** `src/edit/EditView/EditView.tsx` holds one mount's
session (the engine, the saved edit and the change under way,
`use-edit-draft.ts`; the tool over the photo, `edit/photo-tool.ts`; what
the eyes hide; the panels) and hands it to its parts through a per-mount
context, `edit-context.ts`, not a store: its three hosts (the library's
Edit slot, Grade in Photonamous, the harness) hold the recipe themselves.
The parts: `EditBar` (the top bar), `EditStage` (the photo, everything
drawn over it and its gestures, `use-stage-gestures.ts`), `StageBar`
(zoom, Before, Split), `EditPanel` and, on a phone, `MobileDrawers`. The
stage and the zoom field follow the engine's view themselves
(`stage-view.ts`), so a pan redraws them and not the panels. What the view
says goes through `announce.tsx`. The panel's tools are one table,
`PANEL_SECTIONS` in `edit/edit-controls.ts`, each in one of the six groups
of `PANEL_GROUPS` (the rail's buttons, `EditToolbar`): the eyes
(`SECTIONS`), a mask's adjustments (`areaExtras`) and what a group shows,
counts in use and resets (`edit/panel-groups.ts`) are read off it, so a
new tool is one entry there and, if it needs one, a case in `EditPanel`.
What the column remembers on the device (hidden or not, the group shown)
is `edit/right-column.ts`; which tools are open, `edit/open-sections.ts`
(a tool never touched takes its default: open for a view's first);
Starred's stars, `edit/stars.ts`. While the column is hidden the bar
where the histogram was (`edit/HueBar`, read by `edit/hue-bar.ts`) comes
from the engine's `readDevelopHueShares` (`lopsy_core::hue_shares`, on
the statistics picture) and, for a picture without colour, from the
histogram's luminance bins.

## Rules

- Everything in `apps/lopsy-web/CLAUDE.md` under Language & Types,
  Styling, Components, Icons and Code Style applies here too: strict
  TypeScript with no `any`, CSS Modules on the shared tokens, named
  exports, one component per directory, no new dependencies.
- **Storage only through `StorageAdapter`.** Only `storage/google-drive/`
  and `auth/` know about Google. Everything else must work unchanged on
  the local-folder and memory adapters.
- **The library only through `LibrarySession`.** UI code never writes
  journal files or IndexedDB itself.
- **Pixels stay out of TypeScript** (root `AGENTS.md`). Decode and encode
  through browser APIs (`createImageBitmap`, `OffscreenCanvas.convertToBlob`)
  or the engine; no `ImageData` and no per-pixel loops.
- **Originals are never modified or permanently deleted.** Delete means
  the adapter's `trash`.
- **Tests never talk to Google.** Unit tests use the memory adapter or
  the fake Drive in `packages/photos-core`. E2E tests use the local
  adapter in the browser.
- **Production is Google Drive only.** The libraries on this computer
  (This browser, A folder) are offered by development builds, and by a
  production build made with `VITE_LOCAL_LIBRARIES=true` for the site
  tests (`storageEnv` in `src/app/backend.ts`). Don't build a feature that
  needs one of them in production. The one exception is the playground
  (below), which is not a library anyone chooses.
- **The playground** (`/playground`, `src/app/playground/`): a third
  backend, chosen by the path, that opens the real backend
  (`RealBackend.openWith`) on photos-core's `PlaygroundAdapter`: the
  manifest's originals and previews are read-only files fetched by URL
  (the HTTP cache keeps them), and the library's own files go to the OPFS
  folder `photonamous-playground` with the IndexedDB database
  `photonamous:playground:sample` (memory where the browser has neither).
  It never signs in, imports, or remembers itself as the last library.
  The UI asks `isPlaygroundConnection` (store) or `useIsPlayground`; a new
  action that would write to Drive, import or sign out decides what it
  does there (`FEATURES.md`, "Playground"). The set is made by
  `scripts/playground-set.mjs` (`pnpm run playground:photos`), which
  reports personal metadata before anything is published; the dev server
  serves its git-ignored output at `/playground-files/`, and production
  reads `https://files.photonamous.com/playground/manifest.json`
  (`VITE_PLAYGROUND_MANIFEST_URL`; the R2 bucket `photonamous-playground`,
  `docs/photonamous-setup.md`). `e2e/playground.spec.ts` tests it on a set
  of its own served through `page.route` (`e2e/playground.ts`), never the
  checkout's `playground-files/`.
- **The Privacy Policy is kept true.** `privacy.html` (served at
  `/privacy`) says what the app asks Google for, what it stores on the
  device and in Drive, and every party the page talks to. A change to any
  of those (a scope, a host in `public/_headers`, something new kept or
  sent) changes that page in the same commit. `terms.html` is `/terms`.
  Both are plain HTML with no script, listed as `DOCUMENT_PAGES` in
  `vite.config.ts`; the service worker leaves them to the network.
- **Accessibility: WCAG 2.2 AA.** `e2e/accessibility.spec.ts` runs
  axe-core on every view and must pass; add the states a new view or
  dialog brings to it. What it can't see is a rule too:
  - every function works from the keyboard, and anything done by dragging
    also has a field, slider or button (crop edges, curve points and areas
    show how). One known exception, an open decision: a spot fix and its
    source move by dragging alone, since the spot's place sliders were
    taken out of its form on request; do not add another;
  - text uses the `--ph-*` tokens in `src/styles/index.css` (4.5:1), not
    `--color-text-disabled`; a filled button uses `@lopsy/ui`'s
    `--color-primary-*` or `--color-danger-*`, as Lopsy's does; and every
    control is at least 24 × 24 px;
  - every focusable element shows the `--ph-focus-ring` ring; never set
    `outline: none` without one;
  - dialogs use `Modal`, drawers `@lopsy/ui/Drawer`, menus `@lopsy/ui/Menu` or `use-menu-keys`,
    radio groups `radio-keys` (both `@lopsy/ui/a11y/…`), buttons
    `@lopsy/ui/Button` and `@lopsy/ui/IconButton`, toggles `IconButton`'s
    `pressed`, renaming in place `@lopsy/ui/InlineNameField`; status and errors go through `showToast` /
    `showErrorToast` or a live region, not colour alone;
  - sliders are `@lopsy/ui/Slider`, in the Edit view through
    `edit/EditSlider` (this app's readouts, one commit per change);
  - every shortcut, the library's and the Edit view's, is an entry of
    `src/shortcuts/registry.ts` with the views (contexts) it works in, and
    runs through the one dispatcher (`src/shortcuts/dispatcher.ts`, a
    view binds with `useShortcuts`): so each view's help lists it and
    Settings > General can turn off the single-character ones. Don't add a
    window keydown listener for a shortcut;
  - whatever opens over a view and takes Escape (a dialog, a popover, a
    drawer, a tool over the photo) is a layer (`@lopsy/ui/a11y/use-layer`):
    the newest layer gets Escape, and the view's Back only an Escape none
    took.
- **A click pays for one popup.** The Google token is renewed from the
  user's clicks (`src/app/real/gesture-refresh.ts`): once it is 45 minutes
  old, a click anywhere opens Google's window for a moment (unless that has
  given no token in this browser: then the header offers Reconnect). The
  session's `adapter` is a proxy (`src/app/real/sign-in-adapter.ts`) that
  runs every call through `withSignIn` (photos-core `auth/sign-in-wait.ts`),
  so with no usable token any read or write waits and the UI says so
  (`SignInPrompt`, `useSignInState`), and refuses a write at once while
  the library may not change (`writeRefusal`). A new storage path goes
  through `session.adapter` and needs nothing more; only the library's own
  sync keeps the plain adapter (it pauses instead), and work nobody is
  waiting for (the background preview renders, the preview uploads) goes
  through a second proxy made with `waitForSignIn: false`
  (`failFastAdapter` in `real-backend.ts`): refused for sign-in it fails
  at once and is set aside until a token comes (`preview-refresh.ts`),
  so it never holds its queue behind Reconnect. The originals cache's
  one shared download goes through that proxy too, and each reader that
  waits does so around it (`loadOriginal`). A control
  that opens a popup, a file dialog or writes to the clipboard *after
  waiting for something* would lose its click to that, so it sits inside
  a menu or a dialog (both are left alone) or carries
  `data-keeps-gesture`. One that does so at once in its handler needs
  nothing.

## Usage statistics

`src/app/track.ts` is the app's one way to send analytics
(`@lopsy/tracking`, `../../packages/tracking/README.md`; Cloudflare Zaraz
in production). A file the app refuses or cannot open is reported with
`track.error`, where the person is told and once per failure: the import
sheet's files that are not photos and an import's refused files (one event
per reason and format, with the count), a photo the Edit view cannot
decode, a photo shown below its own size, Edit in Lopsy refused, an export
made smaller than meant. The events are built in
`src/app/file-error-events.ts`. A new rejection path fires one too. Never
send a file name or path, an album, folder or version name, a Drive or
account id, EXIF or other text from the file, anything the person typed,
or a message shown to the person: the reason is a fixed sentence or the
engine's refusal of a RAW (`engineReason`), the format one from the fixed
list. The Privacy Policy ("Usage statistics") promises this. Other events
go through `track.event` from a module that names them and says what
they send: `playground` (`src/app/playground/playground-events.ts`) and
`import_photos` (`src/app/import-events.ts`, sent by `startImportJob`
for a job started with `chosen`). Tests swap the tracker with
`setTracker` and a `recordingTracker()`.

## Storybook

Every component has a `.stories.tsx` beside it (`apps/lopsy-web/CLAUDE.md`).
Components that read the library use `src/stories/fake-library.tsx`: the
`?backend=fake` library, seeded and opened in the store, never real
storage. Known gap: `LibraryScreen` (the whole screen, made of storied
parts). `DocumentList`, `DropZone` and `ImportStrip` render nothing until
there is a document, a drag or an import.

## Commands

```bash
pnpm run wasm:build:e2e     # the engine for e2e runs, once (or after engine changes); wasm:build:wgpu:e2e for WebGPU
pnpm run dev:photonamous    # http://localhost:5174; pnpm run dev starts Lopsy with it
pnpm run test:photos        # Vitest: packages/ui, photos-core, then the app
pnpm run typecheck:photos
pnpm run lint:photos
pnpm run storybook:photos        # Storybook on port 6007
pnpm run build-storybook:photos  # static build (storybook-static/; delete it after)
pnpm run test:e2e:gate:photos e2e/<file>.spec.ts   # your e2e run: WebGPU, and WebGL for rendering specs (below)
pnpm run test:e2e:gate:photos --last-failed        # only what failed in the last gate run
pnpm run test:e2e:photos    # the full suite on WebGPU: the nightly's, not yours
PHOTONAMOUS_RENDERER=webgl pnpm run test:e2e:photos   # the full suite on WebGL
PHOTONAMOUS_BROWSER=firefox pnpm run test:e2e:photos  # in Playwright's Firefox (or webkit); both run WebGL
pnpm run test:e2e:prod:photos site.spec.ts   # against photonamous.com: was it failing already? (docs/photonamous-setup.md, section 5)

# The production build, as photonamous.com serves it (spec 6.3)
pnpm run build:photos       # apps/photonamous/dist; the engine must be built first
pnpm run serve:photos       # that dist/ the way Cloudflare Pages serves it (_redirects, _headers), port 4180
pnpm run test:e2e:site      # builds, runs site.spec.ts and offline.spec.ts against it (playwright.site.config.ts), cleans up

# The start screen's video, recorded from the app: docs/photonamous-demo-reel.md has the whole recipe
REEL_PHOTOS=<library folder> REEL_HERO=<DSCF8078.RAF> pnpm --filter photonamous exec playwright test -c e2e/demo-reel.config.ts

# The link preview, public/og-image.jpg, made from the app (docs/photonamous-setup.md, section 3)
OG_RAW=<DSCF8078.RAF> pnpm --filter photonamous exec playwright test -c e2e/og-image.config.ts
```

**E2E while you work.** Run the gate, `pnpm run test:e2e:gate:photos`,
with the spec files your change can affect, named exactly, or with none
for the selector's choice from your diff. It runs every spec on WebGPU,
and the specs whose result depends on the renderer (the `rendering` and
`renderer` sets in `scripts/e2e-map.mjs`) on WebGL as well: the other
specs have behaved the same on both. `--both-renderers` is for a change to
a renderer itself. The gate leaves out the `@measure` specs (edit-speed,
edit-lens-cost, edit-render-budget, edit-texture-memory) and the
`@expensive` ones (raw-parity, export-tiles): never add them "to be safe";
name one with `--include-expensive` when your change is to what it
checks. `test:e2e:photos` is the full suite, run every night by a
dedicated instance; an agent working on a change does not run it. The
root `CLAUDE.md`, "Checks", has the rest of the rules.

The service worker (`src/sw/`, emitted as `/sw.js` by
`scripts/vite-plugin-service-worker.ts`) runs only in production builds.
It precaches the app shell and never handles Google hosts or Drive content.

Photonamous is served at `/` on its own origin, photonamous.com, by its own
Cloudflare Pages project; Lopsy is on lopsy.art, and the two talk only
through handoff messages. Pages serves `public/_redirects` and
`public/_headers` as written. The Content-Security-Policy is there: a new
Google host or script source goes in `public/_headers`, and
`test:e2e:site` fails on any CSP violation. Production deploys
Photonamous, and Lopsy hands off to it, only when the repository variable
`DEPLOY_PHOTONAMOUS` is `true` (`.github/workflows/deploy.yml`, setup
guide §4).

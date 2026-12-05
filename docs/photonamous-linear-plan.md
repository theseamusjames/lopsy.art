# Photonamous: linear editing, correct colour and HDR

Goal: make Photonamous edit a photo the way a serious RAW editor does.
The photo stays in linear light, in a wide colour space, with nothing
clipped, until the last step turns it into what a screen or a file
needs. The screen shows it through WebGPU, in HDR where the display has
it. Exports carry the right colours and the right labels, HDR included.

Photonamous has not launched, so this plan changes how every edit
renders and keeps no old look.

This plan follows `docs/photonamous-spec.md` section 6.10, which already
describes the pipeline to arrive at. What exists today is listed in
`engine/src/develop/mod.rs` under "Deviations from spec 6.10". The plan
is the route from one to the other, in pieces that each leave the app
working.

Status: built from 2026-11-24. Written 2026-11-24; decisions 1, 2 and 6
were answered the same day and are recorded in section 5. What was done,
decided and left is logged as the work went, in section 8 and in the
sections after it (the universal RAW path, tiles, Canon and Nikon); each
has a "Not done" list. When the 8-bit chain may be deleted is in
section 12. The three-channel gain map is section 13.

| Phase | What | State |
|---|---|---|
| 0 | Fix what is wrong today, and build the test bed | Done; the golden renders do not run in CI |
| 1 | WebGPU by default, and the status bar | Done |
| 2 | The working space and the output step | Done |
| 3 | Tone in linear light, and masks with it | Done |
| 4 | Highlight reconstruction | Done |
| 5 | Local contrast in linear light | Done |
| 6 | Camera colour | In part: see sections 8 and 9 |
| 7 | HDR on screen and in files | Done but AVIF and 10-bit PQ (section 8) |

Phases 0 and 1 depend on nothing and can start at once, side by side.
Phase 2 is the spine: 3, 4, 5 and 7 need it.

**Workflow first, accuracy after.** The order of work is 0, 1, 2, 3, 4,
5, 7, and then 6. Phase 6 (measured camera colour) waits until the
editing workflow is right, although nothing technical stops it running
earlier.

**The best the browser offers, and less where it must.** Every display
and file feature in this plan is used where it exists and falls back
quietly where it does not: WebGPU then WebGL, HDR then Display P3 then
sRGB.

---

## 1. What "done" means

1. **Working space.** From the RAW step to the output step the image is
   linear Rec. 2020 (D65), 16-bit float, and nothing clamps it. This is
   the spec's working space.
2. **Tone works on linear light.** Exposure, Contrast, Highlights,
   Shadows, Whites and Blacks act before the image is rendered for a
   display, so Highlights can bring back what is above white.
3. **Highlights are rebuilt, not greyed.** A channel the sensor clipped
   is reconstructed from the ones that did not clip.
4. **One pipeline for every photo.** A JPEG, a PNG, a DNG and a Lopsy
   layer are brought into the same working space, so a slider means the
   same thing on all of them.
5. **The screen.** WebGPU when the browser has it, WebGL when it does
   not. On a display with HDR the canvas is 16-bit float and shows
   values brighter than white. The bottom status bar says which
   renderer and which display type are in use, as Lopsy's does.
6. **Files.** An export in Display P3 or Rec. 2020 holds pixels in that
   space and says so. An HDR export is at least 10 bits with a standard
   HDR label, in a form other software opens.
7. **It can be proved.** Every stage has a CPU reference the GPU is
   compared with, and a set of real RAW files is rendered and checked
   on every change.

Not in this plan: a new noise reduction algorithm (it keeps today's and
is revisited when there is a neural one), lens corrections, spot
removal, user camera profiles (DCP), and HDR editing in Lopsy.

---

## 2. Where we start

Read from the code on this branch. Each item names the file to look in.

### The pipeline

- **Only white balance and exposure are linear.** The RAW step
  (`engine/src/gpu/shaders/develop/raw_develop.wgsl`) applies white
  balance, the camera matrix, exposure, the profile's saturation and
  base curve, then encodes to sRGB. Every later stage works on that
  encoded image (`engine/src/develop/mod.rs`, stage table).
- **The working primaries are sRGB.** The camera matrix goes straight to
  linear sRGB (`engine/core/src/raf/mod.rs`, `cam_to_srgb`). Colours a
  camera recorded outside sRGB are gone at the second step.
- **Highlight data is thrown away at decode.** The RAF mosaic is
  clamped to 0..1 before white balance
  (`engine/core/src/raf/mod.rs`, `to_unit`), the white level is taken
  from the bit depth and not from the file, and no clip level is
  recorded. A clipped pixel ends up at a fixed, unequal ceiling per
  channel.
- **Anything brighter than white is flattened by the base curve.** Its
  lookup clamps luminance to 1 (`raw_develop.wgsl`, `curveLookup`).
- **The tone and colour pass clamps to 0..1.** Photonamous sends its
  tone sliders to the document's image adjustments, which always clip
  (`engine/src/document/compositor.rs`, `apply_image_adjustments`,
  `OverWhite::Clipped`). That shader is Lopsy's
  (`engine/src/gpu/shaders/filters/adjustments.wgsl`) and is written for
  0..1 throughout.
- **Curves are 8-bit.** A curve is a 256-entry table of 8-bit values,
  built at `i/255` and read at `i/256`
  (`apps/photonamous/src/engine/curves.ts`, `adjustments.wgsl`).
- **DNG never reaches the RAW step.** Its decoder bakes white balance,
  the matrix, the tone curve, gamma and auto-levels into the layer
  (`engine/core/src/dng/mod.rs`), so a DNG is edited as a JPEG is.
- **Masks.** A mask's Exposure and Temperature are done in linear light,
  but on the already-rendered image, and with different strengths from
  the photo's own (`engine/core/src/areas.rs`).

### Camera colour

- **One matrix per sensor generation**, in a table in the engine, for
  one light source, with no adaptation between white points
  (`color_matrix_for_model`, `engine/core/src/dng/color.rs`).
- **Kelvin is a readout only.** It is a line fitted through the camera's
  whites for illuminants A and D65, which the RAF carries
  (`engine/core/src/raf/wb_presets.rs`); the matrix does not follow
  white balance.
- **A two-illuminant profile reader exists and is unused**
  (`engine/core/src/raf/dcp.rs`).
- **Bayer RAF files are always read as RGGB**, whatever the file says,
  and per-site black levels are averaged into one.

### The screen

- **WebGL only, 8-bit, sRGB.** Photonamous imports only the WebGL build
  of the engine (`apps/photonamous/vite.config.ts`) and never sets the
  canvas colour space.
- **Six things stop it running on the WebGPU build today:**
  1. `createEngine` is not awaited (`develop-engine.ts`); on WebGPU it
     returns a promise.
  2. The pixel readout (`sampleAt`) is synchronous; on WebGPU a read
     answers later, so it is always empty.
  3. The histogram read is not awaited, so the histogram never fills and
     Auto tone does nothing.
  4. Lopsy's build plugin that chooses a renderer matches only Lopsy's
     own import (`apps/lopsy-web/scripts/vite-plugin-renderer.ts`).
  5. Nothing would show brighter than white even on an HDR canvas,
     because of the clamp above.
  6. CI caches and passes on only the WebGL package
     (`.github/workflows/pr.yml`).
- Smaller: previews and exports are grabbed from a WebGL context and
  would fall back to a slow full-size PNG read on WebGPU; nothing
  handles a lost GPU device; the RAF workers always load the WebGL
  wasm.

### Files

- **A "Display P3" export is sRGB pixels with a P3 label.** The export
  only chooses which profile to embed
  (`engine/src/document/compositor.rs`, `export_png_16`,
  `export_tiff_16`); nothing converts the pixels. This is wrong today,
  whatever else changes.
- **Rec. 2020 has no profile.** `build_icc_profile` returns the sRGB one
  for it (`engine/core/src/export.rs`). The app hides the choice.
- **The sRGB profile we write uses a plain 2.2 gamma**, not the sRGB
  curve.
- **Every read from the GPU clamps to 0..1**, so no export can hold a
  value brighter than white. The 16-bit exports carry half-float
  precision, about 11 bits a stop.

### Versions and tests

- **The pipeline version is saved** (section 8, Done): each version
  records `recipe.pipeline` when it is made and each preview the
  pipeline that rendered it; versions and previews from before read as 1
  (`packages/photos-core/src/library/pipeline.ts`). There is only
  version 1, so no edit is migrated yet.
- **No golden images.** The browser tests compare means and channel
  differences. In the engine, only the RAW step, colour by hue and the
  mask layer are compared with their CPU references on the GPU; noise
  reduction, local contrast, sharpening, the built-in mask adjustments
  and Finish are only checked for "changes something, and clears back".
  The corpus of real files the spec asks for (section 10) does not
  exist.
- **Two engine GPU tests fail on a machine with no screen**
  (`screen_only_views_never_reach_exports`,
  `the_develop_histogram_counts_the_displayed_pixels`), and take the
  rest down with them through a shared error log.

### Browsers, as of November 2026

Chrome and Edge 158, Safari 27.2, Firefox 160. Sources are in the
research notes of the session that wrote this plan; the points that
matter:

- **HDR on screen means WebGPU.** A WebGPU canvas configured as
  `rgba16float` with `toneMapping: { mode: 'extended' }` shows values
  above 1.0 brighter than white. Chrome and Edge have shipped it since
  129. Safari says it has since 26, on macOS 26 and iOS 26, but a
  WebKit bug report says macOS did not actually display it; this needs
  checking on a real display. Firefox has no HDR for canvases or
  images.
- **WebGL cannot show HDR in any browser.** It can show Display P3 in
  all three.
- **WebGPU is on by default** in Chrome and Edge, in Safari on OS 26 and
  later, and in Firefox on Windows and Apple-silicon Macs. Not in
  Firefox on Linux, Android or Intel Macs.
- **A page cannot ask how bright the display can go.** There is only
  `(dynamic-range: high)`, a yes or no. 1.0 is the display's own white.
- **No browser can encode an HDR image.** A canvas writes PNG, JPEG and
  WebP only. Every HDR file format needs our own writer or a WASM
  encoder.
- **HDR files other software opens:** a JPEG with a gain map opens
  everywhere (as an ordinary photo where HDR is not supported, in HDR in
  Chrome, Edge and Safari 26). AVIF in 10-bit PQ shows in HDR in
  Chrome, Edge and Safari 26. A 16-bit PNG with a `cICP` chunk is read
  by all three for colour; HDR display is confirmed in Safari 26 only.
- **Untagged images are not sRGB everywhere.** Firefox does not colour
  manage them on every platform, so every export must be tagged.

---

## 3. The pipeline to arrive at

The spec's table (6.10), with what this plan leaves out removed. "Scene"
means linear light with no upper limit, where 0.18 is middle grey.
"Rendered" means after the tone step: still linear, still float, but
shaped for viewing, where 1.0 is white and anything above it is HDR
headroom.

| # | Stage | Works on |
|---|---|---|
| 1 | Decode: black and white levels from the file, no clamping, clip levels recorded | sensor |
| 2 | Demosaic at the as-shot white balance | camera RGB |
| 3 | White balance correction, highlight reconstruction | camera RGB |
| 4 | Camera profile | to linear Rec. 2020, scene |
| 5 | Noise reduction (today's, wrapped: see Phase 5) | scene |
| 6 | Exposure, haze | scene |
| 7 | Masks' own Exposure, Temperature, Tint | scene |
| 8 | Tone: the profile's curve, Contrast, Highlights, Shadows, Whites, Blacks; masks' own Contrast, Highlights, Shadows | scene to rendered |
| 9 | Local contrast | rendered |
| 10 | Colour: Vibrance, Saturation, Color by hue, Color grading | rendered, in OkLab |
| 11 | Curves | rendered, through a display-like encoding |
| 12 | Each mask's layer (its further adjustments) | rendered |
| 13 | Sharpening | rendered, luminance |
| 14 | Finish: vignette, grain | rendered |
| 15 | Output: gamut mapping, HDR or SDR roll-off, transfer curve, dither | to the screen's or the file's space |

Decisions built into this table:

- **Photonamous gets its own tone and colour stages.** Lopsy's
  adjustment shader assumes 0..1 and Lopsy's own files depend on it
  rendering exactly as it does. It is not touched. The two apps'
  Exposure and Contrast will be different maths; they already are for a
  RAW file.
- **Lopsy's RAF import is untouched.** It uses the engine's baked decode
  (`render_rgb`), which a test holds to its current output. The new
  decode is a separate path, as the linear one is today.
- **One image, two ways out.** The edit produces one rendered image.
  The output step is what differs: for an ordinary screen or file it
  rolls highlights off to white; for HDR it lets them run up to a
  headroom. HDR is therefore a way of viewing and exporting, not a
  second edit (decision 1 below).
- **A photo that is not RAW is brought in as scene data**: decoded from
  sRGB or P3 to linear Rec. 2020. With no edits it must come out within
  1/255 of how it went in, which a test already checks
  (`e2e/grade-alpha.spec.ts`).
- **The engine needs float render targets.** On a GPU without them the
  WebGL pool is 8-bit and linear data bands. Today the app quietly uses
  a baked look there. That stays as the fallback and the status bar
  says so.

---

## 4. The phases

Each phase lists what changes, what it depends on, and how we know it is
done. Sizes are relative: S is a day or two of work, M about a week, L
more.

### Phase 0. Fix what is wrong today, and build the test bed (M)

Depends on nothing. Worth doing even if nothing else in this plan
happened.

1. **Display P3 exports convert the pixels.** Until Phase 2 the
   conversion is from sRGB (`SRGB_TO_P3_MATRIX` exists in
   `engine/core/src/color.rs` and is unused); after it, the output step
   does it.
2. **Profiles.** The sRGB profile gets the real sRGB curve. Rec. 2020
   gets a real profile, and the export dialog offers it for 16-bit
   formats, as the spec says. Compact public-domain profiles keep them
   small.
3. **Every export is tagged**, sRGB included. PNG gets `cICP` beside
   `iCCP` for P3 and Rec. 2020.
4. **The pipeline version stays 1 and is not tracked yet.** Nothing is
   launched and no existing edit is supported, so the new pipeline is
   version 1 and the old maths is deleted as it is replaced. Before the
   site launches, and not before, every version must write its
   `pipeline` field and every preview must record the version it was
   rendered with: that is the day versions start to matter. It is
   listed under "Before launch" at the end of this section.
5. **A corpus and golden renders.** A folder of real RAF files (from
   `theseamusjames/sample-raf-images`) times a set of recipes, rendered
   by the command-line host (`engine/hosts/cli`) and compared with
   stored results within a tolerance. A change that moves them fails
   unless the pipeline version moved too. This is the spec's section
   10.
6. **GPU against CPU for every stage.** Add the missing comparisons:
   noise reduction, local contrast, sharpening, the built-in mask
   adjustments, Finish.
7. **The two screen-less test failures are fixed**, and one test's
   error no longer fails the others.
8. **Decode fixes that are plain bugs:** the Bayer pattern is read from
   the file; black level is per site; DNG uses every black level value.

Done when: a P3 export of a saturated test image measures as P3; the
golden suite runs in CI; `npm run wasm:test:wgpu` passes with no
skipped tests on a machine without a screen.

Before launch, whenever that is: save the pipeline version with every
edit and every preview (item 4), so that the first change to rendering
after launch can be told apart from the edits made before it.

### Phase 1. WebGPU by default, and the status bar (M)

Depends on nothing. No change to how a photo renders.

1. **Choosing a renderer.** Move Lopsy's selector (the build plugin,
   `renderer-choice.ts`, `renderer-selector.ts`) to where both apps can
   use it, and make it take the importing app as a setting. Photonamous
   asks for WebGPU first: `navigator.gpu`, then a real adapter request.
   No adapter means WebGL in the same page load. A device that fails to
   start means WebGL on the next load, as in Lopsy. A `?renderer=`
   query overrides either, for tests and for support.
2. **Make the app correct on WebGPU.**
   - Await `createEngine`.
   - The pixel readout becomes asynchronous, and reads with the screen
     overlays off.
   - The histogram read is awaited; Auto tone works again.
   - Reads are queued in turn, as Lopsy's `asyncReadback` does.
   - Previews and exports stop depending on a WebGL context: the engine
     resizes and the app encodes from a read.
   - A lost GPU device rebuilds the engine and reloads the photo.
   - The RAF workers load the wasm that matches the page, so one build
     is downloaded, not two.
3. **The status bar.** A presentational `StatusBar` (items, dividers,
   the 24 px bar and its styles) moves to `packages/ui`; Lopsy's keeps
   its contents and uses it. Photonamous gets one along the bottom of
   the window, in the library and the Edit view alike. At the right, as
   in Lopsy: the renderer (WebGPU or WebGL) and the display type (sRGB,
   Display P3, with HDR after it when the canvas is HDR). At the left:
   decision 7.
4. **Display type is detected honestly.** `(color-gamut: p3)` and
   `(dynamic-range: high)`, watched for changes so moving the window to
   another display updates it. Lopsy today only checks that the browser
   accepts a P3 canvas, not that the display has the gamut.
5. **Tests on both renderers.** The Playwright configs take a renderer
   setting and the WebGPU flags; the suite runs on each. CI builds,
   caches and passes on both packages.

The canvas stays sRGB in this phase. Labelling it P3 before Phase 2
would show sRGB numbers as P3, the same mistake the exports make.

Done when: the whole browser suite passes on WebGPU and on WebGL; the
status bar reads "WebGPU" or "WebGL" correctly in each; a browser with
no WebGPU opens the app with no error.

### Phase 2. The working space and the output step (L)

Depends on Phase 0 (version, golden renders). This is the change
everything else stands on, and it is done so that the picture barely
moves: the stages keep their maths and only the ends change.

1. **The RAW step stops at scene data.** It applies white balance, the
   camera matrix (now to linear Rec. 2020) and exposure, and nothing
   else. The profile's saturation and base curve move out of it.
2. **A tone step**, for now holding only the profile's curve and
   saturation, takes scene data to rendered data. The curve's table is
   extended so luminance above 1 rolls off along a shoulder and is not
   clamped.
3. **An output step** at the end of the chain converts rendered linear
   Rec. 2020 to the target: gamut mapping that compresses out-of-range
   colour smoothly, the transfer curve, and dither for 8-bit targets.
   The live frame uses it for the canvas; every export uses it for its
   file. P3 and Rec. 2020 exports now come straight from the working
   space.
4. **The stages in between run in a display encoding for now.** Each
   one that still assumes encoded values is wrapped: encode, run,
   decode. This keeps noise reduction, local contrast, Lopsy's
   adjustment pass, colour by hue, masks, sharpening and Finish exactly
   as they are while the ends change. Later phases remove the wrappers
   one stage at a time.
5. **Other photos enter the same way.** JPEG, PNG, WebP and Lopsy
   layers are decoded to linear Rec. 2020 on load, with an identity
   profile.
6. **The canvas is Display P3** where the display has it, on both
   renderers.
7. **The histogram, clipping warnings, pixel readout and Auto tone**
   read the image after the output step, as an ordinary screen would
   show it, so their numbers mean what they do today.
8. **Reads from the GPU can be unclamped float**, for the HDR exports in
   Phase 7.

Done when: the golden renders move by no more than a small, stated
tolerance for sRGB output; a saturated RAW colour that clipped in sRGB
now survives into a P3 export; an unedited JPEG round-trips within
1/255.

### Phase 3. Tone in linear light, and masks with it (L)

Depends on Phase 2. This is where the picture changes. The pipeline
version stays 1: see Phase 0, item 4.

1. **New tone maths**, with a CPU reference in `engine/core` and a
   shader of its own:
   - Exposure is already linear.
   - Contrast pivots on middle grey, in stops, so it does not shift
     colour.
   - Highlights and Shadows act on ranges of scene luminance measured
     in stops. The first version is a smooth curve per range, which
     cannot make halos. The spec's edge-aware version is a later
     refinement.
   - Whites and Blacks set the two ends of the scene range that the
     profile's curve maps to white and black.
   - Colour is preserved by scaling all three channels together.
2. **Highlights recovers.** Because nothing clamps before this stage,
   pulling Highlights down brings back whatever the file holds above
   white.
3. **Lopsy's adjustment pass leaves the chain.** Vibrance and Saturation
   move to the colour stage beside Color by hue (OkLab). Color grading
   gets a version on rendered linear data. Curves get their own stage:
   a 4096-entry float table read the way the base curve is, through a
   display-like encoding so a curve still feels as it does now.
4. **Masks.** A mask's Exposure, Temperature and Tint move to scene data
   (stage 7), with the same strengths as the photo's own. Its Contrast,
   Highlights and Shadows use the new tone maths. A mask's layer (its
   further adjustments) uses the new stages too.
5. **Auto tone** is rewritten on linear statistics.
6. **The wrappers from Phase 2 come off** the stages that have moved.
7. **Tests.** The golden renders are re-made. The browser tests that
   pin a number are re-based: the list is in section 6.

Done when: a RAW file with blown-looking sky shows detail when
Highlights is pulled down, in the preview and in the export; the
tone stage matches its CPU reference on the GPU; the whole suite passes
on both renderers.

### Phase 4. Highlight reconstruction (M)

Depends on Phase 2. Can run beside Phase 3.

1. **Decode keeps everything.** No clamp at white. The white level is
   read from the file where it has one. The level at which each channel
   clips, after white balance, is recorded with the photo.
2. **Reconstruction in camera RGB**, before the camera profile, from a
   published method. The recommendation is the "opposed" inpainting
   darktable uses by default: cheap, and good on the common case of one
   or two clipped channels. It is implemented from the method's
   description, not from darktable's code, which is GPL and cannot be
   copied into this repository (decision 5).
3. **The grey-out goes.** The RAW step's highlight desaturation is
   removed; reconstruction and the tone curve's shoulder do its job.
4. **The white balance picker and Auto white balance** stop treating
   reconstructed pixels as measurements.

Done when: a file with a clipped channel in a coloured highlight (a
sunset, a lamp) keeps its hue into the highlight where today it turns
grey or magenta; the reference and the shader agree.

### Phase 5. Local contrast in linear light (M)

Depends on Phase 3.

1. **Large and Small details** act on luminance in stops, after tone,
   with blurs made from the image at that point. This is also what a
   mask's local contrast needs, so the mask and the photo share it.
2. **Haze** moves to scene data (stage 6), where its dark-channel
   estimate means what it claims.
3. **GPU against CPU** for both, which does not exist today.
4. **Noise reduction keeps today's algorithm.** It stays wrapped in a
   display encoding at stage 5, so it behaves as it does now, and moves
   earlier in the chain where the spec puts it. Replacing it is for
   later.

Done when: Large details at +50 on a sky gradient makes no halo around
a dark horizon that today's does; references agree.

### Phase 6. Camera colour (L)

Depends on Phase 2. Done last, by decision: the workflow comes before
measured accuracy. Until then the photo is rendered with the one
daylight matrix per sensor generation the engine has now, converted to
the wider working space.

1. **Two light sources per camera.** The camera profile blends two
   calibration matrices by the white balance, adapts the white point
   (Bradford) and goes to Rec. 2020: the method the DNG specification
   describes. The reader for it exists in `raf/dcp.rs`.
2. **Kelvin becomes real.** Temperature and Tint are the scene's, in
   kelvin, and the profile follows them.
3. **Baseline exposure per camera** replaces the constant 1.3.
4. **DNG joins the pipeline.** Its decode is split as RAF's is: linear
   camera RGB out, its own matrices and baseline exposure as data, and
   the same stages after. A DNG stops being edited as a JPEG.
5. **Measured, not judged by eye.** A ColorChecker shot under daylight
   and tungsten is rendered with a neutral profile and compared with
   the chart's published values. This needs the files (decision 6) and
   the data (decision 4).

Done when: the chart's patches are within a stated error under both
lights; changing Temperature by 1000 K matches a reference raw
converter's change to within a stated tolerance.

### Phase 7. HDR on screen and in files (L)

Depends on Phases 1, 2 and 3.

1. **The canvas is HDR** on WebGPU when the display reports high dynamic
   range: `rgba16float`, extended tone mapping, Display P3. The output
   step lets highlights run above white up to a headroom. On WebGL, and
   on a display without HDR, it rolls them off to white as before.
2. **Headroom.** A page cannot learn the display's, so the output step
   renders to a fixed headroom and the browser limits what the display
   cannot show. The starting value is decision 8.
3. **Seeing both.** A control beside the display type in the status bar
   switches the view between HDR and how an ordinary screen will show
   the photo, since most people who receive it will see that.
4. **The histogram** grows a region to the right of white for the HDR
   range, and the highlight warning marks what clips at the headroom,
   not at white.
5. **HDR exports**, in this order:
   1. **16-bit PNG with `cICP`** for BT.2100 PQ, with the mastering and
      light-level chunks. Our PNG writer already exists; this adds
      chunks and a transfer curve. It is the 10-bit-or-better file.
   2. **JPEG with a gain map** (ISO 21496-1, with the Ultra HDR
      metadata Android reads). It is an ordinary JPEG everywhere and
      HDR where supported, which makes it the one to send to people.
      Whether we write the container ourselves from two browser-encoded
      JPEGs or bring in an encoder is decision 3.
   3. **AVIF, 10-bit PQ.** Needs an encoder the browser does not have
      (decision 3).
6. **The export dialog** gains an HDR choice with those formats, and
   says which programs open each.

Done when: on an HDR display in Chrome, a specular highlight in a RAW
file is visibly brighter than the page's white, and the status bar says
HDR; the PQ PNG opens in HDR in Safari 26 and in Lightroom; the
gain-map JPEG shows as an ordinary photo in Firefox and in HDR in
Chrome.

---

## 5. Decisions needed

Each has a recommendation. None blocks Phases 0 and 1.

1. **Is HDR a way of viewing and exporting one edit, or a second edit?**
   **Decided: one edit, two ways out**, with the view switch in Phase
   7. A per-photo SDR adjustment can be added later if the roll-off
   alone is not enough.
2. **Old edits. Decided: not supported.** The new pipeline replaces the
   old one and the old maths is deleted. The version number stays 1 and
   is tracked for real from launch (Phase 0, item 4). The spec's rule
   (keep every released version's code, offer "update to the latest")
   starts then.
3. **Encoders.** The repository's rule is few dependencies. Recommended:
   write the PQ PNG and the gain-map JPEG container ourselves, and
   decide on AVIF (libavif, BSD) only once those two are in use.
4. **Where the two-illuminant camera data comes from.** The values in
   Adobe's DNG profiles are measurements, but how they may be copied
   and credited needs your decision. RawTherapee and darktable carry
   their own tables under GPL. This decides how much of Phase 6 is
   possible.
5. **Highlight reconstruction method.** Recommended: "opposed"
   inpainting, written from its description.
6. **Files and hardware only you have.** A ColorChecker shot in RAF
   under daylight and tungsten; and someone looking at an HDR display
   in Safari on macOS, where the reports conflict. **Decided: later.**
   The chart is needed for Phase 6 only, which is last.
7. **What the status bar shows at the left.** Lopsy shows zoom, cursor
   and size. Recommended for Photonamous: in the Edit view, the photo's
   pixel size and the working size; in the library, the count of
   photos shown and selected.
8. **Starting HDR headroom.** Recommended: two stops (4 times white),
   which most HDR laptops and phones reach, adjustable in Settings.
9. **A GPU with no float render targets.** Recommended: keep today's
   baked fallback, and say "8-bit" in the status bar.

---

## 6. What will have to be re-based

Tests that hold a rendered number and will move when the maths does.
They are re-based in the phase that moves them, not before.

- Engine: `engine/core/tests/raf_develop.rs` (the linear path must match
  the baked one: this stays true for Lopsy's path and is dropped for
  Photonamous's in Phase 3); `engine/tests/render.rs` (RAW step
  tolerance; area layer); `engine/core/src/raf/develop.rs` unit tests
  (0.18 encodes to 0.4613).
- Photonamous browser tests: `edit-raf.spec.ts` (exposure and white
  balance deltas), `white-balance-raf.spec.ts` (as-shot about 4970 K:
  changes in Phase 6), `white-balance.spec.ts`, `edit-view.spec.ts`,
  `edit-areas.spec.ts` (pixel readout of a flat colour within 8),
  `edit-finish.spec.ts`, `edit-clipping.spec.ts`,
  `export-tiff.spec.ts`.
- Must not move: `grade-alpha.spec.ts` (an unedited photo returns
  within 1/255), and every Lopsy test.
- Unit tests: `raw-develop.test.ts`, `recipe-to-adjustments.test.ts`.
  `recipe.test.ts` pins the default recipe's hash, which does not
  change while the version stays 1.

---

## 7. Risks

- **Speed.** More passes, all in float. Each phase measures a frame at
  working size and a full-size export against today's, on WebGL and
  WebGPU. A mask's layer already costs a pass per mask.
- **Half-float precision.** About 11 bits within each stop. That is
  enough for linear data, but a long chain of copies can accumulate
  error; the golden renders catch drift.
- **Safari's HDR canvas** may not light up on macOS. The plan does not
  depend on it: Safari falls back to Display P3 SDR and still gets
  correct colour and HDR files.
- **Firefox** shows no HDR at all and has gaps in WebGPU. It gets the
  WebGL path and correct, tagged SDR.
- **The size of Phase 2.** It touches both ends of every path. The
  wrappers exist so it can land without changing any stage's maths, and
  be checked against the golden renders before anything creative
  changes.
- **Two tone systems in one engine.** Lopsy's and Photonamous's sliders
  with the same names will differ. That is deliberate; the engine's
  develop notes must say so.

---

## 8. Progress, and decisions taken while building

Kept as the work goes. "Decided" means a choice made without asking, for
Seamus to review; each says what was chosen and what the other course
was.

### Done

- **Saving the pipeline version** (Phase 0, item 4, the "Before launch"
  note): every new version writes `recipe.pipeline` once in the op that
  creates it and every preview reference records the pipeline that
  rendered it (both read as 1 when missing); a preview from another
  pipeline is re-rendered as a stale one is, and a version from a newer
  pipeline than the build's is never written and does not open in the
  Edit view (`packages/photos-core/src/library/pipeline.ts`).
- **Phase 0, items 5 to 7** (the test bed): golden renders of the eight
  sample RAF files times four sets of settings
  (`engine/tests/golden.rs`, fingerprints in `engine/tests/golden/`);
  every develop stage compared with its CPU reference on the GPU; the
  two screen-less failures fixed.

- **Phase 0, items 1 to 3 and 8**: files tagged P3 or Rec. 2020 hold
  pixels in that space; real sRGB (v4, piecewise curve) and Rec. 2020
  profiles; `cICP` in PNG; black levels per colour site; the Bayer
  pattern read from the file.
- **Phase 2, engine**: the linear Rec. 2020 working space
  (`setDevelopWorkingSpace`), the tone step, the input step for photos
  that are not RAW, the display-encoded block for the stages that have
  not moved, the output step, statistics on an sRGB rendering, and the
  float read (`readRenderedF32`).
- **Phase 7, item 5 (the encoders only)**: 16-bit PQ PNG
  (`encodePqPng`), gain maps (`computeGainMap`) and the gain-map JPEG
  container (`assembleGainMapJpeg`) in `lopsy-core`. Not yet wired to
  the export dialog.

- **Phase 1, items 1, 2 and 5**: WebGPU by default with WebGL in the
  same page load when no adapter is offered or the wgpu engine fails
  to start; every read awaited; lost-device recovery; one wasm
  downloaded, not two; the browser suite runs on either renderer
  (`PHOTONAMOUS_RENDERER=webgl` for WebGL).
- **Phase 3, engine**: tone on scene data in stops
  (`engine/core/src/scene_tone.rs`), colour in OkLab, Color by hue,
  colour grading and curves on linear data in one look pass, masks on
  the new maths, Auto tone from scene statistics.

- **Phase 4**: the linear decode keeps values above white and below
  black, records each channel's clip level, and reconstructs clipped
  channels on the mosaic before the demosaic
  (`engine/core/src/raw/highlights.rs`); the grey-out is gone from the
  working-space path; white-balance measurements skip clipped pixels.
  Before/after pictures: `samples/linear-pipeline-review/highlight-reconstruction/`
  (git-ignored).
- **Phase 5**: Large and Small details on log luminance after tone
  (`engine/core/src/linear_detail.rs`), haze on scene data, noise
  reduction moved before tone. On the plan's test (a 4.6-stop horizon
  at +50) the halo fell from 0.41 stops to 0.08.
- **Phases 3 to 5, app**: Photonamous sends the recipe to the new stages
  (`apps/photonamous/src/engine/develop-stages.ts`: `setDevelopTone`,
  `setDevelopLook`, `setDevelopCurves` as 4096-entry float tables, the
  masks' `setDevelopAreaLook` and `setDevelopAreaCurves`), Auto tone from
  scene statistics, `clipLevels` kept through to `setRawDevelop` and the
  RAF worker's white balance; the 8-bit fallback keeps the old calls on a
  path of its own. New browser tests in `e2e/linear-tone.spec.ts`
  (Highlights −100 on `DSCF8005.RAF` brings its bright window below white).
- **Phase 7, engine**: HDR targets for the output step, the live frame
  in HDR with a headroom (`setDevelopHdr`, `screenIsHdr`), float reads
  for HDR files (`readHdrOutputF32`) and a histogram of the HDR
  rendering.
- **Phase 7, app**: the Edit view asks for an HDR canvas on WebGPU when
  the display reports high dynamic range; the status bar says HDR and
  has a switch to the ordinary-screen view; the histogram draws the HDR
  rendering with white marked; the export dialog offers "HDR JPEG (gain
  map)" and "HDR PNG (16-bit, PQ)". Files to try on an HDR display:
  `samples/linear-pipeline-review/hdr-files/`.

- **Phase 6, the part that needs no camera data (engine only)**: the
  DNG specification's colour method with two illuminants
  (`engine/core/src/dng/camera_color.rs`), colour temperature and tint
  (`engine/core/src/cct.rs`), and a linear decode so a DNG can be
  developed as a RAW photo (`dngPrepare`, `dngRenderLinearBand`,
  `dngDevelopDefaults`, `dngWhiteBalance`, `dngWhiteBalanceKelvin`).
  **The app does not use it yet**: a DNG is still edited as today.
  Comparison pictures: `samples/linear-pipeline-review/dng/`. (The app
  uses it since, through the format-neutral `raw…` exports of section 9;
  these `dng…` exports were deleted on 2 December.)

### Decided

1. **The work that was uncommitted when the run began was committed
   first**, as eleven local commits, so each later step has a clean
   base. Nothing is pushed.
2. **A headless engine presents nothing** (rather than being given a
   nominal screen). The histogram and the screen-only views read the
   composite texture, which is what the two failing tests needed.
3. **The golden harness drives the engine crate directly**, not the
   command-line host the plan named: the same code path with less
   plumbing. Its tolerance is 256 of 65535 a cell; that figure is
   reasoned for other GPUs, measured only on this machine's.
4. **Rec. 2020 files use the BT.709/BT.2020 curve** (not gamma 2.4),
   declared exactly by a parametric ICC curve and by `cICP` transfer 1.
5. **Display P3's profile keeps its existing bytes**, and Lopsy's sRGB
   PSD keeps the old gamma-2.2 profile, so no Lopsy export changes. The
   one visible change to Lopsy: its Display P3 16-bit PNG gains a
   `cICP` chunk describing the same space as its profile.
6. **An sRGB PNG carries the `sRGB` chunk only** (no `iCCP` beside it,
   which PNG forbids, and no `cICP`).
7. **A Bayer RAF's pattern is read from the file but is unverified**:
   every sample is X-Trans. A file without the tag decodes as before.
8. **Phase 2 moved some pixels a long way, on purpose.** Typical cells
   of the golden renders moved by under 256 of 65535, but the worst
   moved by up to 12,000: colours above white or outside sRGB, which
   the old chain clipped channel by channel (turning an orange drink
   yellow, banding a sky cyan) and the new one rolls off keeping hue.
   The plan asked that the picture "barely move"; it holds for
   everything except those colours. **Worth a look by eye.**
9. **Gamut compression starts at 95% of the way to the edge** (ACES
   uses about 80%, which visibly paled saturated photos here). Colours
   inside that are untouched.
10. **The SDR roll-off is a hard knee at white** (knee = peak = 1), so
    nothing below white moves. HDR output will set a knee below the
    headroom.
11. **Dither on 8-bit exports only for RAW photos**, one value per
    pixel for all three channels, fixed per position. An 8-bit photo
    passed through unedited is not noised.
12. **The histogram, pixel readout and Auto tone read an sRGB
    rendering** whatever the display, so an edit made with Auto does
    not depend on the screen. The clipping warning marks what the
    screen shows.
13. **HDR PNG carries no ICC fallback** (no small standard profile
    describes PQ). Its mastering luminance is the picture's own peak.
14. **Gain maps are single-channel, on luminance, half size by
    default.** Luminance is exact; a saturated colour pushed far into
    HDR is up to about 10% low in its weaker channels. A three-channel
    map would fix that and can be added. (Superseded by decision 118,
    section 13.)
15. **The ISO 21496-1 byte layout and the MPF index were written from
    memory of the standards** (ISO's is paywalled). Apple's ImageIO
    reads every field back under the right name and rebuilds the HDR
    picture; Chrome and Android are untested. **Needs a person with an
    HDR display.**
16. **A wgpu engine that fails to start falls back to WebGL in the
    same page**, without a reload (the plan said next load, as Lopsy
    does). The tab remembers it in sessionStorage; the Privacy Policy
    says so.
17. **The renderer selector is shared by options on Lopsy's plugin**,
    not by a new workspace package (which would have meant an npm
    install). Photonamous reaches it through an alias into
    `lopsy-web`.
18. **The tone map is six knots in stops** (blacks −5.5, shadows −2.5,
    middle grey, highlights +1.5, white, white + 3) joined by a
    monotone cubic. Slider strengths are first guesses, named at the
    top of `scene_tone.rs`: Highlights −100 pulls white down 1.2 stops
    and three stops above white down 3.2; Shadows +100 lifts shadows
    1.2; Whites and Blacks move their ends by 1 to 2 stops; Contrast
    ±100 changes the slope by ×1.32 or ×0.76. **To be tuned by eye.**
19. **Temperature and Tint on a photo that is not RAW, and on a
    mask, now have the RAW step's strengths** (0.6 and 0.4 stops at
    ±100). Masks were weaker before (0.3 and 0.25).
20. **A mask's sliders add to the photo's own with no cap**; the tone
    map stays monotonic whatever the total.
21. **Vibrance at +100 doubles a grey-ish colour's chroma** and fades
    out by OkLab chroma 0.2; Saturation −100 is exactly grey.
22. **Color by hue no longer stops at the sRGB gamut edge**; the
    output step maps the gamut. This is most of why the golden set
    with colour edits moved (median cell 458 to 2191 of 65535).
23. **8-bit exports and Flatten now include tone and colour.** They
    used to skip Lopsy's adjustment pass; for Photonamous those
    adjustments are now part of the develop chain proper.
24. **Auto tone sets Exposure, Whites, Highlights, Blacks and
    Shadows, and leaves Contrast alone.** Pressing it twice converges.
25. **Highlight reconstruction runs once, on the CPU, in the decode**,
    not as a GPU stage: which samples clipped is fixed by the file,
    and the user's white balance is a gain applied afterwards. It works
    on the mosaic, so the demosaic never sees a false colour edge.
26. **The white level is still the bit depth's.** No tag recording it
    was found in the sample RAFs, and in every clipped sample the
    brightest value is exactly the 14-bit maximum.
27. **Values below black are kept negative**, so shadow noise averages
    to zero. The underexposed night sample got slightly darker
    shadows, which is the unbiased result.
28. **Reconstruction fades in from 90% to 98% of a channel's clip
    level** and never lowers a value. On one sample (DSCF7912) the
    step in brightness where it starts is about a quarter larger than
    the file's own. **Worth a look by eye.**
29. **Removing the grey-out moved bright colours a long way** (it
    acted on anything brighter than sRGB white, not only on clipped
    pixels): a pale speckled band in one sky became smooth blue.
30. **Local contrast is a Wiener/Lee filter in log space** (detail
    shrunk by the neighbourhood's variance) rather than a guided
    blur. +100 makes a radius's detail 2.5 times as large in stops;
    −100 removes it.
31. **Haze at +100 removes the whole veil**, with exposure pivoting on
    the veil plus middle grey, and never brightens a channel.
32. **Noise reduction's thresholds are divided by 1.25 for RAW
    photos**, measured on the samples so a given slider value removes
    about what it did after the tone curve.
33. **The HDR knee is at SDR white**, so the HDR and SDR views differ
    only above white (and for bright saturated colours the SDR view
    has to pale). At the default peak of 4, a rendered value of 4
    shows at 2.5 and 16 at 3.5.
34. **The headroom is a linear peak in units of SDR white** (4.0 is
    two stops), from 1 to 64.
35. **The HDR canvas is given extended-range sRGB-curve values** in
    sRGB or Display P3 primaries, which is what wgpu's WebGPU backend
    configures (`toneMapping: extended`). **Unverified in a browser
    on an HDR display.**
36. **The gain-map JPEG's base is sRGB** for now; a Display P3 base
    needs an 8-bit export with a colour space argument.
37. **Phase 6 was started only where it needs no camera data**: the
    DNG specification's two-illuminant method as engine code, and DNG
    files joining the RAW pipeline with their own matrices. RAF colour
    is untouched until the data source is decided.
38. **An independent review of the night's engine changes was run**,
    and its findings fixed: a gain-map export that failed on low-key
    photos, two overflows reachable only in the browser build, a
    texture leak, unchecked colour-grade values. It confirmed Lopsy's
    paths unchanged (its RAF import bit-identical on all eight
    samples), with the exceptions listed in decision 5.
39. **A Bayer RAF is RGGB again.** Reading the pattern from the file
    (decision 7) could not be checked against a real Bayer file, and a
    wrong phase would swap red and blue in both apps, so it was put
    back until a sample exists.
40. **Lopsy's test for its Display P3 PNG was updated** to expect the
    `cICP` chunk beside the profile (decision 5).
41. **DNG colour temperature uses Kim's Planckian-locus fit evaluated
    directly; tint is 3000 × Duv**, positive for greener light. Not
    yet matched to another raw converter's scale.
42. **A DNG's `ProfileGainTableMap` (Apple's local tone map) is not
    applied.** It was built from the specification and taken out
    again: it washed out one sample. Without it the dark-scene sample
    (+4.1 EV baseline exposure) blows its highlights. **Worth a look
    by eye** before DNGs are switched to this path.
43. **Not handled for DNG yet**: opcode lists (lens corrections),
    hue/saturation maps, the profile's tone curve, DefaultCrop,
    highlight reconstruction. Files the new path cannot take fall back
    to today's decode with a reason.
44. **HDR exports take the Size choices, smaller but never larger
    than the photo.** At the original size they are made as before. At
    a smaller size the engine's sized reads (`readHdrOutputF32Sized`,
    `compositeForExportSized`) reduce the rendered image on the GPU
    before the output step, so the PQ PNG and the gain map's SDR picture
    are the same picture at that size; neither read enlarges, so Don't
    enlarge is not offered for HDR and a smaller photo stays at its own
    size. The gain-map JPEG's base is still the ordinary sRGB JPEG
    export at that size, a canvas copy, since the engine has no encoder
    for an RGBA8 picture: measured against `compositeForExportSized` on
    DSCF8005 and DSCF7795, the mean difference is 0.75 and 0.95 8-bit
    steps at a 2000 px long edge and 0.52 and 0.64 at 3000 px (the same
    on WebGPU and WebGL), with isolated pixels at fine detail up to 119
    steps apart (0.1 to 2.5 % of values more than 4 steps apart). That
    is within the JPEG's own error on average; an engine encoder for the
    RGBA8 picture would make the base exactly the gain map's picture.
45. **The HDR switch is on by default and kept only for the session**
    (nothing stored). No keyboard shortcut.
46. **An HDR export is allowed for any photo**, including one with
    nothing above white: the file simply has no headroom.
47. **The gain-map JPEG's base is the ordinary sRGB JPEG export**, and
    one quality setting covers the base and the map.
48. **Auto tone moves Exposure by up to 4 EV a press**, and by 2 EV
    when the frame cannot be measured reliably, so a photo within four
    stops of the target converges in one press. The caps are
    `AUTO_MAX_EV` and `AUTO_GUARDED_MAX_EV` in
    `engine/core/src/scene_stats.rs`.
49. **Checked on this Mac's own GPU and display** (not only the tests'
    software renderer): a RAF renders the same on WebGPU and WebGL with
    a Display P3 canvas, and on WebGPU the Edit view's canvas is
    `rgba16float` with extended tone mapping. Whether highlights look
    brighter than white is for a person to judge.

50. **A second review covered the night's app code**, and its findings
    were fixed. The worst: with the clipping warning on, moving the
    pointer over the photo while an export waited for the full size
    could paint the warning colours into the exported file. Screen-only
    views are now held off by a counted scope, and on the linear path
    the histogram and readout never touch the screen.
51. **The engine's lost-device event now names its engine**
    (`detail.engineId`), and a freed engine stays silent, so releasing
    the idle export engine cannot reset the Edit view.
52. **The chosen engine build is fetched and compiled at start-up in
    production**, not at the first photo, so the app works offline
    straight after an update. The cost is the engine's download and
    compile on every start, photo or not.
53. **The histogram and pixel readout read the photo while the
    sharpening mask view is held.** The view takes the sharpening
    stage's place in the chain, and the engine's `readDevelopHistogram`,
    `readHdrHistogram` and `sampleColor` read the photo under it (their
    doc comments say so), so on the linear path the app no longer turns
    any view off around those reads; the legacy path still does.
54. **Three of Lopsy's composition specs fail, and failed before this
    work** (`composition-export-roundtrip`, `composition-painting`,
    `composition-zen-enclaves`): they fail identically on the commit
    the run started from. Not touched.

55. **Speed was measured on this Mac's GPU (M4 Max), new chain against
    old in the same build** (`?develop=legacy`, development builds
    only; `e2e/edit-speed.spec.ts`, `PHOTONAMOUS_GPU=hardware`). A
    slider drag's frame at working size takes 5 to 11 ms on the new
    chain, inside 60 fps, and 1.3 to 1.9 times the old chain. Zoomed to
    100% on a 40-megapixel photo the whole chain takes 56 ms on WebGPU
    and 87 ms on WebGL (old: 29 and 47), because every pass renders
    the whole image, not the visible part. **That is the one speed
    problem left**; the numbers are in
    `samples/linear-pipeline-review/speed.md`.
56. **16-bit TIFF export was 23 to 25 s in the browser, on the old
    chain too**: Deflate at its default level. It now uses the fast
    level in 1 MB strips (natively 1.2 s instead of 10.2 s for 40
    megapixels; the file decodes to the same samples and is 5% to 27%
    larger). libtiff and macOS ImageIO read it back exactly. Not timed
    again in the browser.
57. **HDR exports use up to 7 GB across the browser's processes** on a
    40-megapixel photo at full size. A smaller size is now offered
    (decision 44).
58. **Sliders run to 150 where 100 was only a cap** (the owner ran out
    of room). Every mapping from such a slider is linear in it or a
    power of two of it, so 150 is one and a half times as far along the
    same curve and a value within ±100 renders as before (the golden
    renders did not move): `lopsy_core::scene_tone::SLIDER_END` in the
    engine, `SLIDER_END` in the recipe. Widened at both ends:
    Temperature, Tint, Contrast, Highlights, Shadows, Whites, Blacks
    (the tone map stays monotone with ±150 and a mask's ±150 on top, the
    knots forced into order as before), Color by hue's hue (±45°) and
    luminance, Color Grading's luminance and Balance, and a mask's
    Contrast, Highlights, Shadows, Temperature and Tint. Widened above,
    with −100 kept: Vibrance, Saturation, a band's saturation and a
    mask's Saturation (−100 is grey; below it the chroma factor is held
    at 0), Large and Small details and a mask's Large details (−100 takes
    the detail away; below it comes back inverted). Widened below, with
    +100 kept: Haze (+100 removes the whole measured veil). Widened from
    0 to 150: Edges only, Noise (past 100 the bilateral's range widens
    and its mix stays whole, so it never overshoots the filtered value),
    Grain and Grain size; Sharpen was already 150. Kept: Exposure and a
    mask's Exposure (EV), Radius (pixels), Angle (degrees), Color noise
    (100 replaces the chroma wholly), Keep detail (past about 133 the
    range would be negative), Color Grading's hue (degrees), saturation
    (the colour field's edge) and Blending (full overlap), the Vignette
    (±100 takes the corners to black or white), its Midpoint, Roundness
    (rectangle to circle) and Feather (the whole way to the corners),
    Roughness (a mix of two octaves), and a mask's Amount and Feather.
    The 8-bit fallback holds tone, white balance, Vibrance, Saturation,
    Color by hue and the grade at ±100 where the app builds its calls,
    so Lopsy's adjustment shader and ranges are unchanged, and the old
    areas pass holds a mask's sliders at ±100 itself. XMP export writes
    a value past Adobe's range at its end.
59. **Temperature and Tint run to ±200**, the photo's and a mask's
    (`WB_SLIDER_END`, in the engine and the recipe); the other sliders
    stay at 150. The reason is the camera's presets, which clamp to the
    same end: on the eight samples, with the presets the files carry
    (counted again when the presets moved from a table to the file),
    10 presets are past ±100 (Tungsten on DSCF6952, DSCF7795, DSCF7863,
    DSCF8078 and DSCF8267, five on DSCF8169, shot under warm light), 2
    past ±150, DSCF8169's Shade (+170) and Fluorescent (daylight)
    (+191), and none past ±200 (`core/tests/raf_wb_presets.rs` prints
    them). White balance is a
    power of two of the value, so a value within the old range renders
    as before and the golden renders did not move. Through a mask the
    blended white balance now reaches ±400. The Kelvin readout still
    shows "—" where a body's fitted scale passes infinite Kelvin, which
    is before +200 on seven of the eight samples.

### Verified at the end

- Engine: `cargo test`, the native GPU suite (62 render, 17 HDR, 2
  golden tests on the eight sample RAFs), both wasm targets, and all
  118 shaders in Chromium's WebGPU validator.
- Photonamous browser suite: 170 passed on WebGPU and 168 on WebGL;
  the only failures are the three known before the run (`a11y-edit`
  "holding \ for Before", `export-share.drive`, and on WebGL
  `edit-in-app` "Loading…").
- The production-site tests (service worker, offline, CSP): 15 passed.
  The Lopsy round trip: passed on both renderers. Storybook builds.
- Lopsy: type-check, lint, 3293 unit tests, and its browser specs that
  touch the engine, on WebGL (136 tests; only the three of decision
  54 fail) and on its WebGPU build (93 passed).
- By eye, on this Mac's GPU and HDR display: a RAF in the Edit view on
  WebGPU and on WebGL; the HDR canvas configuration.

### Not done

- **RAF camera colour** (Phase 6, items 1 to 3 for Fujifilm): waits on
  where the per-camera data comes from (decision 4 of section 5).
- **DNGs in the app**: done since, with Sony ARW (section 9).
- **AVIF, 10-bit PQ** (Phase 7): needs an encoder the browser lacks.
- **A Display P3 base for the gain-map JPEG**, and a resized gain-map
  JPEG whose base is exactly the engine's sized SDR picture (decision
  44: it needs an engine encoder for an RGBA8 picture). Resized HDR
  exports themselves are done.
- **The golden renders in CI**: they need the sample RAF files and a
  software GPU there; the tolerance is unmeasured on one.
- **A Bayer RAF's pattern from the file** (decision 39), and the white
  level from a file tag (decision 26).
- **Frames at 100% on a full-resolution photo** miss 30 fps
  (decision 55): the chain needs to render the visible part only.
- **Hue at the gamut's edge under heavy Saturation**: at +100 and above
  a saturated orange turns pinkish red, because the output step's gamut
  compression does not hold hue there. Left for after launch (the
  owner's call); the review picture is the cocktail in
  `samples/linear-pipeline-review/sliders-150/`.

---

## 9. The universal RAW path

Photonamous is a camera RAW editor, not a Fujifilm one. Section 8 left a
DNG edited as before and no other format at all. This section records
the work that put RAF, DNG and Sony ARW on one develop path, and the
choices made without asking while it was built (numbered on from
section 8's, for Seamus to review).

### Done

- **One interface over the formats** (`lopsy_core::raw`, the `raw…`
  exports). A file is sniffed (then `rawFormatOf`; since 2 December the
  app's `detect-format.ts` alone), prepared once in a worker
  (`rawPrepare`: the sensor plane, the render parameters and a
  description), planned into bands (`rawPlanBands`) and rendered band by
  band to linear camera RGB (`rawRenderLinearBand`). The description says
  what differs between formats, and the app reads only it: sizes, clip
  levels, the profiles with their roles, the white-balance model (a fixed
  matrix or one per white; Kelvin fitted, measured or absent; presets
  from the camera or from illuminants), what the file carries that was
  not applied, and whether the format renders finished bands for a GPU
  without float targets. Nothing in the app's `src/engine` or `src/edit`
  names a format. The old `raf…`, `dng…` and `arw…` exports stay for
  Lopsy.
- **RAF moved onto it with no change to any picture**: the parity
  fingerprints of the eight sample RAFs (`apps/photonamous/e2e/raw-parity`)
  were recorded before the move and matched bit for bit after it, on
  WebGPU and WebGL, on the linear, 8-bit and no-float paths.
- **DNG and Sony ARW develop as RAW photos** through the same path:
  white balance on camera data, highlight reconstruction, the working
  space, full size and export. The baked decode is now only a fallback:
  a file `rawPrepare` refuses, and a format without finished bands on a
  GPU without float targets.
- **The Standard look**, for every file without a maker's look: a curve
  of our own (`raw::standard`), saturation 1.15, and the profiles
  Standard, Neutral and Monochrome (decisions 60 and 61).
- **Opening exposure matched to the camera's preview** for an ARW and
  for a DNG whose preview the camera made (decision 62).
- **A RAF's white-balance presets and Kelvin scale come from the file**
  (decision 64).
- **DNG's `ProfileGainTableMap`** (Apple ProRAW) is read and applied,
  and such a file opens with its own tone curve (decision 65).
- **Lossy JPEG DNGs open** (decision 66).

### Decided

60. **The Standard curve is our own, from first principles**: a
    log-logistic curve in stops about middle grey,
    `F(x) = g·u^p·((1+S^−k)/(1+(u/S)^k))^(p/k)` with `u = x/0.18` and
    `k = 2`. Three candidates were rendered beside the cameras' previews;
    Seamus chose the gentle one: grey at 0.22, contrast 1.10, white at
    four stops above grey. It is applied to luminance with the channel
    ratios kept. No other raw developer's curve or numbers were used.
61. **Standard's saturation is 1.15, one value for every camera.** Seamus
    saw that every file opened less colourful than its preview. Nothing
    in the engine was losing colour (the curve keeps chroma, Sony's
    matrix keeps 98 to 99 %, the gamut step costs 2 to 4 %): the look
    simply had no saturation, where every camera adds some. Against the
    camera-made previews of the samples with measured colour the result
    is 1.10 (A7 III), 0.95 (A7 IV) and 0.98 (ProRAW rose) of the
    preview's chroma. The A6000 and RX100 III stay near 0.70: their
    colour is Sony's partial matrix, with no spectral data to do better.
    The other course was a factor per camera, which would be tuning to
    previews.
62. **Which previews are matched.** An ARW's embedded JPEG is the
    camera's, so it is matched (median luminance, through the opening
    curve). A DNG's preview is matched only when the camera made it: the
    file carries a gain map and neither `OriginalRawFileName` nor
    `PreviewApplicationName`. A DNG written by a converter has a preview
    rendered by that converter (Adobe's, in every sample we have), and we
    do not tune to those: such a file opens at its BaselineExposure, and
    is darker than its preview. **Open for Seamus**: whether that is the
    right side of the line.
63. **Edits of DNGs made before this keep no compatibility path.** They
    render on the RAW path and look different. Seamus: hardly anyone
    uses the app yet. `PIPELINE_VERSION` stays 1; the version-2 work
    (the old decode kept for old versions, a notice, "Develop as RAW") was
    built and is left unmerged on `worktree-agent-a0ad8c6af04ec4510`. The
    spec's rule (keep every released version's code), which section 5's
    decision 2 starts at launch, is set aside until the app has users.
64. **A RAF's presets are the camera's own, read from the file**: the
    record of 47 green, red, blue triples in the RAF's CFA header (ten
    slots and a 37-step temperature ladder) and its two calibration
    whites (illuminants A and D65 by their Exif codes). The per-camera
    table they replace is deleted. The reader
    checks the record's shape and gives no presets rather than wrong
    ones. Consequences: the Kelvin readout is refitted through the file's
    two whites, so a RAF's as-shot readout moves by about 100 to 450 K
    and a typed Kelvin lands about 4 Temperature units from where it did
    (the parity fingerprints of the two recipes that type 6500 K were
    re-recorded; every other line was unchanged); preset values move by a
    few units to about 16; the menu is Daylight, Shade, Tungsten and the
    three Fluorescents. "Shade" is the camera's own word for the slot
    (it has no Cloudy); "Tungsten" is kept over the camera's
    "Incandescent" so one name serves every format.
65. **`ProfileGainTableMap` is implemented from the published DNG 1.6
    specification**, read as a document (from a mirror: Adobe's page
    refused the request); no SDK, sample code or Adobe software was used.
    **Flagged for Seamus** given his caution about Adobe: it is a
    published file format, read to open files users bring. The map is
    applied to the plane in `prepare_dng`. A mapped file with a usable
    `ProfileToneCurve` of its own opens with that curve at its
    BaselineExposure (the map and the curve are made as a pair), named
    **Camera**; Standard (our curve, at the exposure that matches the
    preview), Neutral and Monochrome follow. On the two samples: the
    concert goes from 13.8 % of the picture at white to none through
    Standard, and with the file's curve the medians are 0.427 against the
    preview's 0.440 (rose) and 0.229 against 0.167 (concert, about half a
    stop brighter than Apple's). The baked decode Lopsy imports with is
    untouched. `ProfileGainTableMap2` is not read (its tag number is
    unverified), and a little-endian map is untested.
66. **Lossy JPEG DNGs open, on the RAW path and in the baked decode**:
    8-bit LinearRaw JPEG tiles through the JPEG decoder already in the
    build, with `OpcodeList2`'s `MapPolynomial` applied when it covers
    the whole image. For Lopsy this is additive (the file was refused
    before); every existing baked hash is unchanged. Verified on two
    Adobe-converted Canon files against their lossless siblings; no
    phone or drone file was available.
67. **What a file carries that was not applied is not shown in the
    app.** The description lists it (`notApplied`); where and how to say
    it is left to Seamus.
68. **A mapped file's Standard look has the engine id `standard-look`**,
    because the app's recipes already use `standard` for the camera's
    look.
69. **Standard on a gain-mapped file is flat on a high-range scene**
    (the concert: median matched, nothing at white, 0.71 of the
    preview's chroma). The map has already compressed the scene, and a
    curve that assumes scene light cannot stretch it back. Left as it
    is. The other course is to leave Standard out of such a file's menu.

70. **A pixel clipped at the sensor renders neutral on DNG and ARW.**
    The linear plane is camera RGB times the as-shot gains, so a glint
    that clips every channel sat at the gains' colour: magenta or pink
    under tungsten light on every 5D3 sample (all of the clipped pixels
    on the LinearRaw files, a third on the Bayer ones), and a blown sky
    turned yellow-green when Exposure was pulled down. Such a pixel now
    moves to the lowest neutral that every channel's lower bound allows
    (the highest clip level), over a ramp from 90 % to 98 % of the clip.
    Two stops of headroom above the clip were tried first, to keep a
    glint white when the white balance moves, and dropped: a blown area
    then stayed white while Exposure came down, with a harder edge. The
    cost of dropping it: a white balance moved off the as-shot one tints
    a clipped glint as it does any neutral. Doing that properly belongs
    in the GPU's RAW step, after the white balance. RAF already rendered
    clipped pixels neutral and is untouched, as are the baked decodes.
    Review pictures: `samples/linear-pipeline-review/highlights/`.
    Still wrong: on the lossy 5D3 file the glints keep a lavender halo
    in the app (the converter's own demosaic leaves a ring with one
    channel pulled down, which the rule for LinearRaw does not reach).
71. **The new file readers were reviewed for hostile files, and four
    defects fixed.** A lossy tile's JPEG header, and an embedded
    preview's, each decided the JPEG decoder's allocation before
    anything checked it, so a few hundred bytes claiming 40000 by 40000
    pixels could abort the engine (the preview case predates this work
    and covered ARW too). Both headers are now read and bounded first:
    a tile must be baseline RGB no larger than a tile; a preview no
    larger than the picture, and a progressive one within the decode
    cap. A RAF whose as-shot white has a zero channel gave a Kelvin
    scale of NaN, and gives none now. A gain map with gains of 0 gave
    clip levels of 0, and gives none now (the specification allows a
    gain of 0, so the map is not refused). No sample's rendering moved.
72. **Leica needed no new format, and showed what the DNG reader
    assumed.** Seamus asked for Leica's RAW as the test of this path.
    Leica's M, Q, SL and CL bodies write DNG, so nothing was added to
    `raw/`; four camera-written files from raw.pixls.us (CC0: Q2, M10-R,
    M Typ 240, M9) went through the DNG reader as it was, and two of the
    four were refused. The M10-R keeps its raw image in the file's first
    directory with its previews in the SubIFDs, where the reader took
    the largest SubIFD (a JPEG preview) for the picture: the main image
    is now the largest directory that holds raw data and is not marked
    as a preview. The Q2 stores 14 bits packed, where only 8 and 16 were
    read: 9 to 15 bits are now unpacked, high bit first, each row on a
    byte, as the DNG specification says. Both decodes take both fixes;
    no existing sample's render moved. All four now open with their own
    matrices, measured Kelvin and presets. They open at their
    BaselineExposure, a third of a stop or so darker than the camera's
    preview (medians 0.38 against 0.45 on the M10-R, 0.40 against 0.48
    on the Q2): decision 62 matches a DNG's preview only when the file
    has a gain map. **Open for Seamus**: whether a camera-written DNG
    without one should be matched as an ARW is. Leica's D-Lux, V-Lux and
    C-Lux compacts write RWL, which is Panasonic's RW2: a new decoder,
    not started. Renders: `samples/linear-pipeline-review/leica/` and
    `app-renders/raw-path/Leica-*`.
73. **Camera colour for Fujifilm's X-Trans 4 and 5 sensors and for
    three Sony bodies comes from matrices of our own**
    (`engine/core/src/camera_colour.rs`), derived internally from
    publicly available sources. They replace the Fujifilm table's entries
    for those sensors and Sony's partial matrix on the A6000, A6700 and
    RX100 III, which no longer carry the "colour is approximate" note.
    Every RAF from those sensors renders with different colour, in
    Lopsy's import too: the golden renders, the baked-decode hashes and
    the parity fingerprints were recorded again. Against the camera's
    own preview, chroma on ordinary photos goes from 0.70 to 1.02
    (A6000), 0.68 to 1.01 (RX100 III) and, over seven X-E5 photos, from
    a mean of 0.87 to 1.01. The matrices are stronger than the ones they
    replace, so the binned working image differs more from the full
    render on fine detail (about 30 % on an X100VI photo;
    `engine/core/tests/raf_develop.rs` has the numbers). One matrix per
    body: it does not follow the white balance. Other Fujifilm sensors
    (X-Trans 3 and earlier, the X-H2S) keep the matrices they had.
    Leica needed nothing: its DNGs carry their own calibration.
74. **Fujifilm GFX files open.** Two faults in the RAF reader, found with
    the first three GFX files it was given. A GFX 50S II's and a
    GFX100RF's plain 16-bit strips were taken for compressed data and
    refused, because the reader guessed from a strip's first bytes
    (plain strips had always opened on zeroes; these open on picture
    data): a strip of exactly two bytes a sample is now plain. And a
    GFX 100 opened magenta, because a Bayer RAF's pattern was taken as
    RGGB from the picture's corner, where it is the sensor's RGGB as the
    crop finds it (GBRG when the crop starts on an odd row). The three
    medium-format sensors have matrices in `camera_colour` too. No GFX
    file is in the test samples: the two rules have unit tests, and the
    three files were opened and measured by hand.
75. **A photo larger than the GPU's textures opens at the largest size
    the GPU can edit**, not at its own size (`full-size.ts`). Its long
    edge is the engine's own texture limit (`maxTextureSize`, new, on
    both backends) less two pixels: every texture the develop chain
    needs is the document's size or smaller, the document is the crop of
    the framed image, and the one texture larger than the image is the
    copy Straighten turns, which the layer transform lifts with a
    transparent pixel on each side. Straighten's turned layer keeps to
    the framed image when its turned bounds would be larger than the
    limit; the document is the straightened crop inside the frame, so
    nothing that shows changes. A RAW file is rendered reduced by area in
    the decode workers, band by band (`lopsy_core::area_resample`,
    `raw::scaled`, `rawPlanScaledBands` and `rawRenderScaledBand`): each
    band of destination rows renders the plane rows it reads with the
    format's own band renderer, unchanged, and reduces them, so the frame
    is never whole at its own size and the bands are bit for bit the
    whole frame reduced. JPEG, WebP and PNG are reduced by the browser's
    decode (a 16-bit PNG then loses its depth); the baked decode reduces
    the picture it holds before uploading it, band by band. A load that
    fails anyway (memory) is tried again at three quarters and then half
    of that size, each larger than the working image, and never more: a
    failed try decodes the whole file again. A RAW file the decoder
    refuses is not retried. Whatever happens is remembered for the
    photo, so the full size is not asked for again on each view change,
    and "Loading full resolution…" goes. The Edit view says the photo's
    own size and the size it is shown and exported at, in a line under
    the view bar and once in its live region; the Export dialog gives
    the largest size this device can export under Size. The status bar
    and file info keep the photo's own size. An export of a reduced
    photo at full size is made at the reduced size in every format (8-
    and 16-bit PNG, JPEG, TIFF, both HDR files); with enlarging allowed a
    larger size is enlarged from it. `set_document_size` now puts the
    document back at its old size when the new one cannot be allocated,
    so the engine stays usable after a failed swap. On a GPU that holds
    the photo nothing changes: the same calls, the same pixels.

### Verified at the end

On the final tree (86ca279f4) and the engine built from it:

- Engine: `cargo test --release` with the RAF, ARW, DNG and
  converter-DNG sample folders set, 880 passed; the native GPU suite, 250
  passed (62 render, 17 HDR and the 2 golden tests: no RAF golden render
  moved through any of this); the baked decodes' hashes for RAF, DNG and
  ARW unchanged. No shader changed. The bundle is 0.35 % over its
  budget, inside the margin.
- Parity fingerprints (`apps/photonamous/e2e/raw-parity`, 18 samples:
  eight RAFs, four ARWs, four converter DNGs of which two are lossy, two
  ProRAWs): all match on WebGPU and on WebGL. The RAFs' default-recipe
  lines never moved from the recording made before any of this work.
- Photonamous browser suite: on WebGPU 233 passed, 2 skipped (the two
  real-GPU speed tests), none failed. On WebGL 231 passed, 3 skipped, 1
  failed: `edit-in-app`, "opening a photo shows its stored preview with
  Loading… before the engine render", which fails alone too and failed
  before this work (the engine's render of the JPEG finishes before the
  test looks for the preview).
- Photonamous type-check and lint; unit tests: `@lopsy/ui` 72,
  photos-core 603 with the sample folders set (569 without), the app
  682. The production-site tests: 17 passed.
- Lopsy: type-check, lint, 4252 unit tests, and its RAF and DNG import
  browser tests, 10 passed with a sample RAF and ProRAW copied in for
  the run.
- By eye: the app's own render of every sample
  (`samples/linear-pipeline-review/app-renders/raw-path/`), the ProRAW
  profiles, the tap glints and the blown sky before and after
  decision 70.
- Seen once and not again: `import-arw` missed its "Imported 1 photo"
  toast within 150 s in one whole-suite run on WebGPU, and has passed
  in every run since, alone and in the suite.

### Not done

- **A clipped glint under a moved white balance** takes the tint, and
  the lossy 5D3 file's glints keep a lavender halo (decision 70).
- **Fujifilm sensors other than X-Trans 4 and 5 and GFX** (X-Trans 3
  and earlier, the X-H2S) keep the matrices they had (decision 73).
- **A Bayer RAF is demosaiced bilinearly**, where an X-Trans one has a
  better method: a GFX file is softer at 100 % than it could be.
- **Standard as a profile on a RAF**: it would need its own opening
  exposure. With the matrices of decision 73 the film looks sit at
  0.87 to 1.23 of the camera JPEG's chroma over the eight samples, 1.02
  on average.
- **Sony**: a lens's light fall-off is not corrected (its table's unit
  is not measured), and bodies without measured data use Sony's partial
  matrix.
- **DNG**: JPEG XL tiles; a 48-megapixel ProRAW (untested);
  `ProfileGainTableMap` in the baked decode.
- **Lens corrections a DNG carries** are applied since the lens stage
  was built (`engine/src/develop/mod.rs`, "Lens"): `WarpRectilinear`,
  `FixVignetteRadial` and `GainMap`. The same stage would serve Sony's
  and Fujifilm's lens data, whose layouts are not established yet
  (`docs/photonamous-spec.md`, "Not built"). `OpcodeList1`'s bad-pixel
  repair is still not applied; on the three files examined that carry
  it, it marks no pixel. The M Monochroms (no colour filter) are
  untested.
- **A picture wider or taller than the GPU's largest texture** (8368
  pixels on the Q2, where SwiftShader and some integrated GPUs stop at
  8192) opens at the largest size the GPU can edit (decision 75): it is
  never shown or exported at its own size on such a GPU, since nothing
  is tiled. The step down after a failed load is covered by unit tests
  only: no test makes a GPU run out of memory. A layer from Lopsy larger
  than the GPU's textures still fails to open.
- **A Leica DNG's Kelvin readout** is high: 10200 to 11300 K for two
  files shot under daylight-balanced light, where a Sony A7 III reads
  5900 K. Not looked into.
- **XMP export's Kelvin** still takes the RAF route only.

## 10. Tiles

A photo whose long edge is larger than the GPU's largest texture (8192 on
some GPUs; a Leica Q2 frame is 8368 wide, a GFX 100 frame 11648) opens
and exports reduced (decision 75), because every texture of the develop
chain is the document's size. This section records rendering such a
photo at its own size one tile at a time: first the engine's half,
proved against whole renders (decisions 76 to 84), then the app's, which
plans the tiles, loads each tile's pixels and assembles the files, so
every export of such a photo can be made at its own size (85 to 98),
and then the Edit view's detail, which shows the part on screen at the
photo's own size once the view is zoomed in (99 on). Decisions are
numbered on from section 9's.

### Done

- **A document can be one rectangle of a larger picture**
  (`setDocumentRegion(x, y, wholeWidth, wholeHeight)`,
  `clearDocumentRegion`; `lopsy_core::tile::Region`,
  `EngineInner::document_region`). Everything the app sets keeps the
  whole picture's coordinates: the layer's position and mask move by the
  region's origin; the area masks, Finish's vignette (in a frame of the
  whole's size) and grain, and the output step's dither evaluate at each
  pixel's place in the whole (`include/region.wgsl`, `wholePoint`). The
  stage map in `engine/src/develop/mod.rs` ("Tiles") says what each
  stage does.
- **Blurs on the whole picture's grid.** A blur up to σ 4 runs on the
  tile as it always does. A larger one goes through a smaller image
  that is the whole picture's, as large and on the same grid, with only
  the texels the tile meets drawn (`thumbnail_box.wgsl`'s region,
  `tile::low_rect`) and blurred there, and the combining shader reads it
  at the whole render's own coordinate (`blurUv`).
- **The apron** (`developApron`, `develop::tile::apron`): the pixels from
  a tile edge that is not a picture edge within which a tile's export
  can differ from the whole's, the sum of the reaches of the
  neighbourhood stages the export chain runs with the current settings,
  in either chain order, each area layer's included. The reaches are in
  `lopsy_core::detail` and `linear_detail` beside the blur constants
  (`blur_reach`, `noise_reduction_reach`, `sharpen_reach`,
  `local_contrast_reach`, `haze_reach`). At full size: noise reduction
  26, sharpening up to 10, the large and small details 202, haze 202.
- **The source half:** `uploadLayerPixelsF32Window` writes the part of
  a band (full-width rows for orientations 1 to 4, full-height columns
  for 5 to 8, float or finished, in frame pixels) that lies inside a
  window of the frame into a layer texture that is the window. A band
  outside the window changes nothing. No pixel is cropped in TypeScript.
- **The CPU references take the region** (`areas_reference_at`,
  `area_layer_reference_at`, `finish_reference_at`,
  `output_reference_at`, `look_reference_at`,
  `scene_tone_reference_at`).
- **Exports at the photo's own size, in tiles** (the app phase). The
  export renderer's engine (`createDevelopEngine(…, { tiledExports:
  true })`) makes every export of a photo larger than the GPU can edit
  that is larger than the image it holds in tiles
  (`develop-engine.ts` `encodeTiledOrNot`, `encodeTiled`): the settings
  that scale with the size once at the photo's own size, the apron,
  the plan (`tile-plan.ts` `planTiles`), and for each tile
  `setDocumentSize`, `setDocumentRegion`, a layer of its own filled with
  the window of the frame it shows (`fillTileLayer`), the reads, the
  kept parts. Every format: the 16-bit PNG and TIFF, the PQ PNG and the
  gain-map JPEG from whole pictures the engine assembles
  (`develop::assembly`; `beginExportAssembly`, `assembleExportTile`,
  `encodeExportAssembly`, `assembledGainMap`), the JPEG and 8-bit PNG
  from a 2D canvas of the photo's size (`tileCanvas`), resized once for
  a size between the held image's and the photo's own.
- **A tile's pixels.** A RAW file's: the bands of plane rows that cover
  the window (`lopsy_core::raw::window`, `rawPlanWindowBands`), from
  workers that keep the prepared plane between tiles (`raw-decode.ts`
  `openRawFrame`), through `uploadLayerPixelsF32Window`. A JPEG, WebP or
  PNG's: the browser's decode at its own size, kept, each window drawn
  from it at 1:1. Rotate and Flip are the same texture operations on the
  window (`unframeRect` finds it); straighten turns the tile from the
  window it comes from (`turnedWindow`), about the framed image's centre.
- **The final blit dithers a tile at its place in the whole**
  (`final_blit.wgsl` `u_ditherRegion`), so the canvas formats' tiles are
  the whole draw's.
- **What people are told:** the Edit view's line under the view bar
  (`fullSizeNoteText`, the note's `exports`) and the Export dialog's
  line under Size (`deviceSizeNote`, `canTile`); a toast when an export
  meant for tiles was made at the held size.
- **The detail at 100 %** (the Edit view's engine): once the view
  magnifies the held image and has been still for 200 ms, the part on
  screen and a quarter of it on each side load as one tile at the
  photo's own size (`detail-view.ts`; `develop-engine.ts` `whenStill`,
  `loadDetail`, `showDetail`, `hideDetail`) and are shown within the
  whole (`setScreenRegion`); every reader of the document reads the held
  one through `withHeldDocument`, with the screen held (`holdScreen`).
- **`?texture-limit=N`** in development builds (`develop-override.ts`),
  and the e2e spec `export-tiles.spec.ts`; `edit-oversize.spec.ts`
  updated (a Leica Q2 in tiles on SwiftShader, no override).

### Decided

76. **Tiles are only for a photo larger than the GPU's textures.** A
    photo that fits takes today's path and renders today's pixels; a
    photo that fits but fails for memory still steps down as decision 75
    says. This is the owner's rule, and absolute: with no region every
    shader takes a branch that is the arithmetic it always had, never a
    generalised expression that could round differently.
77. **The engine moves, the app keeps the whole's coordinates.** The
    area masks are evaluated at the pixel plus the region's origin
    rather than with the origin taken from the geometry when the
    uniforms are built: the origin is a whole number and the pixel's
    centre a half, so the sum is exact and is the whole render's own
    position, where `x0 − origin` would round differently from the
    whole's `p − x0`.
78. **A tile's blur image is as large as the whole picture's**, not the
    small "texels k0 to k1" image first designed. The combining shaders
    read it with the hardware's bilinear filter, and only the same
    texture size and the same normalised coordinate make that read the
    whole render's on every GPU; an offset small texture needs a
    coordinate the sampler rounds the same way, which no API promises.
    The cost is memory while the blur runs: two textures of the whole's
    smaller image, cleared, only the tile's part drawn. For noise
    reduction's colour blur at full size (factor 3) that is two of
    ⌈W/3⌉ × ⌈H/3⌉ half-float RGBA, about 181 MB for an 11648 × 8736
    frame; for the σ 50 blurs (factor 25) about 2.6 MB. It also needs
    ⌈W/3⌉ to fit the GPU's textures (W up to about 24,500 on an 8192
    GPU).
79. **Which smaller texels a tile draws:** every texel whose footprint
    `[k·W/lw, (k+1)·W/lw)` meets the tile and one more either side
    (`tile::low_range`, in integers). The box downscale computes the
    whole picture's footprints and fetches each pixel from the tile at
    its place in the whole, clamped to the whole's edges first and to
    the tile second, so a texel whose pixels are all in the tile, or
    that reaches the picture's edge with it, is the whole's own; the
    ones at the ends are wrong and lie inside the apron.
80. **A blur's reach** is its taps up to σ 4 and `(r + 2) · f + 2`
    above it, `f` the downscale factor and `r` the small image's taps.
    The bound derived from the shaders is `(r + 1.5) · F + 1`, `F ≤ f`
    the footprint; the margin covers a bilinear coordinate rounded the
    other way at a texel boundary. A model of the engine's blur on one
    axis (`lopsy_core::tile` tests) measures the reach within `f + 2` of
    it and never above, and shows a tile with it as its apron blurring
    as the whole does, bit for bit.
81. **The apron adds the reaches in chain order**, since each stage
    widens what the next reads: noise reduction (its colour blur, or the
    bilateral's 2), haze and the details with the working space as the
    passes of their own they are, the old pass's two blurs whenever any
    of its three sliders is set without it, each area layer's own noise
    reduction, haze, details and sharpening, and sharpening (its blur
    and the edge mask's gradient, one more). A stage that is off, and an
    area layer that sets no neighbourhood stage, adds nothing. The
    exports differ only in per-pixel stages, so one apron serves them
    all.
82. **A new document size clears the region.** The region is set after
    the size, and a render never runs with a region the document no
    longer fits. A refused region changes nothing.
83. **The window upload copies in Rust only the band's part inside the
    window** (whole rows pass through uncopied), and a band that misses
    the window does nothing, not even allocate the texture.
84. **The export bundle's glue:** the four new exports took the glue past
    the 3 % margin (gzip +3.49 % over a budget that origin/main already
    measures +1.76 % against here); their doc comments, which
    wasm-bindgen copies into the glue, were shortened to point at the
    commands, which brought it to +2.72 %. The budget was not raised.
85. **Tiles run on the export renderer's engine, never the Edit view's.**
    Every export the app makes already goes through it (the Export
    dialog, from the library and from the Edit view, and Edit in
    Lopsy's PNG); its canvas is never shown, so a tile run cannot put a
    tile on screen, and it is the engine that already holds the photo
    for exports. A second engine for tiles would double the GPU memory on
    exactly the devices that have least. The Edit view's engine keeps
    today's path for what it exports itself (the Edit harness's Export
    button, and Done for a layer from Lopsy). While a run holds the
    document no frame of the screen is drawn (`isTiling`).
86. **The held image stays in its layer, hidden, while tiles render**,
    and the layout and everything sized for it are sent again afterwards,
    so the engine is as it was with no second decode. Hidden, not taken
    out of the layer order: `setLayerOrder` is the engine's list of
    layers and drops any it is not given. Its memory stays allocated
    meanwhile, which is why a tile is no larger in area than it (87).
87. **The plan:** kept parts on even pixels; every tile its kept part
    and the engine's apron (rounded up to even) within the crop, no side
    over `editableLimit`, no more pixels than the image that loaded (the
    device has shown it can hold that; tiles of the Q2 on an 8192 GPU are
    two of 4184 + apron by 5584), and for a straightened photo small
    enough that the window it is turned from, the bounding box of the
    turned tile with two pixels each side, fits the limit. The fewest
    tiles, then the fewest pixels rendered; every tile but the last in a
    row or column the same size (at most four sizes, for the pool's two
    free textures a size). A crop that fits is one tile. No plan when it
    would render more than four pixels for each pixel of the crop
    (`MAX_OVERDRAW`): an export taking that many times a whole render
    is not worth making, and every apron up to a quarter of the limit
    meets it (466, every stage at once, against 8190). Then the export
    is made at the held size and the person told.
88. **A turned tile's window is placed over the tile**, moved by a whole
    number of pixels with the transform's source centre moved the same,
    so the layer the transform grows to cover its target holds both and
    stays within the limit; in place, a tile far from the centre would
    be turned from a window up to a sixth of the photo away, and the
    layer would grow to both. A turned tile reads the window with the
    transform's bilinear filter at coordinates computed from other
    numbers than the whole's: within a few 8-bit steps (Verified).
89. **A RAW file is prepared again for a tile run** (the held image's
    decode reduced it as it went and kept nothing at its own size), once
    for the run: the plane and the workers stay until it ends. Each
    window renders only the plane rows (or, turned a quarter, columns)
    it needs and their halo.
90. **A JPEG, WebP or PNG is decoded once by the browser at its own size**
    and each window drawn from that decode at 1:1, which is the decode
    the held image was made from. A 16-bit PNG larger than the GPU can
    edit was already decoded this way (the engine's PNG decoder takes the
    whole file at once, at a size that fits), so it exports at its own
    size with the browser's 8 bits, the depth its held image had: this
    phase leaves no PNG reduced. The browsers decode a picture wider
    than the GPU's textures (8400 × 600 on SwiftShader's 8192, in
    Chromium); a decode that fails falls back (95).
91. **The assembly is the engine's**, one picture of each element type
    at a time (16-bit, HDR f32, 8-bit), so a tile's read is written into
    it by the command that made the read and the pixels never cross into
    JavaScript; each read is of the kept part only (the composite reads
    take a rectangle, the whole document's for every existing export).
    Its memory is reserved with `try_reserve_exact`; a part written twice
    or one missing is refused, so no file is made with a wrong tile. The
    encoders run on the assembled picture unchanged, and the gain map's
    minimum and maximum come from the whole.
92. **The final blit dithers a tile drawn at its own size at its pixels'
    places in the whole** (`u_ditherRegion`, rows counted from the bottom
    as the shader counts them): a whole number plus a half, exact, so the
    JPEG and 8-bit PNG can be the whole's too. Without a region the
    shader takes a branch that is the old seed, `pixel`, unchanged.
93. **Sizes:** the export renderer works an export's size out from the
    photo's own size (`tiledExportSize`, the crop at that size) and, for
    an export that is not made in tiles, from the held image as before
    (`reducedSize`): an export no larger than the held image, and every
    fallback, is asked for exactly as without tiles. An HDR file between
    the held size and the photo's own is made from the held image as
    today (the engine reduces the HDR picture on its own grid, which is
    not region-aware); only the photo's own size is made in tiles.
94. **No tiles without float targets.** The 8-bit pool is the fallback
    to be deleted, and tiles on it are unproven; such a GPU exports at
    the held size and says so as before. A layer from Lopsy and a RAW
    file the baked decode opened stay at the held size too (the baked
    decode takes the whole file at once).
95. **A run that cannot be made falls back to today's export**, at the
    held size, after freeing what it took and putting the held image
    back: no workable plan, a refused canvas, memory for an assembly, a
    decode error, a tile that fails. The export renderer says so in a
    sentence (`onNote`), shown as a toast once the Export dialog has
    closed. An abort is checked between tiles and stops the run. Each
    tile starts in a task of its own, or on WebGL, where every read
    answers at once, the run would hold the page, a cancel included.
    The export's progress is per photo; nothing finer is reported.
96. *Replaced by 106.* **Edit in Lopsy's PNG stays at the held size.**
    Lopsy edits on the same device's GPU, which could not open the photo
    at its own size.
97. **The texture-limit override is for development builds only**:
    `textureLimitOverride` is `import.meta.env.DEV ? … : null`, and Vite
    replaces `import.meta.env.DEV` with `false` in a production build, so
    there it is the constant null and the query is never read.
98. **Exact where the GPU lands each read on its texel.** On this Mac's
    GPU, in Chromium on WebGPU and on WebGL, every file made in tiles is
    the whole render's byte for byte, the JPEG and the gain-map JPEG
    included; straightened, within a few 8-bit steps. On SwiftShader,
    the suite's GPU, they are not: each full-screen pass reads its source
    at an interpolated coordinate the rasterizer rounds differently for
    a tile's viewport than for the whole's, and its sampler then gives a
    neighbouring texel a weight of 1/256 now and then, in the whole as
    in a tile. That is no seam (the difference along tiles' edges is no
    larger than elsewhere), and it cannot be taken out of the tiles
    alone: the whole render reads the same way, and changing it would
    move today's pixels. The e2e spec holds SwiftShader to its measured
    difference and the machine's GPU to the same bytes.

99. **The detail is a second document on the Edit view's engine**, not
    a second engine or an overlay canvas: the engine's own final blit
    draws it, so the clipping warning, a mask's red, the sharpening mask
    view and the HDR canvas work on it as on the held image. The held
    image stays in its layer, hidden; the tile has a layer of its own,
    kept hidden between shows. The class's sizes, view and area frame go
    on describing the held document, so the React side and its overlays
    changed only for the badge and a pointer's gesture.
100. **The screen shows the tile within the whole**
    (`setScreenRegion`): the app sends the whole own-size crop's viewport
    and the final blit finds each pixel in the whole, snaps it as the
    whole render does at a whole-number zoom, and subtracts the region's
    origin, a whole number and exact (decision 77's rule). Shifting the
    pan in the app instead would compute the position from other numbers
    than the whole's. The flag also keeps an export tile's dither
    (decision 92) from switching on when a tile happens to be the
    canvas's size: the screen dithers by canvas pixel as the whole does.
101. **The view at the photo's own size** is the held view's, with the
    same centre and pan and `zoom · pixelScale` screen pixels to each own
    pixel (what the zoom readout shows; a zoom within 10⁻⁶ of a whole
    number is that number, so 100 % is exactly 1). The kept part is the
    visible part a quarter wider on each side (at most 2.25 times its
    area), on even pixels; the tile, it and the apron, within the side
    limit, the tile budget (the held image's pixels) and a turned
    window's limit, the margin shrunk in eight steps as far as needed;
    none fits, no detail. The apron is measured at the photo's own size
    with its settings sent for a moment and the held ones put back, in
    one task.
102. **What starts and ends it:** a detail is looked for 200 ms after the
    last view change, never during a drag (`isInteractive`) or while a
    pointer is down on the view (`setViewGesture`), and after a full-size
    load. A view change whose visible part stays inside the kept part
    only moves the viewport; one that leaves it, or stops magnifying the
    held image, shows the held image at once. An edit that leaves the
    framing, straighten and crop alone is rendered on the tile (the
    size-scaled settings are sent at pixel scale 1 while it shows,
    `sizedFor`); one whose apron grows past the tile's shows the held
    image and a wider tile loads; a geometry change, editing the crop, a
    new photo or a full-size swap drop it.
103. **Reads of the held document, and `holdScreen`:** the histograms,
    Auto tone, the white-balance picker, previews, the Edit view's
    exports and the parity read set the tile aside and read the held
    document. On WebGPU those reads answer later, so without a hold the
    browser would show a frame of the held image between two of the
    tile's: `holdScreen` keeps the screen's frame while they run (a
    render composites and keeps the rendered image the statistics read,
    but draws nothing on screen), and the tile comes back on the next
    frame after the last of them, unless another starts first. A draw
    copied out of the canvas (previews, 8-bit exports) lets the hold go
    for its own render; the canvas, cleared by its resizing, is drawn
    again as the screen showed it. The Edit view reads the histogram only
    when no slider is dragged and previews only when settled, so no
    switch happens during a drag. The pixel readout reads the photo's own
    pixel under the pointer from the tile, with no switch.
104. **The source stays open** between detail loads (a RAW file's
    prepared plane and workers, or the browser's decode), not tied to one
    load's abort (a pan during a RAW prepare keeps it for the next tile),
    and is closed a minute after the last load, on a new photo and on
    dispose. The badge says "Loading full resolution…" for every detail
    load; the first for a photo is said in the live region too.
105. **The texture pool was left as it is.** Each switch resizes the
    document's three textures between the held image's size and the
    tile's; measured on this Mac's GPU, a histogram read with the
    detail shown (switch out, a held render, the read) takes 12 to 26 ms
    against 3 to 8 ms without it, which is no problem to fix.
106. **A photo larger than the GPU can edit does not go to Lopsy at all**
    (replaces 96, at the owner's word, in place of tiles in Lopsy). Lopsy
    keeps each layer as one texture on the same device, so it cannot open
    the photo at its own size, and a copy at the held size hid that it was
    reduced. `lopsyRefusal` (`src/app/lopsy-handoff.ts`) says so in one
    sentence, by the same threshold as everything else about oversized
    photos (`editableLimit`): "This photo is W × H pixels, larger than
    Lopsy can open on this device (N on a side)." An unknown size or limit
    lets it through, and a Lopsy document goes as its `.lopsy` (Lopsy then
    says itself if it cannot open it). `openInLopsy` refuses such a photo
    with that sentence as an error toast, so no path hands one over; the
    grid's More menu and the tile menu show the item off with the sentence
    as its hint, and the Single view's and the Edit view's buttons are
    drawn off but stay focusable (`aria-disabled`), with the sentence as
    tooltip and accessible description, and do nothing when pressed.
    `lopsyLongEdge` is gone: a photo that fits goes at its own size, as it
    did before this section. Lopsy refuses an image too large for it on
    its own side too, with a message over the canvas.

### Verified

On this machine's GPU (wgpu on Metal), with the tree of this section's
commits:

- `engine/tests/tiles.rs` (13 tests): a picture rendered whole and as a
  3 × 3 grid of tiles (kept parts on even coordinates, the middle one
  clear of every edge by more than its apron, the others touching each
  edge and corner), each tile its kept part plus the apron the engine
  reports, clipped to the picture, its layer filled band by band through
  the window upload. The assembled `compositeForExport`, 16-bit sRGB
  read (`exportPng16`'s) and `readHdrOutputF32` equal the whole's in
  every value, working space on and off, for: per-pixel stages only
  (apron 0); the areas (linear, and radial, inverted and rotated) with
  Finish's vignette and grain and the 8-bit dither (apron 0); noise
  reduction alone (26); sharpening alone (10); the large and small
  details alone (202); haze alone (202); every stage at once with an
  area layer's noise reduction, sharpening, Finish and look (466 on,
  264 off, at 1600 × 1100); and every stage at half pixel scale with an
  area layer's own haze and details too (449 on, 237 off). An apron of
  8 makes 860,174 (working space) and 573,641 values differ, by up to
  20,224 and 8,544 16-bit steps. A region set and cleared, or one that
  is the whole picture, leaves every export as it was; the tile loop
  gives back every texture; the window upload is the crop of the whole
  upload for row and column bands, and a band outside the window
  changes nothing.
- Without a region nothing moved: a temporary probe hashing every
  export (8-bit, 16-bit in each colour space, sized, HDR and sized
  HDR), the composite thumbnail, the scene statistics, the histograms,
  the kept rendered image and the live frame with the overlays, for 24
  documents (RAW or not, working space on or off, three levels of
  settings, two pixel scales), gave the same 24 lines of hashes built
  from origin/main and from this tree. The golden renders: every cell
  moved 0 steps. `render.rs` 63 passed (Finish and the areas on a region
  against their references among them), `hdr.rs` 17, the engine's unit
  tests 169, lopsy-core's unit tests 642 (the tile module's 7 among
  them), the command-line host's 14.
- `npm run wgsl:check`: 119 of 119 shaders compile on WebGPU
  (SwiftShader). Both wasm builds; the bundle check passes (wasm +0.91 %
  gzip, glue +2.72 %). Lint (no errors) and type-check.

**The app phase**, with the tree of its commits:

- `export-tiles.spec.ts`: the same photo and edit exported whole (no
  override) and in tiles (`?texture-limit=`) through the export
  renderer, the files compared. On this Mac's GPU (Chromium,
  `PHOTONAMOUS_GPU=hardware`), on WebGPU and on WebGL alike, every file
  is the whole's byte for byte: every stage at once with a crop and two
  areas, one with its own sharpening and noise reduction (3000 × 2000 at
  2048: 2 × 2 tiles, apron 466; the 16-bit PNG, the JPEG, the HDR PNG);
  per pixel and by position in a 3 × 3 grid (1500 × 1500 at 640; the
  Display P3 TIFF, the Display P3 8-bit PNG, the HDR JPEG); Rotate 90
  and Flip with noise reduction and sharpening (1 × 3, apron 30); a RAW
  file (an X-T5 RAF, cropped to 42 % × 44 % of its frame, at 2048: 2 × 3,
  apron 466). Straightened by 7° (2 × 2): the 16-bit PNG differs by at
  most 512 of 65535 and 0.55 on average, the JPEG by at most 10 and
  0.086 on average, no more along the tiles' edges (128, 5) than
  elsewhere. On SwiftShader (the suite's GPU; the numbers are the same
  on its WebGPU and its WebGL), in 16-bit steps unless said: every
  stage, the 16-bit PNG at most 1280 (where sharpening steepens an
  edge), 0.034 on average, 64 along the edges; the JPEG at most 11 8-bit
  steps, 0.006 on average; the HDR PNG at most 650, 0.023. The 3 × 3
  grid: the TIFF at most 32, 0.005; the 8-bit PNG one step at 126 of
  6.0 million values; the HDR JPEG's base at most 6 8-bit steps, 0.0008.
  Rotate and Flip at most 128, 0.023. Straightened, 384 and 0.40, the
  JPEG 9 and 0.062. The RAW file at most 240, 0.063. The fallbacks: an
  apron that leaves no workable tile, a tile made to fail
  (`__photonamousTiles.failAt`), and a cancel after the first tile each
  leave a small export from the held image exactly as it was before the
  run, the first two say so and export at the held size, the third
  stops with no file and no note.
- A Leica Q2 (8368 × 5584) on SwiftShader's 8192 (`edit-oversize.spec.ts`,
  no override): two tiles of 4184 × 5584 with no edit (4620 × 5584 with
  every stage, apron 436); straightened by 10°, one tile, the crop at its
  own size (6722 × 4486). Through the export renderer in the Edit
  harness, the first export loading the held image: with no edit, the
  JPEG 6.6 s, the 16-bit PNG 6.5 s, the TIFF 6.3 s, the HDR PNG 5.7 s,
  the HDR JPEG 8.6 s; with every stage 20.7, 19.5, 20.6, 19.2 and
  36.4 s, against 11.9, 10.5, —, 18.4 and 32.6 s for the same files at
  the held size, without tiles. The peak resident memory of the test's
  Chromium processes (the Edit view's engine holding the held image
  too): 9.7 GiB in tiles with every stage, 8.8 GiB at the held size.
- Without a region nothing moved: the engine's tests (tiles.rs now 15,
  with the assembly's files the whole's, byte for byte, and its
  refusals), render.rs 63, hdr.rs 17, the golden renders with the RAF
  samples, and `raw-parity.spec.ts` (not run in this phase's commits;
  the owner runs it). The composite reads that take a rectangle are
  called with the whole document's by every existing export; the final
  blit's no-region branch is its old seed.

**The detail at 100 %**, with the tree of its commits:

- `edit-detail.spec.ts`: the same photo, edit and view (100 % of its own
  size, panned) shown with `?texture-limit=` (the detail) and without
  (the whole render), the canvases compared. On this Mac's GPU, on
  WebGPU and on WebGL: every stage with a crop and an area with its own
  effects (4000 × 2600 at 3072, a tile of 2188 × 2176 with apron 466),
  Rotate and Flip (2600 × 1700 at 2048), and a RAF cropped (at 4096) are
  the same pixels; straightened by 7°, 1465 values differ, by at most 4
  8-bit steps. On SwiftShader (its WebGPU and WebGL alike): 154 values by
  at most 2, 180 by 1, 2292 by 1 and 90 by 1. The histogram is the same with the detail shown as
  without it; a pan inside the kept part loads nothing and one past it
  shows the held image at once, then a new tile; a tone edit renders on
  the tile and the details' apron loads a wider one; crop editing and
  the Edit view's export work on the held image and the detail comes
  back; a photo that fits never asks for one (`__photonamousDetail`).
- On this Mac's GPU (4000 × 2600 at 3072, every neighbourhood stage):
  the first detail load 60 ms on WebGPU and 73 ms on WebGL (the
  browser's decode at its own size included); a new tile after a pan
  under 1 ms of script, its pixels on the next frame; a RAW file's first
  load 555 ms (its prepare included). A switch either way is under 1 ms
  of script and one render of the other document; a histogram read in
  detail 12 to 26 ms against 3 to 8 ms; a settle (an edit to the
  previews) 1.29 to 1.32 s in detail and out of it alike, the previews'
  own 1.2 s wait most of it.
- A Leica Q2 on SwiftShader's 8192 (`edit-oversize.spec.ts`): at 100 %
  the detail loads once the held image is in (660 ms, the DNG's prepare
  in the workers included), and zooming further in stays inside it.
- Found while testing, and left as it is: a full-size load that lands
  after the view was zoomed keeps the zoom but centres the view again
  (`swapInLayer` refits before it puts the zoom back), for every photo.
  The spec sets its view after the full size is in.

### Not done

- **RAW detail loads render whole rows.** A band renders every column
  of its plane rows, so a tile a third of the frame wide renders about
  three times the pixels it shows; column-limited renders would need
  each format's band renderer to take a column range.
- **The detail on other hardware GPUs**, and on a display at another
  pixel ratio than 1, is unmeasured.
- **Straighten is not exact in tiles** (decision 88): the affine
  transform reads the window at coordinates computed from other numbers
  than the whole's. Making it exact would need the transform to compute
  a tile's positions as the whole's would, which its no-region path
  must not change.
- **Other GPUs' samplers.** Exact on this Mac's GPU, on WebGPU and on
  WebGL; SwiftShader leaks a 1/256 weight now and then (decision 98).
  No other hardware GPU has been run.
- **Left at the held size:** an HDR file between the held size and the
  photo's own (the sized HDR reads reduce on the tile's own grid), a
  layer from Lopsy, a RAW file the baked decode opens, a GPU without
  float targets, a full size that failed for memory. Edit in Lopsy is not
  offered for such a photo at all, not even at the held size (decision
  106). A RAW file the RAW interface refuses is only known to
  be refused when the export prepares it, so the Export dialog's line
  says it is exported a part at a time and the toast then says it was
  not. WebP and 16-bit PNG sources, and RAW orientations 5 to 8, have
  no e2e case (the window plan is unit-tested in every orientation).
- **A photo whose whole-picture blur image does not fit.** A blur
  through a smaller image builds it at the whole picture's size
  (decision 78): noise reduction's at a third, so a crop wider than
  about three times the GPU's limit fails that tile, and the export
  falls back to the held size.
- **Stages Photonamous does not use are not region-aware:** Lopsy's
  image adjustments' vignette (`filters/vignette.wgsl`, working space
  off), layer effects (glow, shadow, stroke: moved with the layer, but
  their reach is not in the apron), and the sized exports
  (`compositeForExportSized`, `readHdrOutputF32Sized`), which reduce the
  tile on its own grid. Tiles on 8-bit (no float) textures are untested.
- **Memory per tile** was not measured on a GPU, only as the resident
  memory of SwiftShader's processes (Verified). A tile holds the
  composite and two scratch textures, its layer, an area layer's copy of
  the composite while it runs, and a blur's two tile-sized textures (or
  the whole's smaller image, decision 78): about eight tile-sized
  half-float textures at the peak, with the held image's layer beside
  them (decision 86), and in the module the assembled pictures (8 bytes
  a pixel for the 16-bit files, 16 for HDR, 4 more for the gain map's
  SDR picture) and the RAW plane.

## 11. Canon and Nikon

Two more makers' files on the RAW interface of section 9: Canon's CR2,
and Nikon's NEF, uncompressed and compressed. Each decoder was written
apart from the other and then brought together with the app's side, a
review of the new parsers and camera matrices for four bodies. Decisions
are numbered on from section 10's (106 is the guard that replaced
decision 96).

### Done

- **Canon CR2** (`engine/core/src/cr2/`): full-size RAW of Bayer bodies,
  12 and 14 bit, one slice or several, frames of two or four components
  (a frame row holding two sensor rows), and the first frame of a
  dual-pixel file. The lossless JPEG is the DNG reader's (`container::ljpeg`),
  its samples placed into Canon's vertical slices.
- **Canon CR3** (`engine/core/src/cr3/`): the container is read (model,
  orientation, size, crop, RAW or C-RAW); the sensor data is not decoded
  and every file is refused with a sentence (decision 109).
- **Nikon NEF** (`engine/core/src/nef/`): uncompressed in every layout
  the samples have (16-bit words in either byte order, 12 and 14 bits
  packed high or low bit first), and compressed, lossless and lossy, 12
  and 14 bit (`nef/compressed.rs`).
- **The app:** `.cr2` and `.nef` import, show the camera's embedded JPEG
  on their tile, are labelled "RAW (Canon)" and "RAW (Nikon)", and open
  on the RAW path as an ARW does.
- **Camera matrices** for the Canon EOS 5D Mark III and 5D Mark IV and
  the Nikon D850 and Z 9 (decision 113).
- **A review of the new parsers,** and its fixes (decision 115).

### Decided

107. **A new format is written from the file itself and public
    standards** (TIFF 6, Exif, ITU-T T.81, ISO/IEC 14496-12), checked on
    real files against the camera's own embedded JPEG. No code and no
    table of another raw decoder is used, with the one exception of
    decision 108. Constants a file carries (Huffman tables in a JPEG
    stream, levels and white balance in a maker note) are the file's.
108. **Nikon's compressed NEF uses Nikon's published code tables.** The
    compressed data is a bare bitstream whose Huffman tables the camera
    never writes into the file. The owner decided (27 November 2026)
    that these are Nikon's values and may be taken from any source. The
    six tables and the layout of the bitstream were taken from dcraw
    (whose header frees all but its Foveon code for any use), and one
    fact about the newest lossy form (its codes span a quarter of the
    range) from LibRaw; the decoder is this codebase's own.
    `nef/compressed.rs` says so. The decision covers Nikon's compressed
    data and nothing else.
109. **Canon CR3's codec is not decoded.** The only exact public
    description of its bitstream is other decoders' code, which decision
    107 excludes, and Canon holds a patent on the method. A CR3 has no
    format id: `raw::sniff` answers none, and `prepare` refuses it by
    its container, saying whether it is RAW or C-RAW.
110. **A CR2's levels and colour filter are measured, not looked up.**
    Black is measured per 2 × 2 position on the masked border, white is
    the pile of clipped samples in the top half of the range (the top of
    the bit depth without one). The colour filter's layout comes from a
    table of the bodies our samples established (the 7D starts on green;
    the others on red); an unknown body is measured, black removed, and
    needs a clear margin, or takes the common layout and says so in the
    debug log.
111. **Nikon's white balance comes from the maker note's tag in the
    clear** (0x000C). The enciphered block newer bodies also write is
    not read. A file without the tag (the D70) is refused.
112. **A NEF without a crop tag is cropped where the camera's JPEG is:**
    the window is placed where the full-size preview lines up with the
    mosaic's green, searched over a bounded set of offsets. Centring it
    put a D7000's picture 24 columns off. This moved the D3's crop by a
    column, and its two uncompressed hashes with it.
113. **Camera colour for four bodies comes from matrices of our own**
    (`camera_colour::canon`, `camera_colour::nikon`), derived internally
    from publicly available sources and keyed by the exact `Model` each
    decoder looks up. Every other Canon and Nikon body opens with its
    white balance alone and the "colour is approximate" note, as a Sony
    body without data does. No matrix from any outside table.
114. **What import cannot tell apart imports, and says why on opening.**
    An sRAW or mRAW, a Medium or Small NEF and a High Efficiency NEF
    import with their preview; opening one shows the engine's sentence.
    A CR3 and an NRW are refused at import with the sheet's general
    line, as Sony's SR2 and SRF are: the app does not show the engine's
    reason there.
115. **The new parsers were reviewed as untrusted input,** by a reader
    who had not written them, and what it found was fixed with a test
    each: one TIFF IFD parse now copies at most the file's size of
    values (a 310 KB file could ask for a gigabyte; this was in the
    shared reader every format uses); a NEF's strips may not overlap;
    the baked decodes of NEF and ARW allocate fallibly; a CR2's preview
    is scaled by its long side, its offsets are checked for overflow,
    its white-balance gains for range and its two frame readings for
    agreement; a NEF's colour pattern must be a Bayer one; the preview
    the NEF crop search decodes, and the search itself, are bounded.
116. **A camera is named once in its details:** a model that starts with
    its maker's first word is shown as it is ("NIKON D850").
117. **The engine wasm's size budget was re-based** for the three
    decoders (+3.8 % raw), in its own commit.

### Verified

- Engine tests: 958 pass, in debug and in release with every sample
  folder. Every hash from before this section holds; new ones are
  recorded for 7 CR2 and 15 NEF samples (all CC0, raw.pixls.us).
- Against each camera's embedded JPEG, on every sample that opens: the
  size is the JPEG's, the pictures line up within a pixel, neutral
  surfaces are neutral, tone ranks the same, and slice, strip and row
  edges are no rougher than their insides (`cr2_decode.rs`,
  `nef_decode.rs` print the numbers). Damaged and cut files are refused
  or decoded, never a panic.
- Colour on ordinary photos against the camera's preview, with white
  balance alone and with the body's matrix: chroma goes from 0.60 to
  1.01 (5D Mark III), 0.48 to 0.95 (5D Mark IV) and 0.49 to 0.90 (D850).
  There is no CC0 photo from a Z 9 to check its matrix on.
- `e2e/raw-parity.spec.ts`: 25 fingerprints, the 20 from before
  untouched; two CR2s and three NEFs (one compressed, in portrait) are
  new, and WebGPU and WebGL agree on them bit for bit.
- The app's import specs (`import-cr2`, `import-nef`) and Lopsy's DNG
  and RAF imports (which share the TIFF reader) on both renderers.

### Not done

- **Canon CR3** (every Canon body since 2018), sRAW and mRAW, the second
  frame of a dual-pixel file, and Canon's lens corrections.
- **Nikon:** High Efficiency RAW (a licensed codec), Medium and Small
  RAW, NRW from compacts, a lossy file whose tables change part way down
  (no sample has one), the D70's whole-curve form (its white balance is
  not in the clear), lens corrections, Picture Controls.
- **A NEF's white level** is the top of its range on uncompressed files;
  a body whose clip is lower would keep clipped highlights below white.
- **The compressed NEF decoder** would shift by 64 on a table symbol
  whose shift equals its size; no table in use has such a symbol.
- **Colour for every other body:** white balance only, with the note.
- **The reason a CR3, NRW, SR2 or SRF is refused** never reaches the
  import sheet.
- **A portrait CR2** has no sample, so its preview and orientation path
  is untested.

---

## 12. When the 8-bit chain can go

The 8-bit develop chain (`develop-stages.ts`'s 'legacy' path: Lopsy's
image adjustments through `recipe-to-adjustments.ts`, the 256-entry
curves table, the old Color by hue and grading, `limitForLegacy`, and
in the engine the four legacy shaders, their CPU references, the
branches on `working_space.is_none()` and the setters doubled for it)
now serves only a GPU without float render targets. The code would be
much simpler with the baked decode as that device's only fallback. The
2 December review's decision D4 keeps it for now, on this condition.

**Delete it, in one cut, when all three hold:**

1. **Few use it, measured.** Under 1 % of Edit-view opens over 30 days
   in a row run on the 8-bit path. That needs the develop path counted
   (a dimension on an Edit-view event in `@lopsy/tracking`); until it
   is, the share is unknown and the chain stays. Or, instead of the
   measure: every browser the app supports (Safari 16.4 and its peers,
   decision D14) offers float render targets on every GPU it runs on.
2. **What such a device gets instead is built.** It opens a photo from
   the baked decode, says in one sentence that this browser cannot edit
   it in full, and leaves the recipe untouched, so the photo edits as
   it should on another device. Its exports are the baked picture.
3. **The tests move with it.** The specs that open `?develop=no-float`
   (`edit-arw`, `edit-dng`, `edit-oversize`, `export-color-fallback`,
   `raw-parity`) test the new fallback instead, and the legacy shaders'
   reference tests go with the shaders.

**Until then:** a new develop feature may act on the linear path only
and leave its control without effect on the 8-bit path, as Edge
Fringing, the profile's Amount and the camera calibration do; it need
not get an 8-bit twin.

## 13. Three-channel gain maps

Built 4 December 2026. The HDR JPEG's gain map had one gain per pixel,
on luminance (decision 14). A colour the HDR view keeps and the
ordinary picture pales (a deep blue sky whose blue is near twice white
while its luminance is half of it) then came back from the file as the
pale colour made brighter: blue 1.33 where the HDR view has 1.91. The map
now has a gain per colour channel. Decisions are numbered on from
section 11's.

### Done

- `lopsy_core::gain_map` computes a gain per channel, in the base's
  colour space, and its metadata holds each channel's range, gamma and
  offsets (seventeen numbers across to JavaScript, `VALUES_LEN`).
  `gain_map_jpeg` writes the ISO 21496-1 metadata with the multichannel
  flag and three sets of channel values, and the `hdrgm` XMP with each
  per-channel value an ordered array of three. There is no
  single-channel path left: a neutral picture's three channels are
  equal, which a JPEG stores at about the cost of a grey one.
- `lopsy_core::jpeg_encode`, a baseline JPEG encoder written from ITU-T
  T.81, encodes the map with its three channels at full resolution
  (4:4:4), in the encoder's worker (`GainMapResult.toJpeg`). The map no
  longer goes through the browser's canvas.
- The export frame mixes an HDR file's picture with the frame as
  sRGB-encoded values, as the SDR picture does (`lopsy_core::frame::blend`),
  which removed a ring of large gains along a film edge (decision 124).

### Decided

118. **The HDR JPEG always carries a three-channel map.** No setting:
    the cost is a few per cent of the file, and one behaviour is
    simpler to explain. (Seamus's go-ahead, 4 December, on the
    prototype's files on his HDR display.)
119. **The maths runs in the base's colour space**
    (`use_base_colour_space`). A map computed in Display P3 as the ISO
    alternate colour space was read correctly by ImageIO and Chromium,
    but Core Image applied it in the base's space, which turned red
    negative in the sky.
120. **Each channel's SDR and HDR offsets are equal:** 1/64, raised by
    the most negative value that channel takes in the HDR picture (a
    colour outside sRGB). With only the HDR offset raised, a reader at
    part headroom shifted the picture by the difference: red went
    negative and the dark parts were tinted.
121. **The headroom (`HDRCapacityMax`) is the HDR picture's brightest
    channel in stops,** not the largest gain: with a raised offset a
    channel the SDR picture holds near 0 can have a large gain and a
    small value (3.4 stops on the real photo below, against a picture whose
    brightest channel is 1.7 stops), and most displays would have
    applied only part of the map.
122. **The map is encoded 4:4:4 by the engine,** not by the browser.
    Chromium and WebKit encode a canvas at 4:2:0 below quality 1, and
    at quality 1 the map was eight times larger. Measured on a real
    photo's export (a deep blue sky with contrails and a red bridge, not
    one of the samples) through macOS ImageIO, Core Image and Chromium against the HDR
    PNG of the same export, within four pixels of a hard edge: 4:2:0 put
    24 % to 28 % of those pixels more than 10 % off in a channel (46 %
    along the contrails in ImageIO), with magenta and lime fringes at
    the aircraft and the bridge tower; 4:4:4 put 18 % to 19 %, the same
    as the browser's quality 1. Elsewhere both are under 1.3 %.
123. **A JPEG encoder of our own, not a crate.** The `jpeg-encoder`
    crate is licensed "(MIT OR Apache-2.0) AND IJG", and the IJG terms
    ask for an acknowledgement in the documentation of anything
    distributed as executable code; the encoder needed (baseline, one
    scan, 4:4:4, tables of the standard's Annex K, Huffman tables made
    per picture by Annex K.2) is a few hundred lines from the standard,
    tested against the engine's existing decoder.
124. **The frame's soft edge is mixed as encoded values in the HDR
    picture too** (its own commit). Mixed in linear light there and as
    sRGB-encoded values in the SDR picture, a film edge's soft edge was
    up to two stops brighter in the HDR picture; a real export with a
    film edge had a ring 4 to 6 pixels wide whose gains
    set the file's headroom to 1.86 stops, so a display with less
    headroom applied about half of the sky's small lift.
125. **The map stays half size** and its quality is the base's.

### Verified

On that real photo with its edit, exported at 2117 × 1434 with a film edge
(the e2e harness, Chromium on WebGPU), sky top left, linear sRGB (the
HDR view: 0.093, 0.509, 1.906):

| Reader | This branch | Main |
|---|---|---|
| ImageIO, decode to HDR | 0.090, 0.499, 1.891 | 0.260, 0.504, 1.346 |
| Core Image, expandToHDR | 0.089, 0.503, 1.911 | 0.259, 0.508, 1.360 |

(The framed file's point is a little further into the sky; unframed, at
2116 × 1410: ImageIO 0.093, 0.509, 1.890, Core Image 0.092, 0.508,
1.912.) The headroom is 1.65 stops framed and 1.63 unframed (main: 1.84
framed, set by the ring); the largest gain is blue's, 1.44 stops, at the
aircraft's exhaust, 240 map pixels from the frame. The file is 547 KB
against main's 482 KB framed (+14 %) and 529 KB against 506 KB unframed
(+4.5 %): the map is 109 KB against 44 KB and 80 KB. Chromium reads the
same through its canvas with `CanvasGlobalHDRHeadroom`, which
`e2e/export-hdr.spec.ts` uses to check every export's colour.

### Not done

- What a person sees on an HDR display: Preview, Safari, Chrome's and
  Brave's `<img>`, Android. Only numbers were read here; Firefox and SDR
  displays show the base, as before.
- Readers that use only the Ultra HDR XMP and not ISO 21496-1 (older
  Android) are untested with three-item arrays; Google's format allows
  them but advises one channel where possible.

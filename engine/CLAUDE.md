# Lopsy engine — development rules

The Rust rendering engine. The web app that embeds it is in
`apps/lopsy-web/` (rules in `apps/lopsy-web/CLAUDE.md`, including how the
app syncs its state to the engine, undo snapshots and masks). The
repository's map and the rules that apply everywhere are in the root
`CLAUDE.md`. The migration this layout came from is
`docs/engine-migration-plan.md`.

Feature code must not add raw GL calls outside `engine/src/gpu/webgl/`,
the WebGL backend: `apps/lopsy-web/scripts/check-gl-debt.mjs` (part of
`pnpm run lint`) fails on any GL type or call named anywhere else, and the
context is private to `gpu/`.

## Layout

The rendering engine is a Cargo workspace in `engine/`. The engine crate
itself (`lopsy-engine`, with no host) is at its top; `core/` is CPU-only
(`lopsy-core`); `hosts/wasm/` is the browser host that `wasm-pack` builds
(`lopsy-wasm`); and `shaderc/` (`lopsy-shaderc`) runs only in the engine's
build script:

```
engine/
  core/             # lopsy-core: pure Rust utilities (no web dependencies)
    src/
      blend.rs        # Blend mode math
      brush.rs        # Brush dab geometry
      color.rs        # Color space conversions
      colorimetry.rs  # Colour spaces as numbers: the gamuts (Gamut), primaries, whites, transfer curves,
                      # the matrices between spaces (Mat3 in f64, RowMat3 as f32 row-major), the extended
                      # sRGB curve, Rec. 709 luminance; the develop chain, ICC profiles and conversions share it
      working_space.rs # The develop working space: the input step and the display encoding's CPU references
      cct.rs          # Correlated colour temperature and tint of a white point, and back
      camera_colour.rs # Camera matrices for bodies whose files carry none they can use
      container/      # The containers RAW files are stored in: tiff.rs (the TIFF IFD reader every
                      # format uses) and ljpeg.rs (lossless JPEG, for DNG, ARW and CR2)
      raf/            # RAF decode: the baked import, and linear camera RGB for the develop chain
                      # (X-Trans and Bayer); Fujifilm's film looks, base curves, white balance presets;
                      # lens.rs: its lens tables as the lens pass's radial curves
      dng/            # DNG decode: the baked import (mod.rs), linear camera RGB (linear.rs),
                      # and camera colour by the DNG specification's method (camera_color.rs)
      arw/            # Sony ARW reader (lossy, uncompressed, lossless; the SR2 block) onto raw::bayer;
                      # measured colour for the bodies with data, camera_colour's matrix or Sony's
                      # (approximate) otherwise; lens.rs: its lens tables as the lens pass's radial curves
      cr2/            # Canon CR2 reader (lossless JPEG in slices; levels and colour filter measured
                      # from the sensor data) onto raw::bayer
      cr3/            # Canon CR3: the container read (boxes, metadata, tracks); its codec is not
                      # decoded, so the RAW interface refuses a CR3 with a sentence
      nef/            # Nikon NEF reader (uncompressed, and compressed lossless and lossy) onto
                      # raw::bayer; camera_colour's matrix or white balance only
      raw/            # One RAW interface over raf/, dng/, arw/, cr2/ and nef/: sniff, prepare and describe,
                      # bands, binned view, white balance in recipe units (the raw… exports); and what
                      # every format shares: band.rs (bands and their halo), plane.rs (the prepared plane
                      # and its band and binned renders), demosaic.rs (the Bayer demosaic every 2×2
                      # format takes: GBTF green, MLRI red and blue, band-exact within its REACH),
                      # highlights.rs (clipped channels reconstructed), bayer.rs (ARW, CR2 and NEF:
                      # one PreparedBayer, defaults, baked decode and adapter), settings.rs (the develop
                      # settings and profiles), stage.rs (the RAW step's CPU reference), standard.rs
                      # (the Standard curve), preview.rs (the opening exposure matched to the camera's
                      # preview); scaled.rs: the frame reduced band by band, for a GPU whose textures
                      # are smaller; window.rs: the bands for one window of the frame at its own size (tiles)
      area_resample.rs # Area (box) downscale of RGBA f32 at any scale, band by band, bit-identical to whole
      tone.rs         # The develop tone step (scene to rendered) and its curve's shoulder
      film_look.rs    # A profile's film look in the tone step: the curve per channel and on
                      # luminance, mixed, then colour by hue in OkLab (raf/film_looks.rs: Fujifilm's)
      monochrome.rs   # A file shot in a camera's monochrome mode, said the same way for every format
      scene_tone.rs   # Tone on scene data: the tone sliders and masks, a monotone map in stops
      scene_white.rs  # Auto white balance of a photo that is not RAW: its neutral, measured before edits
      look.rs         # Colour in OkLab, colour grading, curves and colour curves (hue, lightness) on rendered linear data
      curve.rs        # Curves through the recipe's points sampled into the look pass's tables (point and colour curves)
      develop_params.rs # A photo's develop settings as one value, set whole (`setDevelopParams`)
      mask/           # Composed masks: components combined in order, brightness and colour ranges
                      # on the photo before any edit, smoothed on request; strokes.rs: brush coverage,
                      # of use to any tool, and strokes that follow edges
      detail.rs       # Noise reduction, sharpening, and local contrast and haze on encoded values
      defringe.rs     # Defringe: purple and green (axial) fringes beside strong edges, found by OkLCh hue,
                      # held back where the hue fills the neighbourhood, moved toward the non-fringe colour
      denoise.rs      # The working space's noise reduction: an edge-avoiding à-trous filter on luminance
                      # and chroma, scaled by the photo's noise (noise_profile) through its camera matrix
      noise_profile.rs # A RAW file's sensor noise measured from its own samples (variance a·x + b per
                      # colour, into the develop defaults' `noise`), and how each demosaic spreads it
      linear_detail.rs # Large and small details on log luminance, haze on scene data
      tile.rs         # A document as one rectangle of a larger picture: regions, the whole's blur grid
      spots.rs        # Spot fixes: clone and heal, their reach for tiles, and the automatic source
      lens.rs         # The lens pass's model and reference: warp, fall-off, gain map, radial curves, manual sliders,
                      # tile windows; perspective and straighten come in its homography (toSource)
      frame_geometry.rs # A photo's frame geometry: the perspective's tilt, the homographies (toSource and back),
                      # turned bounds, the picture's outline, the inner rectangle and the crop the document is
      perspective_lines.rs # Automatic perspective: straight edges (LSD-style), their upright and level
                      # families, each family's vanishing point and how precisely it is known
      output.rs       # The develop output step: roll-off, gamut mapping, transfer, dither
      gain_map.rs     # An HDR JPEG's gain map: a gain per colour channel, its metadata; gain_map_jpeg.rs
                      # writes the file (ISO 21496-1 and Ultra HDR), jpeg_encode.rs the map's 4:4:4 JPEG
      icc/            # ICC profiles (versions 2 and 4) of RGB and CMYK printers, from the specification: matrix/TRC,
                      # mft1, mft2, mAB and mBA tables, wtpt, desc, gamt; hardened like the decoders
      print_preview.rs # A print preview: a profile's round trip baked into a 3D table, its gamut measure, its CPU reference
      frame.rs        # The export frame: a photo on a canvas with a background, a border and a film edge
      output_sharpen.rs # Output sharpening of an export's photo at its exported size (unsharp mask on encoded luma)
      watermark.rs    # A watermark over an export's photo, and the export photo pass's whole CPU reference
      compress.rs     # RLE compression for undo snapshots
      layer.rs        # Layer descriptor types (GlowDesc, ShadowDesc, etc.)
      pixel_buffer.rs # crop_to_content_bounds, pixel utilities
      sparse.rs       # Sparse pixel storage (from_sparse, to_sparse)
      flood_fill.rs   # Bucket fill algorithm
      selection.rs    # Selection mask operations
  shaderc/          # lopsy-shaderc: build-time only, WGSL -> GLSL ES 3.00 through naga
  hosts/
    wasm/           # lopsy-wasm: browser host, wasm-bindgen exports only
      src/
        lib.rs            # Engine handle, createEngine, a few CPU helpers
        api/              # One export per command; each is a single call
    cli/            # lopsy-cli: the `lopsy` binary, the engine on a native GPU with no browser
  Cargo.toml        # The workspace, and the lopsy-engine crate
  build.rs          # Translates the shaders and embeds the built-in brushes
  tests/            # Render tests and golden renders on a native GPU (`--features native`)
  src/              # lopsy-engine: the engine. No #[wasm_bindgen] anywhere
    commands/         # What a host can ask for: plain Rust in, Result<_, String> out
    photo/            # A photo editor's photo layer: made from a kept copy of the framed image by Straighten,
                      # perspective and the lens pass (resample, restore, a tile's window)
    host.rs           # Logging, clock and "the GPU is gone", installed by the host
    task.rs           # `Cx`: lends the engine to an async command one poll at a time
    imaging/          # Adjustments and filters as passes over a source texture; no layers
    engine.rs         # EngineInner struct: holds all GPU state
    document/         # What makes an image a document. Works on the layer stack
      compositor.rs     # Per-frame compositing pipeline
      layer_manager.rs  # Texture upload/read/duplicate for layers
      filter_gpu.rs     # Applies an imaging operation to a layer (selection, write-back)
      selection_gpu.rs  # Selection mask GPU operations
      effect_cache_gpu.rs # Cached glow, shadow and stroke images per layer
      overlay_renderer.rs # Grid, rulers, marching ants, brush cursor
      paint/            # Tools that put pixels on a layer
        brush_gpu.rs      # Brush & eraser dab rendering (GPU)
        stroke_finish_gpu.rs # What is done to a whole brush stroke: wet edges, light on thick paint (off unless the brush asks)
        wash_gpu.rs       # Wash strokes that merge while wet (off unless the brush asks)
        clone_stamp_gpu.rs # Clone stamp per-dab rendering
        dodge_burn_gpu.rs # Dodge/burn tool
        gradient_gpu.rs   # Linear/radial gradient rendering
        shape_gpu.rs      # Shape rasterization (rect, ellipse, polygon)
      text/             # Font decoding, shaping, glyph atlas, text rendering
    gpu/
      pass.rs         # The pass layer: the only way feature code draws
      shader.rs       # The typed shader list and the compiled programs
      uniforms.rs     # Typed uniform structs (`uniforms!`) and their checks
      params/         # One uniform struct per shader, grouped like shaders/
      pool_policy.rs  # Which free textures both texture pools keep, and the bound on them
      shaders/        # WGSL source files (see below)
      webgl/          # The WebGL2 backend: the only code that names WebGL
        context.rs      # WebGL2 context wrapper, extension detection
        texture_pool.rs # Texture allocation, RGBA8/RGBA16F (R16F/RG16F for `Channels`), upload/read
        framebuffer.rs  # FBO pool for render-to-texture
        state.rs        # The bound framebuffers, scissor and write mask as set, so a pending clear restores them unasked
        program.rs      # Shader compilation, linking, uniform upload
        pass.rs         # What a pass does to the WebGL context
      read.rs         # `Read<T>`: a readback the backend completes when it can
      loss.rs         # Engine ids, and why a freed engine never reports a lost device
      wgpu/           # The wgpu backend, compiled in place of webgl/ by
                      # `--features wgpu`: the same modules as webgl/, plus
        read.rs         # texture -> buffer -> mapped bytes, as a `Read`
```


### Key Shaders

Every shader is WGSL. `include/` holds the code shaders share.

```
gpu/shaders/
  blend.wgsl              # Layer compositing (all blend modes, mask sampling)
  final_blit.wgsl         # Composite → screen (viewport transform; no clamp, for an HDR canvas)
  blit.wgsl               # Texture-to-texture copy
  brush/
    brush_dab_*.wgsl      # Brush dab: circle, alpha tip, colour tip
    eraser_dab.wgsl       # Eraser dab with selection mask support
    wet_edge.wgsl         # A whole stroke's paint moved to its rim
    stroke_light.wgsl     # Light on a stroke's paint, by how thick it lies
    clone_stamp.wgsl      # Per-dab clone with bounds checking
    dodge_burn.wgsl       # Dodge/burn dab
  effects/
    glow.wgsl             # Inner/outer glow (distance field based)
    shadow.wgsl           # Drop shadow
    separable_edt.wgsl    # Stroke effect band (two-pass Euclidean distance)
    stroke_apply.wgsl     # Stroke effect ring from that band
  filters/
    adjustments.wgsl      # Exposure, contrast, highlights, shadows, whites, blacks
    vignette.wgsl         # Vignette effect
    gaussian_blur.wgsl    # Weighted taps along one axis, at most 63 a side: a Gaussian, or any wide kernel
                          # over box_blur's averages (imaging/filters/blur.rs, `Taps`)
    box_blur.wgsl         # Average along one axis, at most 63 texels a side
    invert.wgsl, hue_sat.wgsl, sharpen.wgsl, noise.wgsl, posterize.wgsl, threshold.wgsl
  gradient/
    gradient_linear.wgsl, gradient_radial.wgsl
  develop/                # Photonamous' develop chain (src/develop/mod.rs lists them)
    raw_develop.wgsl      # RAW stage: linear camera RGB → sRGB (or scene Rec. 2020)
    working_space.wgsl    # Input step, and into and out of the display encoding
    tone.wgsl             # Tone pass: scene → rendered, linear Rec. 2020 (tone sliders, masks, profile;
                          # a profile's film look through include/film_look.wgsl, as raw_develop.wgsl)
    look.wgsl             # Look pass: OkLab colour, colour grading, curves, colour curves on rendered linear data
    output.wgsl           # Output step: rendered → the screen's or a file's space
    frame.wgsl            # The export frame, over the canvas or round an export's read (not a stage)
    export_photo.wgsl     # An export's photo: output sharpening, then a watermark, before the frame (not a stage)
    lens.wgsl             # Lens: the photo's layer resampled through straighten, perspective and the lens model,
                          # fall-off and gain map as a gain, prefiltered where perspective reduces (not a stage)
    noise_reduce.wgsl, local_contrast.wgsl, detail_sharpen.wgsl, blur_axis.wgsl
    denoise_guide.wgsl, denoise_first_level.wgsl, denoise_level.wgsl, denoise_finish.wgsl
                          # Noise reduction with the working space (2n): the guide, the à-trous levels
                          # (both through include/denoise_level.wgsl) and the finish
    defringe_guide.wgsl, defringe_window.wgsl, defringe_apply.wgsl
                          # Defringe (2f): the guide, the windows (contrast and each band's share; across, then
                          # down) and the correction, through include/defringe.wgsl
    luminance_stats.wgsl  # What the linear local contrast and haze blur: log-luminance moments, the veil
    local_contrast_log.wgsl # Large and small details on rendered linear data (working space on)
    haze.wgsl             # Haze on scene data, before the tone pass (working space on)
    color_mixer.wgsl, areas.wgsl, area_layer.wgsl, finish.wgsl, clip_warning.wgsl
    gamut_warning.wgsl    # Screen only, before the output step: grey where a proof space cannot hold the colour
    print_preview.wgsl    # Screen only, before the gamut warning: the photo through a printer's ICC profile (a baked 3D table)
    area_mask_build.wgsl  # A composed area's mask: its components combined into its channel of a mask texture
    stroke_segments.wgsl  # Brush strokes as exact coverage, up to 16 segments a draw (develop/strokes.rs)
    stroke_edges.wgsl     # The same for a stroke that follows edges: coverage kept to what is like the brush's centre
    mask_guide.wgsl       # A composed mask's guide: OkLab of the reference, 3 × 3 texels a pixel
    mask_refine.wgsl      # A smoothed range's first pass, across the row (the build pass takes the second)
    solid.wgsl            # One value, for a blended or write-masked fill (the stroke raster's fold and clear)
    spot.wgsl             # One spot fix (clone, or heal through a membrane on a ring round it), laid over the composite
```

### The Photonamous develop chain

`src/develop/mod.rs` is the map: the stage order (the lens resample of
the photo's layer before it is composited, RAW develop, noise
reduction, local contrast and haze, image adjustments, colour mixer, areas
and each area's layer, sharpening, finish, then the screen-only views; with
the working space, noise reduction, defringe and haze on scene data, the tone pass,
local contrast, the look pass, the areas' layers, sharpening, finish,
output), where each pass lives, the
JS API, and the deviations from `docs/photonamous-spec.md` 6.10. Rules:

- Every stage is off (`None`) by default, and then the composite is
  byte-identical to Lopsy's. Keep it that way.
- What a host sets for one photo is `engine.develop` (`develop::state::DevelopState`),
  reset in one place (`DevelopState::reset`, from `clear_all_layers`). A
  stage only the working space runs (tone, look, monochrome mix, curves,
  defringe) keeps its settings inside `WorkingSpace`: its setter fails
  without the working space, and turning it off drops them. Ways of
  viewing that outlive a document (the HDR view, the screen's space, the
  print preview) stay on `EngineInner`.
- The working space (`develop::working_space`, `setDevelopWorkingSpace`)
  is a per-document opt-in that Photonamous turns on and Lopsy never does.
  With it the image is unclamped linear Rec. 2020 from the RAW (or input)
  step to the output step. Tone (the tone sliders and the areas' built-in
  ones, through their masks) runs on scene data in the tone pass, and
  colour, grading and curves on rendered data in the look pass
  (`lopsy_core::scene_tone`, `lopsy_core::look`, set with `setDevelop…`);
  Lopsy's image adjustments, the old colour by hue and the old areas pass
  do not run at all then. Noise reduction (`lopsy_core::denoise`, on the
  linear data as it is, scaled by the photo's own noise), defringe
  (`lopsy_core::defringe`) and haze run on
  scene data before the tone pass (`develop::chain::enter_working_space`;
  a live frame keeps their result while nothing it is made of changes,
  `develop::scene_cache`), and large
  and small details on rendered data after it (`lopsy_core::linear_detail`;
  `setDevelopParams`' `detail` and `localContrast` drive them). Sharpening and
  finish, whose arithmetic assumes sRGB-encoded values, take the rendered
  composite and carry it into that encoding and back inside their own
  passes, negatives kept (`u_space`); only an area layer's noise reduction
  still runs between conversions of the whole composite
  (`develop::chain::LINEAR_STAGES`, each stage's `space`). Without it
  nothing changes: the document runs `LEGACY_STAGES`, and the render tests
  that predate the working space hold that.
- **Failures.** Every step of the chain returns a `Result`
  (`develop::chain`): the live frame logs a failure and goes on, so the
  screen still shows a picture; an export fails at the first, so no file
  is written without a stage it asked for. What the composite holds
  (layers, scene, rendered, display, output) is kept in
  `EngineInner::composite_space` and checked in debug builds where each
  step begins. Readbacks that are statistics
  (histogram, pixel readout) read the output rendered for sRGB, never the
  screen's space.
- Every stage has a CPU reference in `lopsy-core` (`raf::develop`,
  `detail`, `denoise`, `defringe`, `linear_detail`, `color_mixer`, `areas`, `mask`, `spots`, `finish`, `working_space`, `tone`, `film_look`, `scene_tone`, `look`,
  `output`, `print_preview`). Change a shader and its
  reference together; the tests compare them.
- **Camera colour.** The RAW step takes a white-balance gain (`wbRatio`)
  and a camera matrix (`camToRgb`, to linear sRGB, carried on to Rec.
  2020). For a RAF the matrix is one daylight matrix per sensor
  generation (`camera_colour` for X-Trans 4 and 5, a table in `raf` for
  the rest) and Kelvin is a readout fitted through the camera's
  calibration whites for illuminants A and D65, which the file carries
  beside its own presets (`raf::wb_presets`); nothing about it follows
  the white balance. For a
  DNG the matrix comes from the file's own calibration by the DNG
  specification's method (`dng::camera_color`: two illuminants
  interpolated by inverse colour temperature, forward matrices or Bradford
  to D50) and is recomputed on the CPU for each white balance, and Kelvin
  and tint are real (`cct`); the app sends `wbRatio` and `camToRgb`
  together. The tests on real DNGs read `LOPSY_DNG_SAMPLES`
  (`core/tests/dng_develop.rs`, `--release`), and `dng_baked_hash.rs`
  pins both DNG decodes bit for bit. A Sony ARW from a body with measured
  data (`arw::colour`) takes the DNG method. Any other follows the RAF
  model, one fixed matrix and `wbRatio` as gains: the body's matrix in
  `camera_colour` when it has one, otherwise Sony's `ColorMatrix` from
  the file's SR2 block, which is only part of the camera's colour, so
  the decode says its colour is approximate. The tests on real ARWs read
  `LOPSY_ARW_SAMPLES` (`core/tests/arw_decode.rs`, `--release`). A Canon
  CR2 or Nikon NEF carries no matrix: one from a body in `camera_colour`
  (`canon`, `nikon`, by IFD0's exact `Model`) takes that matrix, any
  other its white balance alone, and its decode says its colour is
  approximate; Kelvin and presets are absent. Their tests read
  `LOPSY_CR2_SAMPLES`, `LOPSY_CR3_SAMPLES` and `LOPSY_NEF_SAMPLES`
  (`core/tests/cr2_*.rs`, `cr3_container.rs`, `nef_*.rs`, `--release`).
  The RAW interface refuses with a sentence a CR3 (its codec is not
  decoded), a Canon sRAW or mRAW, a High Efficiency, Medium or Small NEF,
  a NEF whose white balance is not in the clear (the D70's) and a COOLPIX
  NRW.
- **Camera calibration and the profile's Amount**
  (`lopsy_core::camera_calibration`) come beside the RAW develop settings
  in `setRawDevelop`'s JSON (`calibration`, `profileAmount`) and act on
  the working space only: the calibration's matrix (the working space's
  primaries moved in hue and saturation, white kept) follows `camToRgb`
  in the RAW step, its shadows tint follows the exposure there, and the
  Amount blends the tone step's profile part with the colour before it.
  Absent or at their defaults, nothing is composed or blended.
- **Camera profiles the user adds** (`lopsy_core::dcp`, from the DNG
  specification only) are untrusted files: `CameraProfile::parse` caps
  the size and every table, checks every count against the file and
  every number for finiteness, and refuses with a sentence. Their
  matrices give `camToRgb` per white through `dng::camera_color`
  (`cameraProfileWhite`, with the photo's `asShotGain` from the RAW
  description); their hue/saturation map and look table run in the tone
  pass from one float texture (`setDevelopCameraProfile`,
  `develop::camera_profile`), the map first on scene data, the look
  table inside the Amount; their tone curve is the base curve. On a
  photo whose opening exposure was matched to the camera's preview (the
  description's `matchedMedian`), that curve takes the exposure at
  which it renders the same median (`raw::look::exposure_for_curve`,
  `rawExposureForCurve`), not the opening exposure, which belongs to the
  opening curve; elsewhere the profile's offset adds to the file's
  baseline exposure. A
  profile's embed policy is honoured: `dcp::policy_allows`
  (`cameraProfileUsableOn`) says whether it may be used on a photo of a
  format, on a DNG always and on anything else only with "no
  restrictions", and the host asks it before offering or applying one.
  Tests write their own profiles (`dcp::test_writer`); `tests/render.rs`
  compares the pass with `dcp::table_reference` and `tone_reference`,
  and `core/tests/dcp_real.rs` reads a folder of real profiles
  (`LOPSY_DCP_SAMPLES`) and checks each one's exposure on the real
  photos of its camera.
- Develop shaders compile lazily through `ShaderPrograms::<name>()`, never
  in `compile_all`.
- **Tiles.** A document can be one rectangle of a larger picture
  (`setDocumentRegion`, `develop/tile.rs`, `lopsy_core::tile`; the
  stage map's "Tiles" says what each stage does with it). A stage that
  depends on where a pixel is reads it through `include/region.wgsl`
  (`wholePoint` for a position, `blurUv` for a blurred texture), and its
  CPU reference takes the region (`…_reference_at`). A stage that reads
  neighbours adds its reach in `lopsy_core::detail` (or
  `linear_detail`) and to `develop::tile::apron`. With no region the
  shaders take the branch that is today's arithmetic: keep new
  arithmetic behind that branch. `tests/tiles.rs` assembles tiles and
  compares them with the whole bit for bit. An encoder that takes a
  whole picture runs on one the engine assembles from the tiles' kept
  parts (`develop::assembly`), read straight into it, so the pixels
  never cross into the host.
- **The export frame** (`setExportFrame`, `develop/frame.rs`,
  `lopsy_core::frame`) is drawn after the output step and only where an
  export or its preview asks: over a canvas of the frame's size, and round
  each whole-document export read. It takes the photo at the size of its
  rectangle and never resamples it, so a framed export's photo is the
  unframed export's at that size. Its geometry comes from the host as
  numbers; what a pixel shows depends only on its own position, so a
  preview and a full-size export agree. `tests/frame.rs` compares the
  shader with the reference; the canvas's side is compared in the browser
  (`apps/photonamous/e2e/export-frame.spec.ts`).
- **The export's photo** (`setExportSharpen`, `setExportWatermark`,
  `develop/export_photo.rs`, `lopsy_core::output_sharpen`,
  `lopsy_core::watermark`) is output sharpening and a watermark, drawn on
  an export's photo at its exported size, after the resize and before the
  frame: on the canvas, where the final blit draws into a texture with its
  dither off and the pass adds that dither (`include/dither.wgsl`) after
  its own work, and in every export read, a tile's included. The mark is
  an image the host draws, kept in a texture the engine owns until it is
  cleared, and placed in the whole photo's pixels; the sharpening's reach
  adds to a tile's apron. The HDR read is encoded for the arithmetic and
  decoded after. Unset, every path is byte-identical to one without it.
  `tests/export_photo.rs` compares the shader with the reference.
- Screen-only views (overlays, clipping and gamut warnings, the print preview, mask view) run only in the
  live `compositor::composite`, never on an export path, and a test checks
  that exports are byte-identical with them on.
- `tests/render.rs` compares every stage's shader with its reference on
  a real GPU (`--features native`), with a tolerance each test explains.
  The CPU side stores its blurs and results as half floats, both ways a
  GPU may round them, so a mean difference of more than a few 16-bit
  steps is a real disagreement: fix the side that is wrong, do not widen
  the tolerance. Without a GPU adapter these tests (and `tiles`, `golden`,
  `hdr`, `frame`) return early and pass; CI has none, so they run only on
  a machine with a GPU. `LOPSY_REQUIRE_GPU=1` makes a missing adapter a
  failure, and each binary prints at exit how many tests ran on a GPU
  (`tests/support/gpu.rs`).
- A decoder checks header sizes before allocating from them
  (`lopsy_core::decode::DecodeLimits`: `PNG_LIMITS`, `RAW_LIMITS`), and
  allocates large buffers with `try_reserve`.
- `raw::prepare` refuses with a `RawError` (a kind and today's sentence);
  `rawPrepare` throws it with a `code`. The decoders below it return
  sentences, sorted by the phrases they use ("not enough memory", "not
  supported", "exceeds"): keep using them.
- The `core/tests` that decode real files find their folders through
  `tests/support/samples.rs`: unset, a test notes it and passes;
  with `LOPSY_REQUIRE_SAMPLES=1` a missing folder fails it, for a local
  gate that means to decode real files.
- `core/tests/fuzz_parsers.rs` (ignored) mutates sample files through
  the RAW, DCP and ICC parsers; run it after changing a parser (its
  header says how).

### Golden renders

`tests/golden.rs` develops real RAF files through the whole chain on a
native GPU (decoded as Photonamous decodes its working image, binned to a
512-pixel long edge) with a fixed set of settings, and compares a
fingerprint of each result (with the working space on, rendered for
sRGB, as Photonamous renders it), the mean R, G and B of a 12 × 8 grid of
cells, with the one stored in `tests/golden/<file>.txt`. A cell channel
more than 256 of 65535 off fails, and the message names the file, the
settings and each cell that moved. The RAF files are not in this
repository: point `LOPSY_RAF_SAMPLES` at a clone of
`theseamusjames/sample-raf-images`; without it the test notes that and
passes.

```bash
cd engine
LOPSY_RAF_SAMPLES=/path/to/sample-raf-images cargo test -p lopsy-engine --features native --test golden
# Rendering changed on purpose: make the fingerprints again
LOPSY_RAF_SAMPLES=/path/to/sample-raf-images LOPSY_GOLDEN_UPDATE=1 cargo test -p lopsy-engine --features native --test golden
```

A change that moves how a photo renders must come with its new
fingerprints, in the same commit.

### Adding an engine function JS can call

Write the logic as a function in `engine/src/commands/` that takes
`&mut EngineInner` and plain Rust values, then add a one-line
`#[wasm_bindgen]` export in `engine/hosts/wasm/src/api/` that calls it. An export
never holds logic, and nothing in `lopsy-engine` outside `gpu/` names
`wasm_bindgen`, `web_sys` or `js_sys`: log through `host::log` and read the
time with `host::now_ms`.

A command that reads pixels back cannot return them directly: WebGPU has
no synchronous read. It returns a `gpu::read::Read<T>` (use `map` to work
on the pixels), or, when it needs the engine again after the read, it is
an `async fn` that takes a `task::Cx` and owned arguments and borrows the
engine with `cx.with(|engine| ...)`, re-checking that what it read is
still there before writing. Its export is declared with `readback_export!`
(`engine/hosts/wasm/src/readback.rs`) and wrapped in `asyncReadback` in
`wasm-bridge.ts`: pass `'any-time'` only for a read whose result changes
nothing in the document (a thumbnail, the eyedropper).

On WebGL a read answers at once, blocking on whatever the GPU still has
queued. An export declared with `deferred_readback_export!` instead runs
its command inside `gpu::deferred`: the read goes into a pixel-pack buffer
behind a fence (`gpu/webgl/read.rs`) and the export answers later, as on
WebGPU. Both a pass's `read_back` and a texture's `read_rgba`,
`read_rgba_u16` and `read_rgba_f32` take that path inside it. Use it only
for reads nothing inside the engine waits on (the thumbnails, the lazy
mask read, and Photonamous' statistics and pickers: the histograms, the
pixel readout, Auto's scene reads, the white-balance and range pickers,
the spot source and perspective's lines), and type the export with
`answersLater` (`wasm-bridge.ts`, or Photonamous' `src/engine/wasm.ts`).
`-> Result<T>` throws its error; `-> T` answers `T::default()`.

### Hosts

A host is what embeds the engine: it starts it and calls `commands/`.
`hosts/wasm` is the browser's. `hosts/cli` is a second, and shows what a
host that is not a page needs: `GpuContext::headless()`, a `Host` for
logging and time, and a `block_on` that polls. It is a workspace member
but not a default one, because it turns on the engine's `native` feature
and cargo would then build every other member's engine with it too: build
and test it with `-p lopsy-cli`.

### Shader uniforms

A shader declares every non-sampler uniform in one struct, `Params`, and
`gpu/params/<family>.rs` holds the matching Rust struct, declared with
`uniforms!`: field `layer_offset` feeds member `u_layerOffset`, in the same
order with the same types. A pass
is created with that struct, or `()` for a shader that only samples:

```rust
engine.pass(&engine.shaders.posterize, PosterizeParams { levels: 4.0 })
    .texture("u_tex", src)
    .draw(Target::Texture(dst));
```

Adding or changing a uniform means editing both structs together; `cargo test` fails when they differ. A new shader is listed in
`typed_shaders!` in `gpu/shader.rs`. There is no way to set a uniform by
name.

### Shader source: WGSL

Shaders are written in WGSL; the WebGL backend runs GLSL generated from
them. `lopsy-engine`'s build script runs every `.wgsl` file under
`gpu/shaders/` through `lopsy-shaderc` (naga) and `gpu/shader.rs` embeds
the generated GLSL with `translated!("<path>")`. The conventions, which
the translator checks:

- One fragment entry point, `fs_main(@location(0) uv: vec2<f32>) ->
  @location(0) vec4<f32>`. It may take `@builtin(position)` as well or
  instead.
- Uniforms in one struct named `Params`, at `@group(0) @binding(0)`, with
  members named as the Rust struct expects (`u_layerOffset`). Textures and
  samplers follow. Read `params.u_x` member by member; do not pass the
  struct to a function.
- A texture `u_tex` with its sampler `u_tex_sampler`. A pass binds it as
  `"u_tex"`.
- Shared code goes in `gpu/shaders/include/<name>.wgsl` and is spliced in
  with `//#include <name>`.
- `Params` cannot hold `array<f32, N>` or `bool`: pack floats as
  `array<vec4<f32>, N/4>` (`Vec4Array::from_floats`) and use `i32` for a
  switch. Avoid swizzle assignment and one texture used with two samplers.
- After a return or `discard` that depends on the pixel, sample with
  `textureSampleLevel(..., 0.0)`. No texture has mipmaps, so it reads the
  same texels. A texture read only with `textureLoad` needs no sampler.
- Constants fold at higher precision than f32. Where an expression of two
  literals is not exact (`1.0 / 2.4`, `1.0 - 0.8`), type one operand
  (`1.0 / f32(2.4)`) so it folds as the GPU would compute it.
- WGSL's `%` truncates; for GLSL's `mod` write `x - y * floor(x / y)`.
- A choice made when the shader is compiled, not per pixel, is a
  `//#if NAME == n` branch, built once per value listed in `VARIANT_SETS`
  in `lopsy-shaderc`. `blend.wgsl` is built once per blend mode this way.

`pnpm run wgsl:check` compiles every shader's WGSL with headless Chromium's
WebGPU, which is stricter than naga; CI runs it. Run it when you add or
change a `.wgsl` file.

### Build

```bash
cd engine && wasm-pack build hosts/wasm --target web --out-dir ../../../packages/engine-web/pkg
```

Output goes to `packages/engine-web/pkg/` (gitignored generated files; the build scripts are that package's, `@lopsy/engine-web`). Both apps import it as `@lopsy/engine-web/pkg/lopsy_wasm`; Lopsy's bridge, `apps/lopsy-web/src/engine-wasm/wasm-bridge.ts`, re-exports typed functions from it, and Photonamous' is `apps/photonamous/src/engine/wasm.ts`.

### Compositor Pipeline (`compositor.rs`)

Each frame: clear composite FBO → for each visible layer: render behind-effects (outer glow, drop shadow) → blend layer texture onto composite (with mask, blend mode, opacity) → blend active stroke texture → render mask edit overlay → render above-effects (inner glow, stroke) → apply image adjustments (exposure/contrast/vignette) → final blit to screen with viewport transform.

When only the viewport (or channel mask) changed, `render` skips all of that and runs just the final blit (`compositor::present`) from the existing composite texture: those setters set `needs_present`, not `needs_recomposite`. A host whose composite takes the GPU several display frames can draw a frame in two: `render_picture` composites a changed document without drawing the screen, and `show_picture` draws that picture on the screen later, whatever has changed since (Photonamous does, `apps/photonamous/src/engine/gpu-work.ts`). Anything that writes the composite texture outside `composite()` (export, single-layer bake) must set `needs_recomposite`.

Effect images (glows, shadow, stroke) are cached per layer in the live compositor (`effect_cache_gpu.rs`, policy in `engine/core/src/effect_cache.rs`) and replayed until the layer's content generation, position, opacity, mask state or effect settings change. The content generation is bumped by `mark_layer_dirty(id)`, so **every layer- or mask-texture writer must call `mark_layer_dirty` with the id it wrote** — a writer that doesn't leaves stale effects on screen and a composed mask's brightness or colour range measured on the old pixels (`develop::masks` keeps a range until something stage 1 is made of changes). Export and Rasterize Layer Style never use the cache. The live compositor also scissors each layer blend (`blend_layer_rect_onto_target`) and effect blend (`EffectOut::clip`) to its rectangle — exact because the blend shader passes the destination through outside the source; seamless wrap keeps the full pass.

### FP16 / Wide Gamut

- `texture_pool.rs` detects `EXT_color_buffer_float` and uses `RGBA16F` textures when available.
- A pass that writes only one or two values draws into a texture of fewer channels (`acquire_channels`, `gpu::Channels`): `r16float` or `rg16float` (WebGL: `R16F`, `RG16F` where they can be drawn into, four channels otherwise and in an 8-bit pool). Sharpening's blurred luminance is one channel, the detail statistics and their blurs two. Only a four-channel texture is uploaded to or read back.
- `engine-state.ts` sets `drawingBufferColorSpace = 'display-p3'` on capable displays (Lopsy). Photonamous never touches the canvas's context: it asks the engine (`commands::gpu`: `setDrawingBufferSpace`, `drawingBufferSize`, `hasFloatTargets`, and `markGpuWork`/`isGpuWorkDone` for its frame pacing).
- With the develop working space on, the output step renders the live frame for the space `setScreenOutput` last said (sRGB or Display P3, SDR) before the final blit; the final blit's dither is the screen's only dither. While the canvas really is HDR (`screenIsHdr`) and the HDR view is on (`setDevelopHdr`), it renders for the HDR canvas instead: highlights above white up to a peak, sRGB curve extended past 1 (`develop/mod.rs`, "The screen"). `readHdrOutputF32` is the HDR picture for a file.
- `final_blit.wgsl` passes values through without clamping. On the wgpu engine the canvas is HDR (`rgba16float`, extended tone mapping) while the display is (`screen-output.ts`, `setScreenOutput`), and the document's own adjustments then keep what they push above white (`OverWhite::Kept`). Without the working space everything else in the pipeline is 0..1: `docs/hdr-support.md` lists what HDR editing would need.

### Commands

```bash
# From the repository root. ALWAYS use pnpm run for the wasm builds, never wasm-pack directly
pnpm run wasm:build
pnpm run wasm:build:wgpu   # the wgpu backend, into packages/engine-web/pkg-wgpu
pnpm run wasm:test         # cargo test: every default member, on the WebGL configuration
pnpm run wasm:test:wgpu    # the wgpu backend's Rust tests and the command-line host's, on this machine's GPU
pnpm run wgsl:check        # every shader's WGSL through headless Chromium's WebGPU

# The command-line host: each PNG through the engine on the native GPU, results in out/
cd engine && cargo run -p lopsy-cli -- --op blur=8 --op invert --out out photo.png
```

//! The Photonamous develop chain: the GPU stages that turn a document's
//! composite into the developed picture, and the RAW stage that starts it.
//! Start here; each stage's maths lives in its CPU reference in `lopsy-core`.
//!
//! # Stage order
//!
//! Every stage is `None` (or off) by default; then nothing runs and the
//! composite is byte-identical to Lopsy's. Each pass reads the composite,
//! draws into scratch A, and scratch A then becomes the composite: the two
//! swap their textures and framebuffers (`compositor::commit_scratch_a`),
//! bit for bit what a copy back gave, with no copy. The chain is
//! run by [`chain::run`] (stages 2–9) for the live frame and every export
//! alike; stages 3–9 are its tables (`LEGACY_STAGES` without the working
//! space, `LINEAR_STAGES` with it), and 2n, 2f, 2h and 2t its entry to the
//! working space (`chain::enter_working_space`). Every step returns a
//! `Result`: the live frame logs a failure and goes on, an export fails at
//! the first.
//!
//! **The working space.** A document that asks for it
//! (`setDevelopWorkingSpace`, [`working_space`]; Photonamous does for every
//! photo, Lopsy never) holds unclamped linear Rec. 2020 float from stage 2
//! (or 2i) to stage 11: "scene" data before the tone step, "rendered" after
//! it (1.0 is white, above it HDR headroom). The column "space" says what
//! each stage reads and writes then; without the working space every stage
//! reads and writes sRGB-encoded values in sRGB primaries, as it always has,
//! and stages 2i, 2n, 2f, 2h, 2t, D, D′ and 11 do not run.
//!
//! | # | Stage | Space (working space on) | Pass | Shader (`gpu/shaders/`) | CPU reference (`lopsy_core::`) |
//! |---|---|---|---|---|---|
//! | 1L | Lens: the photo's layer resampled before the layers are composited — the file's or the manual distortion, each colour plane at its own place (fringes), fall-off and the file's lens shading (gain map) as a gain, the file's model a DNG's polynomials or a RAF's radial curves; perspective (keystone) and Straighten join the same resample. Not a compositor stage: a layer operation, as straighten is | camera RGB (RAW) or the photo's encoding | `document::layer_transform_gpu` (`TransformParams::Lens`) | `develop/lens.wgsl` | `lens::lens_reference` |
//! | 1 | Layers composited | camera RGB (RAW) or the photo's encoding | `document::compositor` | `blend.wgsl` | — |
//! | 1m | Composed masks built, only while an area is composed (kind 2): the guide first when a mask reads round its pixels (OkLab of the reference, 3 × 3 texels a pixel, once a run), then each one's brushes rastered into an atlas (kept while runs raster, deleted after the first that does not; a stroke that follows edges keeps to what is like the reference under the brush's centre, on the guide), each smoothed range's first pass (a joint bilateral across the row on the guide) into its slot, then its components combined into its channel of a mask texture, ranges measured on this stage's composite through the reference decode (a RAW photo's as-shot matrix and baseline exposure, or the input decode), a smoothed one's second pass down the column. Kept until its mask, the document's size or region changes; one with a range or a stroke that follows edges also until anything stage 1 or the reference decode is made of changes (the layers, their pixels and masks, the background), and is built on every run while a stroke, float, preview, mask edit, adjusted group or layer effect is in use | reads stage 1 | [`masks`], [`strokes`] | `develop/mask_guide.wgsl`, `develop/stroke_segments.wgsl` or `develop/stroke_edges.wgsl`, `develop/solid.wgsl`, `develop/mask_refine.wgsl`, then `develop/area_mask_build.wgsl` | `mask::Mask::render` (`Mask::value` per pixel), `mask::strokes::fold_following`, `mask::smooth_range` |
//! | 2 | RAW develop (a RAF or a DNG). Working space off: white balance, camera matrix, exposure, saturation, highlight desaturation, base curve, sRGB. On: white balance, camera matrix to Rec. 2020 followed by the camera calibration's matrix (its primaries moved, when it moves them), exposure, the calibration's shadows tint (`lopsy_core::camera_calibration`), nothing else. A DNG's matrix comes from its own calibration and is recomputed on the CPU for each white balance (`dng::camera_color`). Its input is the decode workers' demosaic: Markesteijn's for an X-Trans RAF, `dng::demosaic` (GBTF green, MLRI red and blue) for every Bayer format | camera RGB → scene | this module | `develop/raw_develop.wgsl` | `raf::develop::develop_reference`, `raf::develop::scene_reference_with` |
//! | 2i | Input step, a photo that is not RAW: decode sRGB or Display P3 to linear Rec. 2020, no curve (rendered equals scene) | encoded → scene | `chain::enter_working_space` | `develop/working_space.wgsl` | `working_space::input_reference` |
//! | S | Spot fixes, each in order: the pixels under its circle or brushed stroke replaced, feathered and at its opacity, by those its source offset away (clone), or by those plus the difference between the shape's surroundings and the source's, carried in smoothly (heal: a membrane, the harmonic interpolation of the differences on a ring round the shape, in closed form). Every spot reads the image as it was before the first, so none takes another's fix. Here, before noise reduction and everything else, because a spot is a fix of the photo itself: a dust spot or a blemish is removed from the scene data it is part of, and every later stage (noise reduction's statistics, haze's veil, the tone pass's statistics, sharpening) then sees the fixed photo. After 2 and 2i, so the source and its place are in the same space, linear for a RAW photo; without the working space, right after stage 2 on its encoded values | scene (display without the working space) | [`spots`] | `develop/spot.wgsl` | `spots::spots_reference` |
//! | 2n | Noise reduction on scene data. **Working space on only**: an edge-avoiding à-trous wavelet filter on luminance and two chroma differences, five B3-spline levels (steps 1 to 16; fewer at a reduced size), each tap's weight set by its difference in standard deviations of the photo's own noise there (the RAW file's measured profile through the camera matrix and the demosaic's spread, or a nominal one for a photo that is not RAW); luminance detail taken per level, chroma from the last level scaled to follow each pixel's luminance (so grain keeps the surface's colour) and mixed in; nothing clamped | scene | [`denoise::apply`] | `develop/denoise_guide.wgsl`, `develop/denoise_first_level.wgsl`, `develop/denoise_level.wgsl` (both `include/denoise_level.wgsl`), `develop/denoise_finish.wgsl` | `denoise::denoise_reference` |
//! | 2f | Defringe on scene data. **Working space on only**: purple and green fringes (axial chromatic aberration, which the lens pass's plane scaling cannot move) taken out near strong edges. A guide of log luminance and each band's fringe weight (OkLCh hue within the band's range, by the cosine to its centre, times a gate on relative chroma); windows across and down: the contrast in stops within the edge reach (5 full-resolution pixels times the pixel scale) and each band's mean weight within three reaches (its share); then each pixel whose strength (edge test × amount × weight × protection by share, an object of that hue filling the box being no fringe) is above 0 has its OkLab a, b moved toward its non-fringe neighbourhood's colour at its own lightness (16 taps at one and two reaches), never gaining chroma; every other pixel comes back bit for bit | scene | [`defringe`] | `develop/defringe_guide.wgsl`, `develop/defringe_window.wgsl` (twice), `develop/defringe_apply.wgsl` (`include/defringe.wgsl`) | `defringe::defringe_reference` |
//! | 2h | Haze on scene data. **Working space on only**: the blurred darkest channel is the veil, taken away softly with exposure compensation (or a veil of the neighbourhood's light added) | scene | [`detail::apply_haze`] | `develop/luminance_stats.wgsl`, then `develop/haze.wgsl` | `linear_detail::statistics`, `linear_detail::haze_reference` |
//! | 2t | Tone pass (the scene statistics are read just before it, after 2n and 2h). First tone on scene data: the photo's Exposure, Temperature and Tint (not RAW: the RAW step has a RAW photo's), Contrast, Highlights, Shadows, Whites and Blacks, with each area's Exposure, Temperature, Tint, Contrast, Highlights, Shadows and its layer's Whites and Blacks blended in through its mask; a gain, then the tone map on luminance in stops. Before all of it, a camera profile the user added runs its hue/saturation map on the scene data (`develop::camera_profile`, `lopsy_core::dcp`). Then a RAW photo's profile: an added profile's look table, saturation and the base curve with its shoulder above 1 (no highlight desaturation: the decode reconstructs clipped channels), blended with the colour before it by the profile's Amount (`lopsy_core::camera_calibration`; at 1 not blended). A photo that is not RAW runs it only when tone on scene data has something to do | scene → rendered | [`tone`] | `develop/tone.wgsl` | `dcp::table_reference` (the map), `scene_tone::scene_tone_reference`, then `tone::tone_reference` |
//! | D | Into the display encoding, before the first `Display` stage of a run of them that draws: sRGB primaries, sRGB curve extended past 0..1 | rendered → display | `compositor::convert_composite` (from `chain`) | `develop/working_space.wgsl` | `working_space::to_display_reference` |
//! | 3 | Noise reduction. **Working space off only** (on: 2n) | display | [`detail::apply_noise_reduction`] | `develop/noise_reduce.wgsl` | `detail::noise_reduce_reference` |
//! | 4 | Working space off: haze, large and small details on encoded values. On: large and small details only (haze is 2h), on log luminance in stops, each radius's detail shrunk by its neighbourhood's variance, one gain on all three channels | display (off); rendered (on) | [`detail::apply_local_contrast`] (off), [`detail::apply_local_contrast_linear`] (on) | `develop/local_contrast.wgsl` (off); `develop/luminance_stats.wgsl`, then `develop/local_contrast_log.wgsl` (on) | `detail::local_contrast_reference` (off); `linear_detail::statistics`, `linear_detail::local_contrast_log_reference` (on) |
//! | 5 | Image adjustments: tone, colour, curves, levels, colour grading. **Working space off only** | display | `imaging::adjustments` | `filters/adjustments.wgsl` | — (Lopsy's) |
//! | 6 | Colour by hue, on sRGB-encoded values. **Working space off only** | display | `compositor::apply_color_mixer` | `develop/color_mixer.wgsl` | `color_mixer::color_mixer_reference` |
//! | 6L | Look pass. **Working space on only**: Saturation and Vibrance (each area's Saturation and its layer's Vibrance blended in through its mask) and Color by hue in OkLab, or in their place black and white with a mix (each pixel's grey, from OkLab lightness or Rec. 2020 luminance, moved by the mix at its OkLab hue); colour grading, curves (4096-entry float tables) through the sRGB curve on Rec. 2020 primaries, then the colour curves in OkLCh (hue by hue, saturation by hue, lightness by hue on periodic 4096-entry tables, saturation by lightness; the hue-keyed ones fade out below a chroma, so greys and near-neutral noise stay); unclamped | rendered | [`look`] | `develop/look.wgsl` | `look::look_reference` (`bw_mix::mono_pixel`, `look::color_curves_pixel`) |
//! | 7 | Areas' built-in adjustments (linear and radial masks). **Working space off only**: with it they act in 2t and 6L | display | `compositor::apply_areas` | `develop/areas.wgsl` | `areas::areas_reference` |
//! | 7b | Each area's layer, through its mask. Working space off: stages 3–6, 8 and 9 again with the area's own settings. On: 6L with the area's Color by hue, grade and curves on rendered data, then its 3 inside D and D′, its haze (2h's maths) and its 4 on rendered data, then its 8 and 9 inside D and D′ (one D and D′ round all of 3, 8 and 9 when it has no local contrast or haze) | display (off); rendered, with its own D and D′ (on) | `compositor::apply_area_layers` | those stages' shaders, then `develop/area_layer.wgsl` | `areas::area_layer_reference` (the mix) |
//! | 8 | Sharpening | display | [`detail::apply_sharpening`] | `develop/detail_sharpen.wgsl` | `detail::sharpen_reference` |
//! | 9 | Finish: shaped vignette, grain | display | `compositor::apply_finish` | `develop/finish.wgsl` | `finish::finish_reference` |
//! | D′ | Back from the display encoding, after the last of 3–9 that drew | display → rendered | `compositor::convert_composite` (from `chain`) | `develop/working_space.wgsl` | `working_space::from_display_reference` |
//! | 11 | Output: highlight roll-off, gamut mapping, the target's transfer curve, dither for 8 bits; for the screen (the space `setScreenOutput` said; the HDR canvas with the HDR view's peak while the screen is HDR and the view on) or the file (SDR, or linear Rec. 2020 up to a peak for an HDR file) | rendered → target | [`output`] | `develop/output.wgsl` | `output::output_reference` |
//! | E | The export's photo (exports and their previews only, after 11 and any resize, before the frame): output sharpening, a Gaussian unsharp mask on encoded luma with a soft limit, then a watermark laid on source-over at its place in the whole photo; on the canvas, the final blit's dither after them | the file's or screen's encoding (linear for the HDR read: encoded and decoded round it) | [`export_photo`] | `develop/export_photo.wgsl` | `output_sharpen`, `watermark::export_photo_reference` |
//! | 10 | Screen only, after 11: sharpening mask view (in place of 8), area mask overlay, clipping warning (at white, or at the peak in the HDR view) | screen | `compositor` (live frame) | `develop/detail_sharpen.wgsl`, `develop/areas.wgsl`, `develop/clip_warning.wgsl` | `areas::overlay_reference` |
//! | 10g | Screen only, just before 11: gamut warning (`setGamutWarning`). **Working space on only**: a flat middle grey where an SDR file in the proof space (sRGB, Display P3 or Adobe RGB (1998), whatever the screen is) cannot hold the colour, judged after 11's SDR roll-off; 11 then renders the grey for the screen | rendered | `compositor::apply_gamut_warning` (live frame) | `develop/gamut_warning.wgsl` | `output::gamut_warning_reference` (`output::out_of_gamut`) |
//! | 10p | Screen only, just before 10g: print preview (`setPrintPreview`, `showPrintPreview`). **Working space on only**: each colour, after 11's SDR roll-off, looked up in a 33³ table baked from a printer's ICC profile (`lopsy_core::icc`; to the device through the chosen intent, back through the colorimetric table, with the paper's white and the ink's black or not), so 11 renders what the print would show; with its warning, a flat middle grey where the printer cannot make the colour (the profile's `gamt`, else a round trip of more than CIEDE2000 3) | rendered | `compositor::apply_print_preview` (live frame) | `develop/print_preview.wgsl` | `print_preview::print_preview_reference` |
//!
//! An area's mask, wherever it is read (2t, 6L, 7, 7b's mix and 10's
//! overlay), is a linear or radial gradient evaluated in the shader, or for
//! a composed area (kind 2) the value 1m built, read at the pixel's own texel
//! (`include/area_mask.wgsl`, `areaMaskAt`); invert and amount follow for
//! both.
//!
//! The spot stage (S) is drawn as one pass per spot, scissored to its
//! bounds and laid onto the composite with `Blend::OverKeepAlpha`, reading
//! a copy of the composite in scratch A; its reach, the largest spot's
//! ring and source offset, adds to a tile's apron (`spots::reach`). The
//! automatic source (`findSpotSource`) reads stage 1, like the pickers.
//!
//! Blurs for stages 2h, 3, 4 and 8 are `develop/blur_axis.wgsl`, separable up
//! to σ = 4 working pixels and box-downscaled first above that
//! ([`detail`]). Radii are in full-resolution pixels times a `pixelScale`
//! (working width / full width), so the reduced working image and the
//! full-size export blur over the same part of the picture. Stage 2n blurs
//! nothing that way: its levels read texels at integer steps
//! (`lopsy_core::denoise`), the steps scaled by the same `pixelScale`.
//!
//! With the working space, the stages that still assume sRGB-encoded
//! values (8, 9 and an area layer's own 3, 8 and 9) run between D and D′,
//! once each way for each run of consecutive ones that draw, and not at all
//! when none does; 4, 6L and 7b work on rendered data
//! ([`chain::LINEAR_STAGES`], each stage's `space`). Noise reduction
//! (2n) runs on the scene linear data as it is, before haze (2h) and the
//! tone pass. The image adjustments (5), the old colour by hue (6)
//! and the old areas pass (7) do not run at all then, so nothing clamps the
//! image to sRGB any more and the output step maps whatever gamut it
//! reaches (`output::source_gamut`). Sharpening (8) and finish (9) still
//! clamp negative encoded values to 0 and keep the rest of a value above 1;
//! noise reduction (2n, and an area layer's 3) keeps negative values with
//! the working space.
//!
//! **Exports.** The 16-bit exports (`exportPng16`, `exportTiff16`) run stages
//! 1–9. The 8-bit `compositeForExport` and Flatten run 1–9 except 5:
//! they never applied the document's image adjustments in Lopsy, and that
//! is unchanged. Stages 10 and 10g never reach an export. With the working space,
//! each export ends with stage 11 for its file's space: the 16-bit ones for
//! their `colorSpace` (0 sRGB, 1 Display P3, 2 Rec. 2020), not dithered; the
//! 8-bit one for sRGB, dithered when the photo is RAW; Flatten for sRGB, not
//! dithered (it is copied at the layer's precision).
//!
//! **The export frame.** Not a stage of the chain: an export or its preview
//! can be drawn in a frame (`setExportFrame`, [`frame`],
//! `lopsy_core::frame`), a canvas of the photo's size or a fixed one with a
//! background, a border with rounded corners, and optionally a film edge.
//! It is drawn after stage 11, in the file's encoding, by
//! `develop/frame.wgsl`: over the canvas after the final blit, which then
//! places the photo in the frame's rectangle whatever the viewport says
//! (`compositor::present`), and round the picture each whole-document
//! export read gives (`compositor::read_in_frame`), which is then the
//! canvas's size. The photo's pixels are the export's own: the frame never
//! resamples them. A tile's reads and the live composite are never framed.
//!
//! **The export's photo.** Not a stage of the chain either: an export can
//! be sharpened for its output and watermarked (`setExportSharpen`,
//! `setExportWatermark`, [`export_photo`], `lopsy_core::output_sharpen`,
//! `lopsy_core::watermark`), at its exported size, after stage 11 and any
//! resize and before the frame, by `develop/export_photo.wgsl`. On the
//! canvas the final blit draws into a texture with its dither off and the
//! pass draws that to the screen, with the photo's rectangle where the
//! blit put the document and the blit's dither added after
//! (`include/dither.wgsl`, the one formula), then the frame over it as
//! before; every whole-document export read (`compositor::read_in_frame`)
//! runs it on the picture before the frame, and a tile's reads on the
//! tile's document before its rectangle is read
//! (`compositor::read_export_rect`). Reads add no dither. The HDR read is
//! linear: the pass encodes it with the extended sRGB curve for the
//! arithmetic and decodes it after. Unset (the default), nothing draws it
//! and every path is as it was.
//!
//! **The screen.** With the working space, the live frame's output step
//! renders for the screen (`output::live_settings`). While the screen
//! really is HDR (wgpu, `setScreenOutput` asked for it and the canvas could
//! be made `rgba16float` with extended tone mapping: `screenIsHdr`) and the
//! HDR view is on (`setDevelopHdr`, on by default at a peak of 4), it
//! renders for the HDR canvas: Display P3 or sRGB primaries as the screen
//! is, the sRGB curve continued past 1, highlights rolled off from white
//! toward the peak (`lopsy_core::output`, step 1). Otherwise, the HDR view
//! off included, it renders the SDR output for the screen's space, which
//! an HDR canvas shows with 1.0 at its SDR white. Nothing after the output
//! step clamps: the area overlay mixes toward red, the clipping warning
//! replaces a pixel, the final blit passes values through (it dithers only
//! an 8-bit screen), and every texture on the way is half float. The gamut
//! warning (10g) runs just before the output step instead, on rendered
//! data, so its grey is rendered for the screen like any other colour; it
//! judges against its proof space's SDR file, not the screen, HDR or not.
//! On WebGL the HDR request is ignored and `screenIsHdr` is false.
//!
//! **HDR files.** `readHdrOutputF32` runs the 8-bit export's chain at the
//! document's size and then stage 11 for linear Rec. 2020 up to a peak, and
//! reads it as f32: the HDR picture `encodePqPng` and `computeGainMap`
//! take, with `compositeForExport` as the gain map's SDR picture.
//! `readHdrOutputF32Sized` and `compositeForExportSized` are the pair at a
//! smaller output size (`compositor::render_export_sized`): the same chain
//! at the document's size, stopped before stage 11; the rendered linear
//! image box-reduced on the GPU (`thumbnail_box.wgsl`, which averages each
//! output pixel's whole footprint in premultiplied colour, through smaller
//! images first past 128 texels a pixel); then stage 11 on the reduced
//! image. Both pictures of one size come from the same reduced image, so
//! the gain map between them holds. Sharpening, grain and the blurs are
//! rendered at full size and reduced with the rest, as the resized 8-bit
//! export (a full-size export scaled down by the canvas) has them.
//!
//! **Lens.** Stage 1L runs where Straighten runs, on the photo's own layer
//! before anything is composited: the app re-renders the layer from its
//! kept copy of the framed image through the layer transform
//! (`beginLayerTransform`, `prepareLayerTransformTarget`,
//! `compositeLayerTransformLens`, `dropFloat`), and with a lens correction
//! or perspective that one resample is the lens pass, which also turns the
//! picture for Straighten and corrects its perspective, so the photo is
//! interpolated once. Fall-off and fringes belong with the RAW data: the
//! layer holds linear camera RGB for a RAW photo, so the gain and each
//! plane's place act on it; a layer that holds encoded values (not RAW, or
//! the 8-bit fallback) is decoded for the gain and encoded again, and not
//! at all when there is no gain (perspective or Straighten alone). The
//! spaces (`lopsy_core::lens`): S, the oriented frame, where the lens model
//! lives; F, framed, S after Rotate and Flip, what the kept copy holds; Q,
//! squared, F after perspective, in the same pixel box; T, turned, Q after
//! Straighten about the box's centre, what the layer holds afterwards; D,
//! the document, T cropped. Forward, a photo goes lens correction, Rotate
//! and Flip, perspective, Straighten's turn, crop; the pass runs it
//! backwards per destination pixel of T: `toSource`, a homography the host
//! builds (the turn undone, then the perspective undone; affine with
//! Straighten alone; the engine knows nothing of the perspective's model,
//! only the map), gives the framed source pixel, the lens model moves each
//! plane to where it is on the sensor, and a Catmull-Rom read (4×4 texels
//! by `textureLoad`, clamped to the nearest 2×2's range) takes it, times
//! the gain: the file's radial fall-off, Vignetting, and the file's gain
//! map (lens shading, a grid of colour gains read bilinearly where the
//! plane is on the sensor, or at the corrected position when the file
//! applies it after its warp). A file whose lens data is tables of radius
//! knots (a RAF's) gives radial curves instead of polynomials: a scale per
//! plane at the destination radius and a gain at the sensor radius, 64
//! samples each, linear between them (`lens::LensCurves`). A pixel whose
//! source is outside F, or behind the homography's horizon, is
//! transparent. Where a projective `toSource` reduces the picture, the
//! pixel is prefiltered: the mean of that whole read, curves included, at
//! three positions along each reduced axis, spread with the reduction from
//! 0 (`lens::prefilter_steps`), premultiplied by alpha so the corrected
//! picture's edge is antialiased; an affine `toSource` takes one position,
//! as before. The map's gains come beside the settings and go up as a small
//! half-float texture for the call, freed after it. The frame keeps its
//! size: the file's warp is applied as the file gives it and manual
//! Distortion is scaled to keep the frame filled. Crop rectangles and the
//! masks' areas are normalized to the frame after lens correction and
//! perspective, so everything downstream (crop, masks, stages 2–11,
//! histogram, pickers, exports, tiles, the detail view) reads the corrected
//! layer and knows nothing of the lens or the perspective. A tile's layer
//! is made the same way from only the source window its rectangle reads
//! (`lensSourceWindow`, kernel reach included, clipped to the framed image;
//! `lensWindowBound` for planning, which under perspective holds every
//! placement of the tile, not just a grid of them), uploaded as its own
//! layer, with the window's origin passed as the source origin: every
//! position is computed in the whole picture's pixels (the fragment's own
//! position plus the layer's integer origin) and moved into the window by
//! subtracting its integer origin, which is exact, so a tile equals the
//! whole bit for bit (`tests/lens.rs`). With nothing for it to do
//! (`lens::is_identity`: no lens correction and an affine `toSource`)
//! nothing of it runs and the layer is made as before; since it is a layer
//! operation, the rule that every stage off is byte-identical to Lopsy's
//! holds trivially.
//!
//! **Tiles.** A document can be one rectangle of a larger picture
//! (`setDocumentRegion`, `EngineInner::document_region`,
//! `lopsy_core::tile`): a picture larger than the GPU's textures is
//! rendered tile by tile, and the tiles' kept parts assemble into what one
//! render of the whole gives, bit for bit (`tests/tiles.rs`). Everything
//! the host sets keeps the whole picture's coordinates. Per stage, with a
//! region: stage 1 moves each layer (and its mask) by the region's origin;
//! 2, 2i, 2t's profile, 5, 6, 6L's colour, D, D′, 10g and 11's mapping are per
//! pixel and unchanged (5's vignette, Lopsy's, which Photonamous never
//! sets, stays the tile's own; so do layer effects); every area mask (2t, 6L, 7, 7b's mix), each
//! composed mask's build (1m: its strokes, gradients and ranges, per pixel
//! but for a smoothed range and a stroke that follows edges, which read the
//! reference round the pixel and add their reach to the apron,
//! `masks::reach`) and 9's
//! vignette and grain evaluate at the pixel's place in the whole, the
//! vignette in a frame of the whole's size; 11's dither hashes the whole's
//! pixel (`include/region.wgsl`, `wholePoint`). 2n reads only whole texels
//! at fixed steps, clamped, and depends on no position, so it runs on the
//! tile as it is (its reach, `denoise::reach`, is 63 pixels at full size);
//! so does 2f (its reach, `defringe::reach`, the share's box, is 15 pixels
//! at full size).
//! Blurs (2h, 3, 4, 7b, 8): up to σ = 4 they run on the tile as they
//! always do; above it the
//! smaller image is the whole picture's (as large, on the same grid), with
//! only the texels the tile meets drawn (`thumbnail_box.wgsl`'s region,
//! `tile::low_rect`), and the combining shader reads it at the whole
//! render's own coordinate (`blurUv`). Every stage still clamps at the
//! tile's edge, so a tile carries an apron of real pixels, the sum of the
//! reaches of the neighbourhood stages that run (`tile::apron`,
//! `developApron`), and ends exactly at a picture edge. The final blit
//! dithers a tile drawn at its own size (an 8-bit export's draw) at its
//! pixels' places in the whole too (`final_blit.wgsl`'s
//! `u_ditherRegion`); the export's photo (E) adds its sharpening's reach
//! to the apron and places its watermark at the tile's place in the whole;
//! a tile on the screen (`setScreenRegion`) is drawn
//! where the whole picture's viewport shows it, the pixel found in the
//! whole and moved by the region's origin, and dithered by canvas pixel
//! as the whole is (`u_screenRegion`). The encoders that take whole pictures run on one
//! assembled in the engine from the tiles' kept parts
//! (`develop::assembly`). With no region every shader takes the branch
//! that is the arithmetic it always had.
//!
//! **Statistics.** With the working space, the live frame keeps its
//! rendered image (after D′, before 11) in the working space's own texture,
//! from the first read of it on (`compositor::want_rendered`, which draws
//! the frame again then): an engine that only exports never holds it.
//! The histogram (`readDevelopHistogram`, and so Auto tone) and the pixel
//! readout (`sampleColor`) read that image through stage 11 for sRGB with no
//! dither (`compositor::statistics_image`), whatever the screen is and
//! without stages 10 and 10g. The HDR histogram (`readHdrHistogram`) reads it through
//! stage 11 for the HDR canvas in sRGB primaries with the peak it is given
//! (`compositor::hdr_statistics_image`), the same way. `readRenderedF32` reads it as it is. The kept image is
//! always the photo: while the sharpening mask view (stage 10) draws, the
//! live chain splits at stage 8, keeps the result of real sharpening and
//! the stages after it, and then draws the mask for the screen from the
//! same point ([`chain::run_live`]); with the view off the
//! frame runs the chain once. The white balance
//! picker (`sampleNeutralWhiteBalance`) reads stage 1, as before; so does
//! the range picker (`sampleMaskReference`), through the reference decode.
//!
//! **Lazily compiled.** Every shader under `gpu/shaders/develop/` (raw
//! develop, colour mixer, areas, blur, noise reduction (the old one, and the
//! working space's guide, levels and finish), sharpening, local
//! contrast, its linear version and its statistics, haze, finish, clipping
//! and gamut warnings, working space, tone, look, output, lens, the frame, the
//! export's photo, the composed masks' guide, build, smoothing, stroke
//! rasters and solid fill) is compiled the first time a stage
//! asks for it through `ShaderPrograms::<name>()`, never in `compile_all`,
//! so a Lopsy session never links them and a driver that rejects one cannot
//! stop the engine from starting.
//!
//! # The JS API (wasm exports)
//!
//! Any RAW format (`hosts/wasm/src/api/raw.rs`, `lopsy_core::raw`), what the
//! app's RAW path uses: `rawFormatOf(bytes)`; `rawPrepare(bytes)` (its
//! `describeJson`, `paramsJson`, `binnedLinear(minLongEdge)`, `takePlane()`);
//! `rawPlanBands`, `rawRenderLinearBand`, `rawRenderFinishedBand` (rows come
//! back as a `RawRenderedBand`); `rawWhiteBalance`,
//! `rawTemperatureForKelvin`; `rawAutoWhiteBalance(linearRgba, clipLevels)`.
//! The description's `profiles` carry each entry's `role`, `menuName`,
//! `listed`, `sameAs` and `makerStandard` (`lopsy_core::raf::develop::DevelopProfile`).
//! The format calls below stay for Lopsy and older paths.
//!
//! RAF (`hosts/wasm/src/api/raf.rs`, `develop.rs`):
//! - `rafRenderLinearBand(src, paramsJson, y0, y1, srcY0, srcY1)`: a band in linear camera RGB, unclamped, clipped channels reconstructed.
//! - `rafRenderBinnedLinear(src, paramsJson, minLongEdge)` and `RafPrepared.binnedLinear(minLongEdge)`: the binned first view, no demosaic, reconstructed the same way.
//! - `rafPrepare(bytes)`: its `paramsJson` and `metaJson` carry `clipLevels`, each channel's clip level `[r, g, b]` in those renders' units (linear camera RGB at the as-shot balance); `paramsJson` also carries `whiteLevel` (raw units) and `highlightChroma` (what the renders reconstruct with; `lopsy_core::raf::highlights`).
//! - `rafDevelopDefaults(paramsJson)`: the settings that reproduce Lopsy's import look.
//! - `rafDevelopProfiles(paramsJson)`: the Profile menu (camera, the film-simulation looks, neutral, monochrome).
//! - `setRawDevelop(engine, json)`, `clearRawDevelop(engine)`.
//!
//! DNG as a RAW photo (`hosts/wasm/src/api/dng.rs`; `lopsy_core::dng::linear`), the RAF calls' twins in the same units:
//! - `dngPrepare(bytes)`: `paramsJson`, `metaJson` (`width`, `height`, `mosaicWidth`, `mosaicHeight`, `samplesPerPixel` 3 for LinearRaw or 1 for Bayer, `clipLevels`, `kind`, `cameraModel`, `asShotKelvin`, `asShotTint`, `baselineExposure`, `notApplied`), `binnedLinear(minLongEdge)`, `takeMosaic()`. An error ("DNG cannot open as RAW: …") means the app opens it with `decodeAndUploadDng`, the baked decode, as before.
//! - `dngRenderLinearBand(src, paramsJson, y0, y1, srcY0, srcY1)` with bands from `rafPlanBands`; `src` is rows of the plane, `mosaicWidth · samplesPerPixel` values a row.
//! - `dngRenderBinnedLinear(src, paramsJson, minLongEdge)`.
//! - `dngDevelopDefaults(paramsJson)`: `setRawDevelop`'s JSON at the as-shot balance, the file's baseline exposure, the neutral base curve.
//! - `dngWhiteBalance(paramsJson, wbRatio)` and `dngWhiteBalanceKelvin(paramsJson, kelvin, tint)`: `{ wbRatio, camToRgb, kelvin, tint, whiteXy }`; a DNG's `camToRgb` follows its white balance, so the app sends both to `setRawDevelop` together.
//!
//! Working space (`develop.rs`, `lib.rs`):
//! - `setDevelopWorkingSpace(engine, on, sourceSpace)`: on or off; `sourceSpace` 0 sRGB, 1 Display P3 for a photo that is not RAW.
//! - `setScreenOutput(engine, isDisplayP3, wantsHdr)`: the screen's space, which the live frame's output step renders for (on WebGL too).
//! - `setCanvasFileOutput(engine, colorSpace)`: while an export is drawn on the canvas and copied out, the file space (the exports' codes; 3 Adobe RGB (1998) compatible) the live frame's output step renders for in place of the screen's, always SDR; negative gives the screen back. The host tags the canvas sRGB so the numbers reach the file unconverted, then tags the file.
//! - `readRenderedF32(engine)` (readback): the rendered image, linear Rec. 2020 RGBA f32, unclamped.
//! - `screenIsHdr(engine)` (`lib.rs`): whether the canvas really is HDR now; false on WebGL.
//! - `setDevelopHdr(engine, on, peak)`: the HDR view of the live frame, on by default; `peak` in units of SDR white (4.0 to start, 1..=64).
//! - `readHdrOutputF32(engine, peak)` (readback): the HDR picture for a file, linear Rec. 2020 RGBA f32 at the document's size, 1.0 = SDR white, up to `peak`.
//! - `readHdrOutputF32Sized(engine, peak, width, height)` (readback): the same at `width × height` (each at most the document's, neither 0), `width × height × 4` floats; `compositeForExportSized(engine, width, height)` (readback): `compositeForExport` at that size, `width × height × 4` bytes of 8-bit sRGB, its SDR twin for a gain map. Both re-composite the document (the next frame rebuilds the live composite), so neither is an any-time read.
//! - `setExportSharpen(engine, amount, sigma, limit)`, `clearExportSharpen(engine)`: output sharpening for every export read and the canvas (`commands::develop::set_export_sharpen`); set it before `developApron`.
//! - `setExportWatermark(engine, canvas, x, y, opacity)`, `clearExportWatermark(engine)`: a watermark drawn on `canvas` (straight alpha, at its own size), kept in a texture until cleared or replaced, laid at (`x`, `y`) of the whole photo.
//!
//! Tiles (`develop.rs`, `layer.rs`):
//! - `setDocumentRegion(engine, x, y, wholeWidth, wholeHeight)`: the
//!   document is the rectangle at (`x`, `y`), of its own size, of a
//!   `wholeWidth` × `wholeHeight` picture, in whole-document pixels after
//!   the crop; throws when it would leave the picture. Set it after
//!   `setDocumentSize`, which clears it. `clearDocumentRegion(engine)`.
//! - `developApron(engine)`: pixels a tile needs on each side that is not
//!   a picture edge, for the current settings (`tile::apron`).
//! - `uploadLayerPixelsF32Window(engine, layer, windowX, windowY,
//!   windowWidth, windowHeight, bandX, bandY, bandWidth, bandHeight,
//!   pixels)`: the part of a band (frame pixels, RGBA f32 rows as
//!   `uploadLayerPixelsF32Rect` takes) inside a window of the frame, into
//!   a layer texture that is the window; a band outside it does nothing.
//! - `beginExportAssembly(engine, kind, value, width, height)`: a whole
//!   picture to assemble (kind 0 the 16-bit export in colour space
//!   `value`, 1 the HDR picture at peak `value`, 2 the 8-bit sRGB export);
//!   `assembleExportTile(engine, kind, value, x, y, width, height)`
//!   (readback): the tile's export read at the kept rectangle, in whole
//!   pixels, written into it; `encodeExportAssembly(engine, file, nits)`
//!   (0 the 16-bit PNG, 1 the TIFF, 2 the PQ PNG) and
//!   `assembledGainMap(engine, sdrSpace, scale)`, each freeing what it
//!   encodes; `clearExportAssembly(engine)`.
//! - `setScreenRegion(engine, on)`: while a region is set, the viewport
//!   (`setViewport`) is the whole picture's and the screen shows the
//!   region where the whole would be (the Edit view's detail at 100 %);
//!   off, a region is an export's tile. Nothing without a region.
//! - `holdScreen(engine, on)`: while on, renders keep the screen's frame
//!   (no final blit), for reading one document while the screen shows
//!   another; the first render after it draws the screen.
//! - `rawPlanWindowBands(format, paramsJson, x, y, width, height,
//!   maxBands)`: the bands that render a window of the oriented frame at
//!   its own size (`lopsy_core::raw::window`).
//!
//! Lens (`layer.rs`, `develop.rs`; `lopsy_core::lens`, whose
//! `LensSettings` is the JSON, camelCase):
//! - `compositeLayerTransformLens(engine, settingsJson, sourceX, sourceY,
//!   gains?)`: the layer transform's render through the lens pass (lens
//!   correction, perspective and Straighten), in place of
//!   `compositeLayerTransformAffine`; (`sourceX`, `sourceY`) is the
//!   framed source pixel of the lifted content's first texel (the window's
//!   origin for a tile), and `gains` (`Float32Array`, `cols × rows × 3`)
//!   the description's `lens.gainMap.gains` when the settings carry a
//!   `gainMap`, left out otherwise. Throws with `lens::resolve`'s or
//!   `lens::check_gains`'s sentence on bad settings.
//! - `lensSourceWindow(settingsJson, x, y, width, height)`: `Int32Array`
//!   `[x0, y0, x1, y1]`, the framed source pixels the destination rectangle
//!   reads, kernel reach included, not clipped.
//! - `lensWindowBound(settingsJson, frameWidth, frameHeight, width,
//!   height)`: `Uint32Array` `[width, height]`, the largest source window
//!   any rectangle of that size in the frame needs, for planning tiles.
//!
//! Automatic perspective (`develop.rs`; `lopsy_core::perspective_lines`):
//! - `detectPerspectiveLines(engine, layerId, linear)` (readback): layer
//!   `layerId` as it is now, box-downscaled to 1024 on its long edge (as
//!   floats where the pool has them), its straight edges found and each
//!   family's vanishing point fitted on the CPU: 31 floats, the number of
//!   segments, then the upright and level families (point, agreement,
//!   spread, the lean at either edge and its precision, distinct lines),
//!   in the layer's centred, normalized coordinates. Not a stage: it draws
//!   no frame and changes nothing.
//!
//! White balance and statistics:
//! - `rafAutoWhiteBalance(linearRgba)`: near-neutral-pixel white balance, as `wbRatio`.
//! - `rafAutoWhiteBalanceClipped(linearRgba, clipLevels)`: the same, leaving out clipped and reconstructed pixels; `rawAutoWhiteBalance` is the same call for any format.
//! - `rafWhiteBalancePresets(rafBytes)`, `rafWhiteBalanceKelvin(rafBytes)`: the camera's presets read from the file, in recipe units (clamped to Temperature and Tint's ±200), and the Kelvin scale, a line fitted through the camera's whites for illuminants A and D65, which the file also carries (a RAF's one matrix does not follow the white, so its Kelvin is a readout, not a measured colour temperature). A DNG's Kelvin is real: `dngWhiteBalance` and `dngWhiteBalanceKelvin`.
//! - `sampleNeutralWhiteBalance(engine, x, y, radius)` (readback): the picker; leaves out clipped and reconstructed pixels when `setRawDevelop`'s JSON has `clipLevels`.
//! - `sampleMaskReference(engine, x, y, radius)` (readback): the range pickers, `[L, a, b]`, brightness 0..1 and chromaticity (`lopsy_core::mask::reference`) of stage 1 through the reference decode, the mean over the pixels within `radius` (0..64) of pixel (x, y).
//! - `readDevelopHistogram(engine)` (readback): 4 × 256 bins of the displayed result; with the working space, of the sRGB output.
//! - `readHdrHistogram(engine, peak)` (readback, working space only): 4 × 256 bins of the HDR rendering for the HDR canvas in sRGB primaries, encoded values from black (bin 0) to the peak (bin 255); `hdrHistogramWhiteBin(peak)` is where white falls (139.7 for 4).
//! - `sampleColor(engine, x, y, size)` (readback, `drawing.rs`): the pixel readout; with the working space, of the sRGB output.
//! - `autoTone(histogram, currentJson)`: Auto tone from the displayed
//!   histogram (`develop_stats::auto_tone`), kept until the app has moved.
//! - `readSceneStatistics(engine)` (readback, working space only): 8 floats,
//!   the share counted and seven luminance percentiles in stops of the scene
//!   before the tone pass, current exposure applied; with
//!   `autoToneScene(stats, currentJson)`, Auto tone on linear statistics
//!   (`lopsy_core::scene_stats`), the one to use with the working space.
//! - `readSceneNeutral(engine)` (readback, working space, not RAW): 5
//!   floats, the shares measured and the neutral's linear Rec. 2020 colour
//!   (green 1) of the image straight after the input step, before every
//!   edit: Auto white balance for a photo that is not RAW
//!   (`lopsy_core::scene_white`).
//! - `readAutoMonochromeMix(engine)` (readback, working space only): Auto's
//!   black and white mix, 8 whole numbers from the colours of the same scene
//!   image (`lopsy_core::bw_mix::auto_mix`).
//!
//! Tone, colour and curves with the working space (`develop.rs`; all zeros
//! is the identity, and each acts only with the working space):
//! - `setDevelopTone(engine, Float32Array(8))`: exposure EV, temperature,
//!   tint, contrast, highlights, shadows, whites, blacks (recipe units:
//!   exposure clamped to ±10 EV, temperature and tint to ±200,
//!   `scene_tone::WB_SLIDER_END`, the rest to ±150, `scene_tone::SLIDER_END`);
//!   exposure, temperature and tint 0 for a RAW photo.
//! - `setDevelopLook(engine, Float32Array(44))`: vibrance and saturation
//!   (−100..150), Color by hue's 24 (hue and luminance ±150, saturation
//!   −100..150), a grade's 18 (as compiled, not clamped).
//! - `setDevelopMonochrome(engine, Float32Array(9))`: black and white with
//!   a mix in place of the look's colour step, the base (0 OkLab lightness,
//!   1 Rec. 2020 luminance) and eight bands (−100..100,
//!   `lopsy_core::bw_mix`); `clearDevelopMonochrome(engine)`.
//! - `setDevelopCurves(engine, Float32Array(16384))`: master, red, green,
//!   blue, 4096 entries each; or `Float32Array(32768)`, those and then the
//!   colour curves (hue by hue, saturation by hue, lightness by hue,
//!   saturation by lightness; 0.5 is neutral); `clearDevelopCurves(engine)`.
//! - `clearDevelopAdjustments(engine)`: all of the above off.
//! - `setDevelopAreaLook(engine, index, Float32Array(45))`: an area layer's
//!   whites and blacks (±150), vibrance (−100..150), Color by hue's 24, a
//!   grade's 18;
//!   `setDevelopAreaCurves(engine, index, Float32Array(16384 or 32768))`.
//!
//! With the working space these older calls change nothing (they still
//! work without it): Lopsy's image adjustments (`setImageExposure` …
//! `setImageVibrance`, `setImagePhotoFilter`, `setImageCurvesLut`,
//! `setImageColorGrading`), `setImageColorMixer`, and an area layer's
//! `setImageAreaTone`, `setImageAreaCurvesLut`, `setImageAreaColorGrading`
//! and `setImageAreaColorMixer`. An area's seven built-in sliders keep
//! `setImageAreas`' layout and act in the tone and look passes.
//!
//! Colour without the working space: `setImageColorMixer` /
//! `clearImageColorMixer` (24 floats), `setImageColorGrading` /
//! `clearImageColorGrading` (Lopsy's 18 floats, on the document's image
//! adjustments).
//!
//! Detail: `setImageDetail` / `clearImageDetail` (7 floats: sharpening
//! 0..150, radius, edges 0..150, noise reduction's luminance 0..150 (past
//! 100 a wider range, the mix whole), colour and keep detail 0..100),
//! `setImageLocalContrast` / `clearImageLocalContrast` (4 floats: large and
//! small details −100..150, haze −150..100, pixel scale). With the
//! working space the same values drive 2n (noise reduction), 2h (haze) and
//! the linear 4 (large and small details); their layouts are unchanged. In
//! 2n luminance is the share of each level's luminance detail taken (past
//! 100, a wider tolerance), colour mixes in the last level's chroma (whole
//! from 10) and widens its tolerance, and keep detail puts back most of the
//! finest levels' share (`lopsy_core::denoise`, "What each slider does").
//!
//! Defringe (`develop.rs`; `lopsy_core::defringe`; working space only):
//! `setDevelopDefringe(engine, Float32Array(7))`: purple amount (0..100),
//! hue (OkLCh degrees, the range's centre, 240..360) and width (10..120),
//! green's three (hue 90..210), the pixel scale; held to those ranges; both
//! amounts 0 runs nothing. `clearDevelopDefringe(engine)`.
//!
//! Spot fixes (`hosts/wasm/src/api/spots.rs`, `commands::spots`;
//! `lopsy_core::spots` has the layout): `setDevelopSpots(engine, values)`,
//! a run of spots, each `[kind, mode, opacity, feather, dx, dy, radius, n]`
//! then `n × [x, y]` in whole-document pixels (kind 0 a circle, 1 a brushed
//! stroke of at most 400 points, simplified to 64; mode 0 clone, 1 heal; at
//! most 200 spots), `clearDevelopSpots(engine)`; `findSpotSource(engine,
//! values)` (readback): `[dx, dy]` for one spot, chosen on stage 1, or
//! empty when no place fits.
//!
//! Areas: `setImageAreas` / `clearImageAreas` (16 floats an area, at most 8;
//! the six signed sliders ±150, saturation −100..150; stage 7, without the
//! working space, holds them to ±100, `areas::LEGACY_LIMIT`). An area of
//! kind 2 is composed: `setImageAreaMask(engine, index, components,
//! strokes)` sets what it is made of (12 floats a component, at most 8, of
//! which 3 brushes of 300 strokes; strokes as `[n, feather, flow, flags]`
//! (1 erases, 2 follows edges) then n × `[x, y, radius]`, at most 400
//! points; whole-document pixels; a range's floats 8 and 9 its smoothing,
//! σ in pixels and ρ in OkLab; `lopsy_core::mask` has the layout), `clearImageAreaMask(engine, index)`
//! takes it off (the area is then 0), and `clearImageAreas` clears them all.
//! `setRawDevelop`'s JSON may carry `referenceCamToRgb` and
//! `referenceExposureEv`, the as-shot matrix and baseline exposure the ranges
//! are measured with (absent: `camToRgb` and 0 EV).
//! An area's layer, by the area's index: `setImageAreaTone` (whites,
//! blacks, vibrance), `setImageAreaCurvesLut`, `setImageAreaColorGrading`,
//! `setImageAreaColorMixer`, `setImageAreaDetail`,
//! `setImageAreaLocalContrast`, `setImageAreaFinish`, each with its
//! document-wide twin's values; `clearImageAreaLayer(engine, index)` and
//! `clearImageAreaLayers`.
//!
//! Finish: `setImageFinish` / `clearImageFinish` (9 floats; grain's amount
//! and size 0..150, the vignette's controls and roughness to 100; the last
//! is `grainScale`, document pixels per pixel of the frame grain is sized
//! on, which may be more than 1: `lopsy_core::finish`).
//!
//! **Slider limits.** A slider whose 100 was only a cap takes values to 150
//! (`lopsy_core::scene_tone::SLIDER_END`); every mapping from it is linear
//! in it or a power of two of it, so 150 is one and a half times as far
//! along the same curve and a value within ±100 renders as it always did
//! (Grain size is the exception: its cell is `finish::grain_cell`).
//! Temperature and Tint, the photo's and a mask's, run to 200
//! (`scene_tone::WB_SLIDER_END`): a camera's own presets reach that far.
//! The ends that stayed are real ones: Saturation, Vibrance and a band's
//! saturation at −100 (grey), the details at −100 (removed exactly), haze at
//! +100 (the whole veil), noise reduction's colour and keep detail at 100,
//! the vignette's amount, midpoint, roundness and feather, and grain's
//! roughness. Lopsy's calls (`setImageExposure` … and the old Color by hue,
//! `setImageColorMixer`) keep ±100.
//!
//! Views, screen only: `setImageAreaOverlay(engine, index)`,
//! `setClippingWarning(engine, shadows, highlights)`,
//! `setImageDetailMaskView(engine, on)`, `setGamutWarning(engine,
//! colorSpace)` (0 sRGB, 1 Display P3; negative, 2 or unknown for off),
//! `setPrintPreview(engine, profileBytes, intent, paperWhite, inkBlack)`
//! (bakes and keeps the table; throws the profile's refusal),
//! `showPrintPreview(engine, show, warn)` and `clearPrintPreview(engine)`;
//! `describePrintProfile(bytes)` reads a profile with no engine.
//!
//! Export: `exportPng16(engine, colorSpace)` and `exportTiff16(engine,
//! colorSpace)` (readbacks, `lib.rs`; `lopsy_core::tiff` for the TIFF),
//! `colorSpace` 0 sRGB, 1 Display P3, 2 Rec. 2020; `compositeForExport`
//! (sRGB, 8-bit), and `compositeForExportSized` at an output size.
//!
//! Each export's layout and units are in its doc comment and in the
//! command in `commands/develop.rs` (or `commands/adjustment.rs`).
//!
//! # Deviations from spec 6.10
//!
//! This is a proof of concept on Lopsy's compositor, not the scene-referred
//! pipeline the spec describes:
//! - Spot fixes (S) run on the composite after the lens resample (1L), not
//!   before the geometry in source coordinates: the app stores them on the
//!   corrected frame, as it does masks, so one mapping (`areas.ts`
//!   `sourceToDoc`) places both; a source outside the crop reads the crop's
//!   edge. Heal is a closed-form membrane (`lopsy_core::spots`), not an
//!   iterative Poisson solve.
//! - Without the working space, everything after the RAW stage is
//!   display-referred (sRGB-encoded) in sRGB primaries. With it, noise
//!   reduction (2n), haze (2h) and tone (2t) act on scene data, and local
//!   contrast (4), colour, grading and curves (6L) on rendered linear data,
//!   but sharpening and finish still run on a display encoding (D, D′).
//! - Defringe (2f) finds a fringe by its hue beside a strong edge, not by
//!   modelling the lens: a small object of a fringe's hue right against a
//!   bright edge (a purple flower a few pixels across against the sky) is
//!   taken for one, and a fringe wider than the share's box allows is held
//!   back as an object. It has no stage without the working space, and
//!   masks have no defringe of their own.
//! - Noise reduction (2n) is an edge-avoiding à-trous wavelet filter scaled
//!   by a noise model, not a transform-domain or patch-based denoiser. The
//!   model holds its demosaic's spread as measured on a flat noisy field
//!   (both demosaics are adaptive), at full size only; at a
//!   reduced size (the binned first view, a held image) it treats a pixel's
//!   noise as white, an approximation that overstates the fine noise
//!   between a scale of 0.5 and 1. A photo that is not RAW has no measured
//!   noise and takes a nominal profile. Its intermediate images are half
//!   floats, which hold chroma to 1/2048 of its size, so a dark channel of
//!   a saturated colour carries its chroma's precision.
//! - Large and small details are a Wiener filter on log luminance at two
//!   fixed radii (`lopsy_core::linear_detail`), not a multi-scale or
//!   bilateral decomposition: a strong edge's halo is bounded (about
//!   `a · 2ε / S` stops for a step of `S` stops) rather than absent.
//! - Haze's veil is the darkest channel blurred (a mean, not the dark
//!   channel prior's minimum filter), and there is no airlight estimate:
//!   removal pivots on the veil plus middle grey and never brightens a
//!   channel. Its blur is not edge-aware, so a dark object against a hazy
//!   sky is darkened a little more near its edge, and the sky beside it a
//!   little less.
//! - Highlights and Shadows are a per-pixel curve on luminance, not the
//!   spec's edge-aware version, so they cannot make halos but do not
//!   separate local from global contrast.
//! - An area's built-in sliders and its layer's Whites, Blacks and Vibrance
//!   are blended into the photo's own values through the mask and the maths
//!   is evaluated once; its layer's Color by hue, grade and curves run over
//!   a copy and are laid back through the mask.
//! - The HDR output's peak is fixed by the app (4 times SDR white to
//!   start), not the display's headroom, which a page cannot learn; the
//!   browser limits what the display cannot show. The gamut mapping is a
//!   compression toward the neutral axis (`lopsy_core::output`), not a
//!   perceptual mapping.
//! - For a RAF the camera matrix does not follow the white balance (one
//!   daylight matrix per sensor generation, no true Kelvin; the Kelvin
//!   readout is a fit through the camera's A and D65 whites). For a DNG it does: the DNG
//!   specification's method (two calibrations interpolated by inverse
//!   colour temperature, forward matrices or Bradford to D50) in
//!   `lopsy_core::dng::camera_color`, with Kelvin and tint from
//!   `lopsy_core::cct`; the matrix is computed on the CPU for each white
//!   balance and the GPU stage is the same. Of a DNG's opcode lists,
//!   WarpRectilinear, FixVignetteRadial and GainMap are applied, through
//!   the description's lens model (stage 1L), as gains and a resample of
//!   the demosaiced layer: a Bayer file's per-phase gain maps act per
//!   colour after demosaic rather than on the mosaic, and no value is
//!   clipped after an opcode; every other opcode is listed per file in its
//!   description's `notApplied`. Its gain table map,
//!   hue/saturation and look tables, tone curve and default crop are not
//!   applied (`dng::linear`). Clipped channels of a RAF are reconstructed on the
//!   CPU, once, in the linear decode (`lopsy_core::raf::highlights`), not
//!   by a GPU stage: which samples clipped is fixed by the file, and the
//!   RAW stage's white balance is a gain on the reconstructed data.
//! - Without the working space, noise reduction and local contrast run on
//!   encoded values before the tone controls, because tone, colour and
//!   curves are one pass (stage 5), and areas apply their own adjustments
//!   after the global colour stages (7) rather than re-running stages 3–12
//!   per area; the large-details control is not offered per area.
//! - An area's further settings (its layer, stage 7b) run over the whole
//!   composite once per area that has any: a copy of the composite, the
//!   stages the area set, and the mix. Its noise reduction and haze
//!   therefore work on rendered data after the document's tone and colour,
//!   not on scene data as 2n and 2h do, and its local contrast after the
//!   document's colour (6L), not before it as 4 does.
//! - There is no stage caching: a frame runs every active stage.
//! - The RAW stage develops the whole composite, so anything else in the
//!   document (other layers, the background colour) is developed too. On a
//!   WebGL context without float render targets the composite is 8-bit,
//!   which clips and bands linear values: develop only on RGBA16F.
//! - Lab documents are not handled by these stages.
//!
//! # This module: the RAW stage
//!
//! A RAW document's layer holds linear camera RGB at the as-shot white
//! balance (`lopsy_core::raf::develop::render_linear_band` for a RAF,
//! `lopsy_core::dng::linear::render_linear_band` for a DNG). With a
//! [`RawDevelopState`], stage 2 develops it. For a RAF, the settings from
//! `raf::develop::develop_defaults` match Lopsy's baked RAF decode without
//! its capture sharpening; for a DNG, `dng::linear::develop_defaults` gives
//! the file's own colour and baseline exposure, which differ from Lopsy's
//! baked DNG decode (that one stretches levels to fill 0..1).

pub mod assembly;
pub mod camera_profile;
pub mod chain;
pub mod defringe;
pub mod denoise;
pub mod detail;
pub mod export_photo;
pub mod frame;
pub mod look;
pub mod masks;
pub mod output;
pub mod print_preview;
pub mod scene_cache;
pub mod spots;
pub mod strokes;
pub mod tile;
pub mod tone;
pub mod working_space;

use lopsy_core::raf::develop::RawDevelopSettings;
use lopsy_core::working_space::{conversion, luma, Gamut};

use crate::engine::EngineInner;
use crate::gpu::params::develop::RawDevelopParams;
use crate::gpu::pass::Pass;
use crate::gpu::shader::ShaderProgram;
use crate::gpu::texture_pool::TextureHandle;
use crate::gpu::uniforms::Mat3;

/// Texels per row of the base-curve LUT texture. Entry `i` is texel
/// `(i % CURVE_WIDTH, i / CURVE_WIDTH)`, so a 4096-entry curve is 256×16,
/// inside every WebGL2 texture size limit.
pub const CURVE_WIDTH: u32 = 256;

/// The develop settings of a document, and the LUT texture of its base curve.
pub struct RawDevelopState {
    pub settings: RawDevelopSettings,
    /// The base curve, one entry per texel in the red channel, when the
    /// settings have one.
    pub curve_texture: Option<TextureHandle>,
    /// Entries in `curve_texture`.
    pub curve_size: u32,
    /// What composed masks' ranges are measured with (`develop::masks`):
    /// the as-shot matrix and baseline exposure `setRawDevelop`'s JSON may
    /// carry beside the settings.
    pub reference: lopsy_core::mask::ReferenceSettings,
    /// The profile's Amount and the camera calibration, beside the
    /// settings in the same JSON; they act with the working space only.
    pub controls: lopsy_core::camera_calibration::ProfileControls,
}

/// The curve as RGBA f32 texels: each entry in R, G and B, alpha 1, padded
/// with the last entry to whole rows of `CURVE_WIDTH`. Returns the texels
/// and the texture's height.
pub fn curve_texels(curve: &[f32]) -> (Vec<f32>, u32) {
    let rows = (curve.len() as u32).div_ceil(CURVE_WIDTH).max(1);
    let last = curve.last().copied().unwrap_or(0.0);
    let mut texels = Vec::with_capacity((rows * CURVE_WIDTH * 4) as usize);
    for i in 0..(rows * CURVE_WIDTH) as usize {
        let v = curve.get(i).copied().unwrap_or(last);
        texels.extend_from_slice(&[v, v, v, 1.0]);
    }
    (texels, rows)
}

/// The shader's uniforms for `state`. With `scene`, the stage stops at
/// scene data in linear Rec. 2020, for the working space.
pub fn params(state: &RawDevelopState, scene: bool) -> RawDevelopParams {
    let s = &state.settings;
    // The calibration's matrix follows the camera matrix on the linear path.
    let m = if scene { lopsy_core::raf::develop::cam_to_working_with(s, &state.controls) } else { s.cam_to_rgb };
    let tint = state.controls.active_calibration().filter(|c| scene && c.shadow_tint != 0.0).map(|c| c.shadow_gains());
    let has_curve = state.curve_texture.is_some() && state.curve_size >= 2;
    // The look runs here only where the stage renders to sRGB; with the
    // working space it is the tone pass's.
    let look = tone::look_uniforms(s.look.as_ref().filter(|_| !scene));
    let (top, slope) = s.base_curve.as_deref().filter(|c| has_curve && c.len() >= 2).map_or((1.0, 0.0), lopsy_core::tone::curve_top);
    RawDevelopParams {
        // Row-major in the settings, column-major in the shader.
        cam_to_rgb: Mat3([m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]),
        wb_ratio: s.wb_ratio,
        exposure_gain: s.exposure_ev.exp2(),
        saturation: s.saturation,
        highlight_desat: i32::from(s.highlight_desaturation),
        curve_size: if has_curve { state.curve_size as i32 } else { 0 },
        curve_width: CURVE_WIDTH as i32,
        scene_only: i32::from(scene),
        to_srgb: tone::mat3(conversion(Gamut::Rec2020, Gamut::Srgb)),
        from_srgb: tone::mat3(conversion(Gamut::Srgb, Gamut::Rec2020)),
        luma: luma(Gamut::Rec2020),
        curve_top: top,
        curve_slope: slope,
        shoulder_headroom: lopsy_core::tone::SHOULDER_HEADROOM,
        look_on: look.on,
        lms_from_rgb: look.lms_from_rgb,
        rgb_from_lms: look.rgb_from_lms,
        lab_from_lms: look.lab_from_lms,
        lms_from_lab: look.lms_from_lab,
        look_shape: look.shape,
        look_consts: look.consts,
        look_table: look.table,
        shadow_tint: tint.map_or([1.0, 1.0, 1.0, 0.0], |g| [g[0], g[1], g[2], 1.0]),
        shadow_consts: {
            use lopsy_core::camera_calibration::{MIDDLE_GREY, SHADOW_FLOOR, SHADOW_FULL_STOPS, SHADOW_NONE_STOPS};
            [SHADOW_FULL_STOPS, SHADOW_NONE_STOPS, MIDDLE_GREY, SHADOW_FLOOR]
        },
    }
}

/// The develop pass over `source`, with `program` from
/// `engine.shaders.raw_develop()`: to scene data when the document has the
/// working space, to sRGB otherwise. Without a curve, the LUT sampler is
/// left unbound: the shader does not read it.
pub fn pass<'a>(
    engine: &'a EngineInner,
    program: &'a ShaderProgram<RawDevelopParams>,
    source: TextureHandle,
    state: &RawDevelopState,
) -> Pass<'a, RawDevelopParams> {
    let pass = engine.pass(program, params(state, engine.working_space.is_some())).texture("u_tex", source);
    match state.curve_texture.filter(|&h| engine.gpu().has_texture(h)) {
        Some(lut) => pass.texture("u_curveLut", lut),
        None => pass,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn curve_texels_pad_whole_rows() {
        let curve: Vec<f32> = (0..300).map(|i| i as f32 / 299.0).collect();
        let (texels, rows) = curve_texels(&curve);
        assert_eq!(rows, 2);
        assert_eq!(texels.len(), (2 * CURVE_WIDTH * 4) as usize);
        assert_eq!(texels[299 * 4], 1.0);
        assert_eq!(texels[511 * 4], 1.0);
        assert_eq!(texels[3], 1.0);
    }

    #[test]
    fn develop_shader_keeps_the_reference_order() {
        let src = include_str!("../gpu/shaders/develop/raw_develop.wgsl");
        let code: String = src.lines().filter(|l| !l.trim_start().starts_with("//")).collect::<Vec<_>>().join("\n");
        let at = |needle: &str| code.find(needle).unwrap_or_else(|| panic!("missing {needle}"));
        let order = [
            "params.u_wbRatio",
            "params.u_exposureGain",
            "params.u_saturation",
            "params.u_highlightDesat",
            "params.u_curveSize",
            "linearToSrgb(rgb.r)",
        ];
        for pair in order.windows(2) {
            assert!(at(pair[0]) < at(pair[1]), "{} must come before {}", pair[0], pair[1]);
        }
    }
}

//! Commands of the proof-of-concept RAW develop stage (`crate::develop`):
//! set or clear a document's develop settings. The settings are data read
//! by the compositor every frame; no layer pixels change.

use lopsy_core::{color_mixer, develop_stats};
use lopsy_core::raf::develop::RawDevelopSettings;

use crate::document::{compositor, thumbnail_gpu};
use crate::gpu::read::Read;
use crate::gpu::texture_pool::TextureHandle;

use crate::develop::working_space::WorkingSpace;
use crate::develop::{curve_texels, RawDevelopState, CURVE_WIDTH};
use lopsy_core::working_space::SourceEncoding;
use crate::engine::EngineInner;
use crate::task::Cx;

/// Develop the composite with `settings` from the next frame on. Uploads
/// the base curve as a small LUT texture, reusing the previous one when it
/// is the same size.
pub fn set_raw_develop(engine: &mut EngineInner, settings: RawDevelopSettings) -> Result<(), String> {
    set_raw_develop_with_reference(engine, settings, lopsy_core::mask::ReferenceSettings::default())
}

/// `set_raw_develop`, with what composed masks' ranges are measured with:
/// the photo's as-shot camera matrix and baseline exposure
/// (`lopsy_core::mask::ReferenceSettings`; each absent is the current
/// `cam_to_rgb` and 0 EV).
pub fn set_raw_develop_with_reference(
    engine: &mut EngineInner,
    settings: RawDevelopSettings,
    reference: lopsy_core::mask::ReferenceSettings,
) -> Result<(), String> {
    set_raw_develop_with_controls(engine, settings, reference, lopsy_core::camera_calibration::ProfileControls::default())
}

/// `set_raw_develop_with_reference`, with the profile's Amount and the
/// camera calibration (`lopsy_core::camera_calibration`), which act with
/// the working space only.
pub fn set_raw_develop_with_controls(
    engine: &mut EngineInner,
    settings: RawDevelopSettings,
    reference: lopsy_core::mask::ReferenceSettings,
    controls: lopsy_core::camera_calibration::ProfileControls,
) -> Result<(), String> {
    controls.check()?;
    let finite = reference.reference_cam_to_rgb.iter().flatten().chain(&reference.reference_exposure_ev).all(|v| v.is_finite());
    if !finite {
        return Err("Raw develop reference settings must be finite numbers".to_string());
    }
    let finite = settings.wb_ratio.iter().chain(&settings.cam_to_rgb).all(|v| v.is_finite())
        && settings.exposure_ev.is_finite()
        && settings.saturation.is_finite();
    if !finite {
        return Err("Raw develop settings must be finite numbers".to_string());
    }
    if let Some(look) = &settings.look {
        look.check()?;
    }
    let curve = settings.base_curve.as_deref().filter(|c| !c.is_empty());
    if let Some(c) = curve {
        if c.len() < 2 || c.len() > 65_536 || !c.iter().all(|v| v.is_finite()) {
            return Err(format!("Raw develop base curve needs 2 to 65536 finite entries, got {}", c.len()));
        }
    }

    let previous = engine.develop.raw.take();
    let mut old_texture = previous.as_ref().and_then(|p| p.curve_texture);
    let old_rows = previous.as_ref().map(|p| p.curve_size.div_ceil(CURVE_WIDTH));

    let mut curve_texture = None;
    let mut curve_size = 0;
    // The same curve at the same Amount as the stage holds (an exposure or
    // white-balance tick): its texture is kept as it is, with no texels
    // rebuilt and nothing uploaded. The Amount is in the texels (green).
    let same_curve = previous
        .as_ref()
        .filter(|p| p.curve_texture.is_some_and(|t| engine.texture_pool.get(t).is_some()))
        .is_some_and(|p| {
            curve.is_some()
                && p.settings.base_curve.as_deref().filter(|c| !c.is_empty()) == curve
                && p.controls.profile_amount == controls.profile_amount
        });
    if same_curve {
        curve_texture = old_texture.take();
        curve_size = previous.as_ref().map_or(0, |p| p.curve_size);
    } else if let Some(c) = curve {
        let (texels, rows) = curve_texels(c, controls.profile_amount);
        let reusable = old_texture.filter(|&t| old_rows == Some(rows) && engine.texture_pool.get(t).is_some());
        let texture = match reusable {
            Some(t) => {
                old_texture = None;
                t
            }
            None => match engine.texture_pool.acquire(CURVE_WIDTH, rows) {
                Ok(t) => t,
                Err(e) => {
                    // Keep the previous stage (and its texture) as it was.
                    engine.develop.raw = previous;
                    return Err(e);
                }
            },
        };
        if let Err(e) = engine.texture_pool.upload_rgba_f32(texture, 0, 0, CURVE_WIDTH, rows, &texels) {
            engine.texture_pool.release(texture);
            if let Some(t) = old_texture {
                engine.texture_pool.release(t);
            }
            engine.needs_recomposite = true;
            return Err(e);
        }
        curve_texture = Some(texture);
        curve_size = c.len() as u32;
    }
    if let Some(t) = old_texture {
        engine.texture_pool.release(t);
    }

    engine.develop.raw = Some(RawDevelopState { settings, curve_texture, curve_size, reference, controls });
    engine.needs_recomposite = true;
    // A new white mixes a camera profile's two maps anew.
    if let Some(weight) = controls.profile_weight {
        let mixes = engine.develop.camera_profile.as_ref().is_some_and(|p| {
            (p.weight - weight).abs() > 1e-6 && p.profile.hue_sat_map.as_ref().is_some_and(|(_, second)| second.is_some())
        });
        if mixes {
            if let Some(state) = engine.develop.camera_profile.take() {
                let profile = state.profile.clone();
                engine.develop.camera_profile = Some(state);
                crate::develop::camera_profile::upload(engine, profile, weight)?;
            }
        }
    }
    Ok(())
}

/// Develop the document with a camera profile the user added: `bytes` is
/// its `.dcp` file (`lopsy_core::dcp`), read and checked again here. Its
/// hue/saturation map and look table run in the tone pass of a RAW
/// document from the next frame, mixed for the last `profileWeight`
/// `setRawDevelop` was given (the first illuminant's until then). Fails,
/// keeping no profile, for a file that is not one.
pub fn set_develop_camera_profile(engine: &mut EngineInner, bytes: &[u8]) -> Result<(), String> {
    let weight = engine.develop.raw.as_ref().and_then(|r| r.controls.profile_weight).unwrap_or(1.0);
    let profile = match lopsy_core::dcp::CameraProfile::parse(bytes) {
        Ok(p) => p,
        Err(e) => {
            clear_develop_camera_profile(engine);
            return Err(e);
        }
    };
    crate::develop::camera_profile::upload(engine, profile, weight)
}

/// No camera profile of the user's: the tone pass runs no table.
pub fn clear_develop_camera_profile(engine: &mut EngineInner) {
    if let Some(texture) = engine.develop.camera_profile.take().and_then(|p| p.texture) {
        engine.texture_pool.release(texture);
    }
    engine.needs_recomposite = true;
}

/// Stop developing: the composite is shown as its layers hold it.
pub fn clear_raw_develop(engine: &mut EngineInner) {
    if let Some(texture) = engine.develop.raw.take().and_then(|d| d.curve_texture) {
        engine.texture_pool.release(texture);
    }
    engine.needs_recomposite = true;
}

/// Make the document one tile of a larger picture: the rectangle at (`x`,
/// `y`), of the document's own size, of a picture `whole_width` ×
/// `whole_height`, all in whole-document pixels (after the crop). Everything
/// the host sets keeps the whole picture's coordinates, as it would for the
/// whole (the layers' positions, the areas' geometry, Finish, the seeds);
/// the engine moves them, and each blur through a smaller image is built on
/// the whole picture's grid (`develop::tile`, `lopsy_core::tile`). Set it
/// after the document's size: a new size clears it. Fails, changing
/// nothing, when the document would leave the picture.
pub fn set_document_region(engine: &mut EngineInner, x: u32, y: u32, whole_width: u32, whole_height: u32) -> Result<(), String> {
    let region = lopsy_core::tile::Region::new(x, y, whole_width, whole_height, engine.doc_width, engine.doc_height)?;
    engine.document_region = Some(region);
    engine.needs_recomposite = true;
    Ok(())
}

/// The document is the whole picture again: today's arithmetic everywhere.
pub fn clear_document_region(engine: &mut EngineInner) {
    engine.document_region = None;
    engine.needs_recomposite = true;
}

/// Whether the screen shows the document's region as part of the whole
/// picture: on, while a region is set, the viewport (`set_viewport`) is the
/// whole picture's (its zoom, and its pan from the whole's centre) and the
/// final blit draws the document where that whole would show those
/// pixels, dithered by canvas pixel as the whole is; the whole's
/// arithmetic and one exact subtraction of the region's origin. Off (the
/// default), a region is an export's tile, drawn at its own size. Without a
/// region it changes nothing.
pub fn set_screen_region(engine: &mut EngineInner, on: bool) {
    engine.screen_region = on;
    engine.needs_present = true;
}

/// Holds the screen's frame (`on`) or lets it go: while held, a render
/// composites and keeps its rendered image (what the statistics read) but
/// draws nothing on the screen, which keeps the frame it last showed; the
/// first render after the hold draws the screen again. For reading one
/// document while the screen shows another.
pub fn hold_screen(engine: &mut EngineInner, on: bool) {
    engine.is_screen_held = on;
    if !on {
        engine.needs_present = true;
    }
}

/// The apron, in pixels, a tile needs on each side that is not an edge of
/// the picture for its exports with the current settings to equal the
/// whole picture's there: see `develop::tile::apron`.
pub fn develop_apron(engine: &EngineInner) -> u32 {
    crate::develop::tile::apron(engine)
}

/// `LensSettings` from the host's JSON (camelCase, `lopsy_core::lens`).
pub fn lens_settings(settings_json: &str) -> Result<lopsy_core::lens::LensSettings, String> {
    serde_json::from_str(settings_json).map_err(|e| format!("The lens settings are not valid: {e}"))
}

/// The framed source pixels the destination rectangle (`x`, `y`, `width` ×
/// `height`, in T's pixels) reads through the lens pass, kernel reach
/// included, not clipped: `[x0, y0, x1, y1]`, the ends exclusive
/// (`lens::source_window`). A tile's window, once clipped to the framed
/// image.
pub fn lens_source_window(settings_json: &str, x: i32, y: i32, width: i32, height: i32) -> Result<Vec<i32>, String> {
    lopsy_core::lens::source_window(&lens_settings(settings_json)?, [x, y, width, height]).map(|w| w.to_vec())
}

/// The largest source window any `width` × `height` rectangle of the
/// `frame_width` × `frame_height` destination needs, `[width, height]`
/// (`lens::window_bound`): what a tile plan must leave room for.
pub fn lens_window_bound(settings_json: &str, frame_width: u32, frame_height: u32, width: u32, height: u32) -> Result<Vec<u32>, String> {
    lopsy_core::lens::window_bound(&lens_settings(settings_json)?, [frame_width, frame_height], width, height).map(|b| b.to_vec())
}

/// Starts assembling a whole `width`×`height` picture from tiles' exports
/// (`develop::assembly`): `kind` 0 the 16-bit export in the colour space
/// `value` (0 sRGB, 1 Display P3, 2 Rec. 2020), 1 the HDR picture at peak
/// `value`, 2 the 8-bit sRGB export. Fails, holding nothing of that kind,
/// when the memory cannot be had.
pub fn begin_export_assembly(engine: &mut EngineInner, kind: u8, value: f32, width: u32, height: u32) -> Result<(), String> {
    let kind = crate::develop::assembly::AssemblyKind::from_code(kind, value)?;
    crate::develop::assembly::begin(engine, kind, width, height)
}

/// Reads the document's (a tile's) export of `kind` and `value` (as
/// [`begin_export_assembly`]) at the kept rectangle (`x`, `y`, `width`,
/// `height`, whole-picture pixels) and writes it into the picture being
/// assembled. The next frame rebuilds the live composite.
pub async fn assemble_export_tile(cx: Cx, kind: u8, value: f32, x: i32, y: i32, width: u32, height: u32) -> Result<(), String> {
    let kind = crate::develop::assembly::AssemblyKind::from_code(kind, value)?;
    crate::develop::assembly::assemble_tile(cx, kind, lopsy_core::geometry::Rect::new(x, y, width, height)).await
}

/// Encodes the assembled picture, freeing it: `file` 0 the 16-bit PNG
/// (`exportPng16`'s), 1 the 16-bit TIFF (`exportTiff16`'s), both from the
/// 16-bit picture; 2 the PQ PNG (`encodePqPng`'s) from the HDR one, SDR
/// white at `sdr_white_nits`. Fails when a part is missing.
pub fn encode_export_assembly(engine: &mut EngineInner, file: u8, sdr_white_nits: f32) -> Result<Vec<u8>, String> {
    use crate::develop::assembly::{encode, AssembledFile};
    let file = match file {
        0 => AssembledFile::Png16,
        1 => AssembledFile::Tiff16,
        2 => AssembledFile::PqPng,
        _ => return Err(format!("{file} is not a file an assembled picture is encoded as")),
    };
    encode(engine, file, sdr_white_nits)
}

/// The gain map of the assembled HDR picture over the assembled 8-bit one,
/// as `computeGainMap` makes it, freeing both.
pub fn export_assembly_gain_map(
    engine: &mut EngineInner,
    sdr_space: lopsy_core::color::ColorSpace,
    scale: lopsy_core::gain_map::GainMapScale,
) -> Result<lopsy_core::gain_map::GainMap, String> {
    crate::develop::assembly::gain_map(engine, sdr_space, scale)
}

/// Frees every picture being assembled.
pub fn clear_export_assembly(engine: &mut EngineInner) {
    crate::develop::assembly::clear(engine)
}

/// The frame exports and their previews are drawn in
/// (`lopsy_core::frame`, `develop::frame`): `lopsy_core::frame::VALUES_LEN`
/// floats, the canvas, the photo's rectangle on it, the border's, the two
/// corner radii, the background's and the border's colours (sRGB-encoded)
/// and the film edge. While it is set, a canvas of the frame's size shows
/// the photo in its rectangle with the frame drawn round it, whatever the
/// viewport says, and the export reads (`compositeForExport`,
/// `compositeForExportSized`, `exportPng16`, `exportTiff16`,
/// `readHdrOutputF32`, `readHdrOutputF32Sized`) give the framed picture, at
/// the canvas's size, of a picture that has the photo rectangle's size;
/// one of any other size fails. Nothing else reads it: the live frame's
/// composite, the statistics and the tiles' assemblies are the photo's.
pub fn set_export_frame(engine: &mut EngineInner, values: &[f32]) -> Result<(), String> {
    let frame = lopsy_core::frame::Frame::from_values(values)?;
    let max = engine.texture_pool.max_size();
    let (width, height) = frame.canvas_size();
    if width > max || height > max {
        return Err(format!("A {width}x{height} frame is larger than this device's graphics can draw ({max} on a side)"));
    }
    engine.export_frame = Some(frame);
    engine.needs_present = true;
    Ok(())
}

/// No frame: exports and the canvas are the photo alone again.
pub fn clear_export_frame(engine: &mut EngineInner) {
    if engine.export_frame.take().is_some() {
        engine.needs_present = true;
    }
}

/// Output sharpening for an export's photo at its exported size
/// (`lopsy_core::output_sharpen`, `develop::export_photo`): `amount` 0 to
/// 4, `sigma` 0.3 to 2 pixels of the exported file, `limit` above 0 in
/// encoded units. While it is set the canvas (in the photo's rectangle)
/// and every export read (`compositeForExport`, `compositeForExportSized`,
/// `exportPng16`, `exportTiff16`, `readHdrOutputF32`,
/// `readHdrOutputF32Sized`, and a tile's reads for an assembly) are
/// sharpened after the resize and before the frame, and a tile's apron
/// (`developApron`) is `lopsy_core::output_sharpen::REACH` wider: set it
/// before asking for the apron. Replaces any sharpening set before.
pub fn set_export_sharpen(engine: &mut EngineInner, amount: f32, sigma: f32, limit: f32) -> Result<(), String> {
    let sharpen = lopsy_core::output_sharpen::OutputSharpen::new(amount, sigma, limit)?;
    engine.export_photo.get_or_insert_with(Default::default).sharpen = Some(sharpen);
    engine.needs_present = true;
    Ok(())
}

/// No output sharpening.
pub fn clear_export_sharpen(engine: &mut EngineInner) {
    let Some(photo) = engine.export_photo.as_mut() else { return };
    if photo.sharpen.take().is_some() {
        engine.needs_present = true;
    }
    if photo.mark.is_none() {
        engine.export_photo = None;
    }
}

/// A watermark over an export's photo (`lopsy_core::watermark`,
/// `develop::export_photo`), from a canvas the host drew it on (straight
/// alpha; `width` × `height` its size): uploaded into a texture the engine
/// keeps until the mark is cleared or replaced, and laid 1:1 with its top
/// left at (`x`, `y`) of the whole photo at `opacity` (0 to 1), after the
/// output sharpening, on the canvas and in every export read as
/// [`set_export_sharpen`] says. A canvas can only be uploaded in the
/// browser; [`set_export_watermark_pixels`] takes the pixels instead.
pub fn set_export_watermark(
    engine: &mut EngineInner,
    canvas: &crate::gpu::ExternalImage,
    width: u32,
    height: u32,
    x: i32,
    y: i32,
    opacity: f32,
) -> Result<(), String> {
    set_export_mark(engine, width, height, x, y, opacity, |engine, texture| engine.texture_pool.upload_canvas(texture, canvas, width, height))
}

/// [`set_export_watermark`] from `width` × `height` straight-alpha RGBA
/// bytes, rows from the top: for a host without a canvas (the native
/// tests, the command-line host).
pub fn set_export_watermark_pixels(engine: &mut EngineInner, rgba: &[u8], width: u32, height: u32, x: i32, y: i32, opacity: f32) -> Result<(), String> {
    let expected = width as usize * height as usize * 4;
    if rgba.len() != expected {
        return Err(format!("A {width}x{height} watermark is {expected} bytes, not {}", rgba.len()));
    }
    set_export_mark(engine, width, height, x, y, opacity, |engine, texture| engine.texture_pool.upload_rgba(texture, 0, 0, width, height, rgba))
}

/// The mark checked, its pixels uploaded by `upload` into a texture of its
/// size, and then put in place of any mark before, whose texture is freed.
/// On a failure the mark before stays, and nothing is held.
fn set_export_mark(
    engine: &mut EngineInner,
    width: u32,
    height: u32,
    x: i32,
    y: i32,
    opacity: f32,
    upload: impl FnOnce(&EngineInner, crate::gpu::texture_pool::TextureHandle) -> Result<(), String>,
) -> Result<(), String> {
    let placement = lopsy_core::watermark::Mark::new(x, y, width, height, opacity)?;
    let max = engine.texture_pool.max_size();
    if width > max || height > max {
        return Err(format!("A {width}x{height} watermark is larger than this device's graphics can draw ({max} on a side)"));
    }
    let texture = engine.texture_pool.acquire(width, height)?;
    if let Err(e) = upload(engine, texture) {
        engine.texture_pool.release(texture);
        return Err(e);
    }
    // Read 1:1 with textureLoad; nearest keeps any other read exact too.
    engine.texture_pool.set_nearest_filter(texture);
    let photo = engine.export_photo.get_or_insert_with(Default::default);
    let old = photo.mark.replace(crate::develop::export_photo::Mark { placement, texture });
    if let Some(old) = old {
        engine.texture_pool.release(old.texture);
    }
    engine.needs_present = true;
    Ok(())
}

/// No watermark; its texture is freed.
pub fn clear_export_watermark(engine: &mut EngineInner) {
    let Some(photo) = engine.export_photo.as_mut() else { return };
    if let Some(mark) = photo.mark.take() {
        engine.texture_pool.release(mark.texture);
        engine.needs_present = true;
    }
    if photo.sharpen.is_none() {
        engine.export_photo = None;
    }
}

/// Turn the develop working space on or off (`develop::working_space`).
/// On, the chain holds linear Rec. 2020 from the RAW step (with a RAW
/// develop state) or the input step (without one) to the output step, and
/// the live frame, the exports and the statistics go through the output
/// step. `source` says how the composite is encoded when there is no RAW
/// develop state: 0 sRGB, 1 Display P3. Off, everything is as it was.
/// Turning it on fails, leaving it off, when the texture pool is 8-bit
/// (WebGL without `EXT_color_buffer_float`): the linear chain would clip
/// to 0..1 at 8 bits there. Turning it off always succeeds.
pub fn set_develop_working_space(engine: &mut EngineInner, on: bool, source: u8) -> Result<(), String> {
    if on {
        crate::gpu::require_float_pool(engine.texture_pool.use_float(), "The develop working space")?;
    }
    if !on {
        // The stages only the working space runs go with it.
        if let Some(ws) = engine.develop.working_space.take() {
            ws.release(&mut engine.texture_pool);
        }
        engine.needs_recomposite = true;
        return Ok(());
    }
    let source = SourceEncoding::from_code(source)?;
    // On again: the stages set stay, with the new source encoding.
    let ws = engine.develop.working_space.get_or_insert_with(|| WorkingSpace::new(source));
    ws.source = source;
    engine.needs_recomposite = true;
    Ok(())
}

/// Color by hue on the composite, after the image adjustments: 24 values,
/// (hue, saturation, luminance) per band in −100..100, bands in the order
/// red, orange, yellow, green, aqua, blue, purple, magenta
/// (`lopsy_core::color_mixer`). This is the pass of the chain without the
/// working space, and it keeps ±100: its saturation is held at the sRGB
/// gamut's edge, so it has no room past it. With the working space Color by
/// hue is the look pass's (`set_develop_look`), which takes −150..150.
pub fn set_image_color_mixer(engine: &mut EngineInner, values: &[f32]) -> Result<(), String> {
    let values: [f32; color_mixer::VALUES_LEN] = values
        .try_into()
        .map_err(|_| format!("Color mixer values must be exactly {} floats", color_mixer::VALUES_LEN))?;
    if !values.iter().all(|v| v.is_finite()) {
        return Err("Color mixer values must be finite".to_string());
    }
    engine.develop.color_mixer = Some(values.map(|v| v.clamp(-100.0, 100.0)));
    engine.needs_recomposite = true;
    Ok(())
}

/// Stop the color mixer: the composite is shown without it.
pub fn clear_image_color_mixer(engine: &mut EngineInner) {
    engine.develop.color_mixer = None;
    engine.needs_recomposite = true;
}

/// Sharpening and noise reduction: `[amount 0..150, radius 0.5..3 (full-
/// resolution px), edges 0..150, nrLuminance 0..150, nrColor 0..100,
/// nrDetail 0..100, pixelScale (working width / full width)]`, clamped.
/// `nrLuminance` past 100 widens the bilateral's range with the mix whole.
/// See `lopsy_core::detail` for where and how they run.
pub fn set_image_detail(engine: &mut EngineInner, values: &[f32]) -> Result<(), String> {
    engine.develop.detail = Some(lopsy_core::detail::DetailSettings::from_values(values)?);
    engine.needs_recomposite = true;
    Ok(())
}

pub fn clear_image_detail(engine: &mut EngineInner) {
    engine.develop.detail = None;
    engine.needs_recomposite = true;
}

/// Large details, small details and haze: `[large −100..150, small
/// −100..150, haze −150..100, pixelScale]`, clamped. With the working space, haze acts on
/// scene data before the tone pass and the two details on rendered data
/// after it (`lopsy_core::linear_detail`); without it, all three on encoded
/// values (`lopsy_core::detail`).
pub fn set_image_local_contrast(engine: &mut EngineInner, values: &[f32]) -> Result<(), String> {
    engine.develop.local_contrast = Some(lopsy_core::detail::LocalContrastSettings::from_values(values)?);
    engine.needs_recomposite = true;
    Ok(())
}

pub fn clear_image_local_contrast(engine: &mut EngineInner) {
    engine.develop.local_contrast = None;
    engine.needs_recomposite = true;
}

/// Defringe: `[purple amount 0..100, purple hue, purple width, green
/// amount 0..100, green hue, green width, pixelScale]`, hues and widths in
/// OkLCh degrees, held to `lopsy_core::defringe`'s ranges. With the working
/// space only: purple and green fringes taken out near strong edges on
/// scene data (stage 2f). Both amounts 0 runs nothing.
pub fn set_develop_defringe(engine: &mut EngineInner, values: &[f32]) -> Result<(), String> {
    let s = lopsy_core::defringe::DefringeSettings::from_values(values)?;
    engine.develop.linear_mut("Edge Fringing")?.defringe = s.draws().then_some(s);
    engine.needs_recomposite = true;
    Ok(())
}

/// No defringe.
pub fn clear_develop_defringe(engine: &mut EngineInner) {
    if engine.develop.working_space.as_mut().and_then(|ws| ws.defringe.take()).is_some() {
        engine.needs_recomposite = true;
    }
}

/// Areas: `lopsy_core::areas::STRIDE` (16) floats per area, at most 8;
/// the layout is in `lopsy_core::areas`. An empty slice is the same as
/// `clear_image_areas`.
pub fn set_image_areas(engine: &mut EngineInner, values: &[f32]) -> Result<(), String> {
    engine.develop.areas = lopsy_core::areas::parse_areas(values)?.0;
    engine.needs_recomposite = true;
    Ok(())
}

pub fn clear_image_areas(engine: &mut EngineInner) {
    engine.develop.areas.clear();
    engine.clear_area_layers();
    engine.develop.masks.reset(&mut engine.texture_pool);
    engine.develop.area_overlay = None;
    engine.needs_recomposite = true;
}

/// What composed area `index` (kind 2 in `set_image_areas`, 0..`MAX_AREAS`)
/// is made of, replacing what was set: `components`, 12 floats each, and
/// `strokes`, the brushes' strokes, in the layout of `lopsy_core::mask`
/// (whole-document pixels). Validated and clamped there; a malformed block
/// is an error and changes nothing. It stays until `clear_image_area_mask`
/// or `clear_image_areas`. A composed area with no mask set has the value 0.
pub fn set_image_area_mask(engine: &mut EngineInner, index: u32, components: &[f32], strokes: &[f32]) -> Result<(), String> {
    let index = index as usize;
    if index >= lopsy_core::areas::MAX_AREAS {
        return Err(format!("Area index must be below {}", lopsy_core::areas::MAX_AREAS));
    }
    let mask = lopsy_core::mask::parse(components, strokes)?;
    if engine.develop.masks.set(index, components, strokes, mask) {
        engine.needs_recomposite = true;
    }
    Ok(())
}

/// Area `index`'s composed mask off; an index out of range does nothing.
pub fn clear_image_area_mask(engine: &mut EngineInner, index: u32) {
    if (index as usize) < lopsy_core::areas::MAX_AREAS {
        engine.develop.masks.clear(index as usize);
        engine.needs_recomposite = true;
    }
}

/// What a range picker selects: `[L, a, b]` (`lopsy_core::mask::reference`:
/// brightness 0..1 and the chromaticity) averaged over the pixels whose
/// centres lie within `radius` (0..64, rounded) document pixels of pixel
/// (`x`, `y`), read from the composite at stage 1 (the layers, before the
/// RAW step and every edit) through the reference decode, as the ranges
/// are measured. Changes nothing in the document.
pub fn sample_mask_reference(engine: &mut EngineInner, x: f32, y: f32, radius: f32) -> Read<Vec<f32>> {
    let (w, h) = (engine.doc_width as i32, engine.doc_height as i32);
    if !(x.is_finite() && y.is_finite() && radius.is_finite()) || w == 0 || h == 0 {
        return Read::failed("Sample position must be finite numbers inside a document".to_string());
    }
    let r = radius.clamp(0.0, 64.0).round() as i32;
    let (cx, cy) = ((x.floor() as i32).clamp(0, w - 1), (y.floor() as i32).clamp(0, h - 1));
    let (x0, y0) = ((cx - r).max(0), (cy - r).max(0));
    let (x1, y1) = ((cx + r).min(w - 1), (cy + r).min(h - 1));
    let (source, background) = match stage_one_source(engine) {
        Ok(source) => source,
        Err(e) => return Read::failed(e),
    };
    let decode = crate::develop::masks::reference_decode(engine);
    let (pw, ph) = ((x1 - x0 + 1) as u32, (y1 - y0 + 1) as u32);
    engine.gpu().read_rgba_f32(source, x0, y0, pw, ph).map(move |mut px| {
        if let Some(background) = background {
            crate::develop::masks::over_background(&mut px, background);
        }
        lopsy_core::mask::mean_reference(&px, pw as usize, (x0, y0), (cx, cy), r, &decode).to_vec()
    })
}

/// What a picker reads stage 1 from: for the usual one-photo document its
/// layer's texture, to be laid over the background colour returned with it
/// (`masks::stage_one_layer`), so the composite and the frame are left as
/// they are (review 4.9); otherwise the composite, after compositing the
/// layers into it, which the next frame then replaces.
fn stage_one_source(engine: &mut EngineInner) -> Result<(TextureHandle, Option<[f32; 4]>), String> {
    if let Some((texture, background)) = crate::develop::masks::stage_one_layer(engine) {
        return Ok((texture, Some(background)));
    }
    compositor::composite_layers_only(engine)?;
    Ok((engine.composite_texture, None))
}

// An area's layer (`lopsy_core::areas`, "An area's layer"): after the areas
// pass, the image is run through the document's develop stages again with
// the area's own settings, and the result is laid over the image through
// the area's mask. `index` is the area's place in `set_image_areas`
// (0..`MAX_AREAS`). What is set stays until `clear_image_area_layer`,
// `clear_image_area_layers` or `clear_image_areas`: a host that changes
// which area is at an index clears and sets them again.

/// Area `index`'s layer, made if it has none yet.
fn area_layer(engine: &mut EngineInner, index: u32) -> Result<&mut crate::engine::AreaLayer, String> {
    let index = index as usize;
    if index >= lopsy_core::areas::MAX_AREAS {
        return Err(format!("Area index must be below {}", lopsy_core::areas::MAX_AREAS));
    }
    if engine.develop.area_layers.len() <= index {
        engine.develop.area_layers.resize(index + 1, None);
    }
    engine.needs_recomposite = true;
    Ok(engine.develop.area_layers[index].get_or_insert_with(Default::default))
}

/// Whites, blacks and vibrance of area `index`'s layer, −100..100 each as
/// `set_image_whites`, `set_image_blacks` and `set_image_vibrance` take them
/// (Lopsy's image adjustments, the chain without the working space).
pub fn set_image_area_tone(engine: &mut EngineInner, index: u32, whites: f32, blacks: f32, vibrance: f32) -> Result<(), String> {
    if ![whites, blacks, vibrance].iter().all(|v| v.is_finite()) {
        return Err("Area tone values must be finite".to_string());
    }
    let layer = area_layer(engine, index)?;
    layer.adjustments.whites = whites;
    layer.adjustments.blacks = blacks;
    layer.adjustments.vibrance = vibrance;
    Ok(())
}

/// The curves of area `index`'s layer: the packed 256×4 LUT of
/// `set_image_curves_lut`. Its texture is the layer's until the layer is cleared.
pub fn set_image_area_curves_lut(engine: &mut EngineInner, index: u32, lut: &[u8]) -> Result<(), String> {
    if lut.len() != 256 * 4 {
        return Err("Curves LUT must be exactly 256 * 4 bytes".to_string());
    }
    let existing = area_layer(engine, index)?.adjustments.curves_texture;
    let tex = match existing {
        Some(tex) => tex,
        None => engine.texture_pool.acquire(256, 1)?,
    };
    if let Err(e) = engine.texture_pool.upload_rgba(tex, 0, 0, 256, 1, lut) {
        if existing.is_none() {
            engine.texture_pool.release(tex);
        }
        return Err(e);
    }
    let layer = area_layer(engine, index)?;
    layer.adjustments.curves_texture = Some(tex);
    layer.adjustments.has_curves = true;
    Ok(())
}

/// Colour grading of area `index`'s layer, with the 18-float block of
/// `set_image_color_grading`.
pub fn set_image_area_color_grading(engine: &mut EngineInner, index: u32, values: &[f32]) -> Result<(), String> {
    if values.len() != 18 {
        return Err("Color grading values must be exactly 18 floats".to_string());
    }
    if !values.iter().all(|v| v.is_finite()) {
        return Err("Color grading values must be finite".to_string());
    }
    let adj = &mut area_layer(engine, index)?.adjustments;
    let wheel = |i: usize| [values[i], values[i + 1], values[i + 2], values[i + 3]];
    adj.cg_shadows = wheel(0);
    adj.cg_midtones = wheel(4);
    adj.cg_highlights = wheel(8);
    adj.cg_global = wheel(12);
    adj.cg_exponent = values[16];
    adj.cg_width = values[17];
    adj.cg_enabled = true;
    Ok(())
}

/// Color by hue of area `index`'s layer: the 24 values of `set_image_color_mixer`.
pub fn set_image_area_color_mixer(engine: &mut EngineInner, index: u32, values: &[f32]) -> Result<(), String> {
    let values: [f32; color_mixer::VALUES_LEN] = values
        .try_into()
        .map_err(|_| format!("Color mixer values must be exactly {} floats", color_mixer::VALUES_LEN))?;
    if !values.iter().all(|v| v.is_finite()) {
        return Err("Color mixer values must be finite".to_string());
    }
    area_layer(engine, index)?.color_mixer = Some(values.map(|v| v.clamp(-100.0, 100.0)));
    Ok(())
}

/// Sharpening and noise reduction of area `index`'s layer: the values of `set_image_detail`.
pub fn set_image_area_detail(engine: &mut EngineInner, index: u32, values: &[f32]) -> Result<(), String> {
    let settings = lopsy_core::detail::DetailSettings::from_values(values)?;
    area_layer(engine, index)?.detail = Some(settings);
    Ok(())
}

/// Large details, small details and haze of area `index`'s layer: the values
/// of `set_image_local_contrast`. The blurs are of the image as the area's
/// layer receives it, after the document's own edits.
pub fn set_image_area_local_contrast(engine: &mut EngineInner, index: u32, values: &[f32]) -> Result<(), String> {
    let settings = lopsy_core::detail::LocalContrastSettings::from_values(values)?;
    area_layer(engine, index)?.local_contrast = Some(settings);
    Ok(())
}

/// Vignette and grain of area `index`'s layer: the values of `set_image_finish`.
pub fn set_image_area_finish(engine: &mut EngineInner, index: u32, values: &[f32]) -> Result<(), String> {
    let settings = lopsy_core::finish::FinishSettings::from_values(values)?;
    area_layer(engine, index)?.finish = Some(settings);
    Ok(())
}

/// Area `index`'s layer off: the area keeps its mask and built-in adjustments.
pub fn clear_image_area_layer(engine: &mut EngineInner, index: u32) {
    engine.clear_area_layer(index as usize);
    engine.needs_recomposite = true;
}

/// Every area's layer off.
pub fn clear_image_area_layers(engine: &mut EngineInner) {
    engine.clear_area_layers();
    engine.needs_recomposite = true;
}

/// Show area `index`'s mask in red on screen (never in exports); −1, or an
/// index with no area, shows none.
pub fn set_image_area_overlay(engine: &mut EngineInner, index: i32) {
    engine.develop.area_overlay = usize::try_from(index).ok();
    engine.needs_recomposite = true;
}

/// The shaped vignette and grain (`lopsy_core::finish`): 9 floats
/// `[vignetteAmount −100..100, size 0..100, roundness −100..100,
/// feather 0..100, grainAmount 0..150, grainSize 0..150,
/// grainRoughness 0..100, seed, grainScale]`, clamped. `grainScale` is how
/// many document pixels one pixel of the frame grain is sized on is, up to
/// 16: the host chooses that frame.
pub fn set_image_finish(engine: &mut EngineInner, values: &[f32]) -> Result<(), String> {
    engine.develop.finish = Some(lopsy_core::finish::FinishSettings::from_values(values)?);
    engine.needs_recomposite = true;
    Ok(())
}

pub fn clear_image_finish(engine: &mut EngineInner) {
    engine.develop.finish = None;
    engine.needs_recomposite = true;
}

/// Show the sharpening edge mask as grey on the live frame (white where it
/// sharpens fully) while `on`, for Alt-drag on the sharpening sliders. Needs
/// detail settings; never in exports.
pub fn set_image_detail_mask_view(engine: &mut EngineInner, on: bool) {
    engine.develop.detail_mask_view = on;
    engine.needs_recomposite = true;
}

/// Mark clipped pixels on the live frame (never in exports): shadows in
/// blue where any channel is at or below 0, highlights in red where any is
/// at or above 1, after the whole develop chain. With the working space it
/// runs on the screen's output, where every channel is inside 0..1, and
/// marks what shows as 0 or 255; in the HDR view (`set_develop_hdr`) the
/// top is the peak, not white, so it marks what clips at the peak.
pub fn set_clipping_warning(engine: &mut EngineInner, shadows: bool, highlights: bool) {
    engine.develop.clipping_warning = (shadows, highlights);
    engine.needs_recomposite = true;
}

/// Mark in a flat middle grey, on the live frame only (never in exports),
/// the colours an SDR file in `proof` cannot hold: what its output step
/// would map onto the boundary or pale from over white
/// (`lopsy_core::output::out_of_gamut`), whatever the screen is. Only with
/// the working space. sRGB, Display P3 and Adobe RGB (1998) are proofs;
/// `None`, Rec. 2020 (the working space itself, which holds every colour),
/// ROMM RGB (which holds Rec. 2020) and the HDR targets are off.
pub fn set_gamut_warning(engine: &mut EngineInner, proof: Option<lopsy_core::output::OutputTarget>) {
    use lopsy_core::output::OutputTarget;
    engine.develop.gamut_warning = proof.filter(|t| matches!(t, OutputTarget::Srgb | OutputTarget::DisplayP3 | OutputTarget::AdobeRgb));
    engine.needs_recomposite = true;
}

/// What `profile` is, as the JSON of `lopsy_core::icc::ProfileSummary`,
/// or the sentence that says why it cannot be used to preview a print.
/// Reads the bytes only; the engine is not involved.
pub fn describe_print_profile(profile: &[u8]) -> Result<String, String> {
    let summary = lopsy_core::icc::Profile::parse(profile)?.summary();
    serde_json::to_string(&summary).map_err(|e| e.to_string())
}

/// Bakes the print preview of the ICC `profile` (`lopsy_core::print_preview`)
/// through `intent` (0 perceptual, 1 relative colorimetric, 2 saturation),
/// with the paper's white and the ink's black shown or not, and keeps it on
/// the GPU; whether it is shown is `show_print_preview`'s, and stays as it
/// was. A profile that cannot be read leaves the preview as it was and
/// returns the sentence. Returns the profile's summary as JSON.
pub fn set_print_preview(engine: &mut EngineInner, profile: &[u8], intent: u32, paper_white: bool, ink_black: bool) -> Result<String, String> {
    use lopsy_core::print_preview::{bake, PreviewOptions};
    let intent = lopsy_core::icc::Intent::from_code(intent)?;
    // The same file as last time is not read again (a change of intent or of a switch).
    let is_same = engine.print_profile.as_ref().is_some_and(|(bytes, _)| bytes.as_slice() == profile);
    if !is_same {
        let parsed = lopsy_core::icc::Profile::parse(profile)?;
        engine.print_profile = Some((profile.to_vec(), parsed));
    }
    let Some((_, parsed)) = engine.print_profile.as_ref() else {
        return Err("No printer profile is held".to_string());
    };
    let table = bake(parsed, &PreviewOptions { intent, paper_white, ink_black })?;
    let summary = serde_json::to_string(&parsed.summary()).map_err(|e| e.to_string())?;
    let existing = engine.print_preview.map(|p| p.texture);
    let texture = match crate::develop::print_preview::upload(engine, existing, &table) {
        Ok(t) => t,
        Err(e) => {
            engine.print_preview = None;
            engine.needs_recomposite = true;
            return Err(e);
        }
    };
    let (is_shown, warns) = engine.print_preview.map_or((false, false), |p| (p.is_shown, p.warns));
    engine.print_preview = Some(crate::develop::print_preview::PrintPreview { texture, size: table.size as i32, is_shown, warns });
    engine.needs_recomposite = true;
    Ok(summary)
}

/// Shows or hides the print preview on the live frame (never in exports),
/// and its gamut warning: a flat middle grey where the printer cannot make
/// the colour. Only with the working space, and only once a profile is set
/// (`set_print_preview`); otherwise nothing is drawn.
pub fn show_print_preview(engine: &mut EngineInner, show: bool, warn: bool) {
    if let Some(p) = engine.print_preview.as_mut() {
        p.is_shown = show;
        p.warns = warn;
    }
    engine.needs_recomposite = true;
}

/// Forgets the print preview's table and gives its texture back.
pub fn clear_print_preview(engine: &mut EngineInner) {
    if let Some(p) = engine.print_preview.take() {
        engine.texture_pool.release(p.texture);
    }
    engine.print_profile = None;
    engine.needs_recomposite = true;
}

/// Has the live frame's output step render for the file space `target`
/// (an SDR file's: never an HDR target) in place of the screen's, while an
/// export is drawn on the canvas and copied out
/// (`EngineInner::canvas_file_output`); `None` gives the screen its own
/// space back. Only with the working space: without it no output step runs.
pub fn set_canvas_file_output(engine: &mut EngineInner, target: Option<lopsy_core::output::OutputTarget>) {
    let target = target.filter(|t| !t.is_hdr());
    if engine.canvas_file_output != target {
        engine.canvas_file_output = target;
        engine.needs_recomposite = true;
    }
}

/// The gamut warning's proof for a colour-space code as the exports take
/// them (0 sRGB, 1 Display P3, 2 Rec. 2020, 3 Adobe RGB (1998)
/// compatible, 4 ROMM RGB); `None` for a negative or unknown code.
pub fn gamut_warning_proof(code: i32) -> Option<lopsy_core::output::OutputTarget> {
    u8::try_from(code).ok().and_then(|c| lopsy_core::output::OutputTarget::from_code(c).ok())
}

/// The white balance that makes the patch of `radius` document pixels
/// around (`x`, `y`) neutral, as `[temperature, tint]` in the Photonamous
/// recipe's units (`lopsy_core::develop_stats::neutral_temperature_tint`).
/// The patch is read from the document's layers composited without the
/// RAW develop stage or any adjustment: for a RAW document, camera RGB at
/// the as-shot balance, so the answer is absolute; otherwise the encoded
/// pixels, so it is the shift that neutralizes them. A RAW photo whose
/// settings carry `clipLevels` has its clipped and reconstructed pixels
/// left out of the measurement. Changes nothing in
/// the document; the next frame rebuilds the live composite.
pub fn sample_neutral_white_balance(engine: &mut EngineInner, x: f32, y: f32, radius: f32) -> Read<Vec<f32>> {
    let (w, h) = (engine.doc_width as i32, engine.doc_height as i32);
    if !(x.is_finite() && y.is_finite() && radius.is_finite()) || w == 0 || h == 0 {
        return Read::failed("Sample position must be finite numbers inside a document".to_string());
    }
    let r = radius.clamp(0.0, 64.0).round() as i32;
    let (cx, cy) = (x.floor() as i32, y.floor() as i32);
    let (x0, y0) = ((cx - r).clamp(0, w - 1), (cy - r).clamp(0, h - 1));
    let (x1, y1) = ((cx + r).clamp(0, w - 1), (cy + r).clamp(0, h - 1));
    let (source, background) = match stage_one_source(engine) {
        Ok(source) => source,
        Err(e) => return Read::failed(e),
    };
    let is_raw = engine.develop.raw.is_some();
    // A RAW photo's clipped and reconstructed pixels are not measurements.
    let clip = engine.develop.raw.as_ref().and_then(|state| state.settings.clip_levels);
    let (pw, ph) = ((x1 - x0 + 1) as u32, (y1 - y0 + 1) as u32);
    let Some(background) = background else {
        return engine
            .gpu()
            .read_rgba_u16(source, x0, y0, pw, ph)
            .map(move |px| develop_stats::neutral_temperature_tint_clipped(&px, is_raw, clip).to_vec());
    };
    engine.gpu().read_rgba_f32(source, x0, y0, pw, ph).map(move |mut px| {
        crate::develop::masks::over_background(&mut px, background);
        // As the 16-bit read of the composite would give them.
        let px: Vec<u16> = px.iter().map(|&v| (v.clamp(0.0, 1.0) * 65535.0 + 0.5) as u16).collect();
        develop_stats::neutral_temperature_tint_clipped(&px, is_raw, clip).to_vec()
    })
}

/// Long edge of the downscaled copy the histogram is counted from.
pub const HISTOGRAM_MAX_EDGE: u32 = 512;

/// The histogram of what the user sees: the composite after the RAW
/// develop stage and the image adjustments (before the final blit),
/// box-downscaled on the GPU to at most `HISTOGRAM_MAX_EDGE` on its long
/// edge, read back as RGBA8 and binned on the CPU into 4 × 256 bins: red,
/// green, blue, then Rec. 709 luminance of the encoded values
/// (`lopsy_core::develop_stats`). Draws the frame first if it is stale.
/// Changes nothing in the document. A Lab document's composite is encoded
/// Lab, so its bins are not RGB.
///
/// With the working space it counts the image as the output step renders
/// it for sRGB (`compositor::statistics_image`), whatever the screen is,
/// and without the screen-only views, so the histogram and Auto tone do
/// not depend on the display.
pub fn read_develop_histogram(engine: &mut EngineInner) -> Read<Vec<u32>> {
    compositor::want_rendered(engine);
    if engine.needs_recomposite {
        compositor::render(engine);
    }
    let composite = compositor::statistics_image(engine, None).unwrap_or(engine.composite_texture);
    if engine.texture_pool.get(composite).is_none() {
        return Read::ready(Ok(vec![0; develop_stats::HISTOGRAM_LEN]));
    }
    let (w, h) = (engine.doc_width, engine.doc_height);
    thumbnail_gpu::read_box_thumbnail(&*engine, composite, w, h, HISTOGRAM_MAX_EDGE, thumbnail_gpu::COLOUR)
        .map(|thumb| develop_stats::histogram_from_rgba8(thumb.get(8..).unwrap_or(&[])))
}

/// The histogram of the HDR rendering, for the region right of white: the
/// last live frame's rendered image through the HDR output for the HDR
/// canvas in sRGB primaries with highlights up to `peak` (units of SDR
/// white), whatever the screen is and without the screen-only views,
/// box-downscaled on the GPU to at most `HISTOGRAM_MAX_EDGE` on its long
/// edge, read as floats and binned on the CPU
/// (`lopsy_core::output::hdr_histogram`): 4 × 256 bins, red, green, blue,
/// then Rec. 709 luminance of the encoded values, over the encoded range
/// from black (bin 0) to the peak (bin 255), with white at
/// `lopsy_core::output::hdr_histogram_white_bin(peak)`. Draws the frame
/// first if it is stale. Fails without the working space. Changes nothing
/// in the document; `read_develop_histogram` and Auto tone are untouched.
pub fn read_hdr_histogram(engine: &mut EngineInner, peak: f32) -> Read<Vec<u32>> {
    if engine.develop.working_space.is_none() {
        return Read::failed("The document has no working space".to_string());
    }
    compositor::want_rendered(engine);
    if engine.needs_recomposite {
        compositor::render(engine);
    }
    let peak = lopsy_core::output::hdr_peak(peak);
    let Some(image) = compositor::hdr_statistics_image(engine, peak) else {
        return Read::failed("No frame has been rendered in the working space".to_string());
    };
    let (tw, th) = thumbnail_gpu::thumbnail_size(engine.doc_width, engine.doc_height, HISTOGRAM_MAX_EDGE);
    let thumb = match engine.texture_pool.acquire(tw, th) {
        Ok(t) => t,
        Err(e) => return Read::failed(e),
    };
    let params = crate::gpu::params::core::ThumbnailBoxParams { dst_size: [tw as f32, th as f32], channel: thumbnail_gpu::COLOUR, region: lopsy_core::tile::NO_REGION };
    let _ = engine
        .pass(&engine.shaders.thumbnail_box, params)
        .texture("u_tex", image)
        .draw(crate::gpu::pass::Target::Texture(thumb));
    let read = engine.gpu().read_rgba_f32(thumb, 0, 0, tw, th).map(move |pixels| lopsy_core::output::hdr_histogram(&pixels, peak));
    engine.texture_pool.release(thumb);
    read
}

/// `set_raw_develop` with the settings as the JSON `setRawDevelop` takes,
/// and the base curve beside it as floats rather than in the JSON: a tick
/// of exposure or white balance then neither writes nor reads thousands of
/// numbers as text, and the engine compares the curve with the one it holds
/// before it builds or uploads anything (review 4.7).
pub fn set_raw_develop_json(engine: &mut EngineInner, json: &str, base_curve: Option<Vec<f32>>) -> Result<(), String> {
    let wire: RawDevelopJson = serde_json::from_str(json).map_err(|e| format!("Raw develop settings: {e}"))?;
    let (settings, reference, controls) = wire.into_parts(base_curve);
    set_raw_develop_with_controls(engine, settings, reference, controls)
}

/// `set_raw_develop_json` with the base curve in the JSON (`baseCurve`, as
/// a RAW description's `developDefaults` carries it): for the tests and
/// the command line, which set the stage once, not on every tick.
pub fn set_raw_develop_json_whole(engine: &mut EngineInner, json: &str) -> Result<(), String> {
    let mut value: serde_json::Value = serde_json::from_str(json).map_err(|e| format!("Raw develop settings: {e}"))?;
    let curve = match value.as_object_mut().and_then(|o| o.remove("baseCurve")) {
        Some(c) => serde_json::from_value::<Option<Vec<f32>>>(c).map_err(|e| format!("Raw develop base curve: {e}"))?,
        None => None,
    };
    set_raw_develop_json(engine, &value.to_string(), curve)
}

/// `setRawDevelop`'s JSON, read once: the settings
/// (`lopsy_core::raf::develop::RawDevelopSettings`), the range masks'
/// reference (`referenceCamToRgb`, `referenceExposureEv`) and the profile
/// controls (`profileAmount`, `calibration`, `profileWeight`) beside them.
/// A field it does not name is refused, so a host that misspells one, or
/// carries one the engine dropped, hears of it rather than having it
/// ignored. A field added to the settings is added here too
/// (`the_wire_struct_reads_every_settings_field` fails until it is).
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct RawDevelopJson {
    wb_ratio: [f32; 3],
    cam_to_rgb: [f32; 9],
    exposure_ev: f32,
    saturation: f32,
    highlight_desaturation: bool,
    #[serde(default)]
    look: Option<lopsy_core::film_look::FilmLook>,
    #[serde(default)]
    clip_levels: Option<[f32; 3]>,
    #[serde(default)]
    noise: Option<lopsy_core::noise_profile::NoiseProfile>,
    #[serde(default)]
    reference_cam_to_rgb: Option<[f32; 9]>,
    #[serde(default)]
    reference_exposure_ev: Option<f32>,
    #[serde(default)]
    profile_amount: Option<f32>,
    #[serde(default)]
    calibration: Option<lopsy_core::camera_calibration::Calibration>,
    #[serde(default)]
    profile_weight: Option<f32>,
}

impl RawDevelopJson {
    fn into_parts(self, base_curve: Option<Vec<f32>>) -> (RawDevelopSettings, lopsy_core::mask::ReferenceSettings, lopsy_core::camera_calibration::ProfileControls) {
        let settings = RawDevelopSettings {
            wb_ratio: self.wb_ratio,
            cam_to_rgb: self.cam_to_rgb,
            exposure_ev: self.exposure_ev,
            saturation: self.saturation,
            highlight_desaturation: self.highlight_desaturation,
            base_curve,
            look: self.look,
            clip_levels: self.clip_levels,
            noise: self.noise,
        };
        let reference = lopsy_core::mask::ReferenceSettings {
            reference_cam_to_rgb: self.reference_cam_to_rgb,
            reference_exposure_ev: self.reference_exposure_ev,
        };
        let defaults = lopsy_core::camera_calibration::ProfileControls::default();
        let controls = lopsy_core::camera_calibration::ProfileControls {
            profile_amount: self.profile_amount.unwrap_or(defaults.profile_amount),
            calibration: self.calibration,
            profile_weight: self.profile_weight,
        };
        (settings, reference, controls)
    }
}

/// The last live frame's rendered image, the working space's linear
/// Rec. 2020 before the output step: straight-alpha RGBA as 32-bit floats,
/// `doc_width × doc_height` texels row by row from the top, unclamped (1.0
/// is white; above it is HDR headroom). Draws the frame first if it is
/// stale. Fails without the working space. Changes nothing in the document.
pub fn read_rendered_f32(engine: &mut EngineInner) -> Read<Vec<f32>> {
    if engine.develop.working_space.is_none() {
        return Read::failed("The document has no working space".to_string());
    }
    compositor::want_rendered(engine);
    if engine.needs_recomposite {
        compositor::render(engine);
    }
    let Some(rendered) = engine.develop.working_space.and_then(|ws| ws.rendered) else {
        return Read::failed("No frame has been rendered in the working space".to_string());
    };
    let (w, h) = (engine.doc_width, engine.doc_height);
    engine.gpu().read_rgba_f32(rendered, 0, 0, w, h)
}

/// The HDR view of the live frame: `on` renders the working space's live
/// frame for the HDR canvas with highlights up to `peak` (units of SDR
/// white: 4.0 is two stops above it; clamped to 1..=64, a value that is
/// not a number is the default 4.0) while the screen is HDR
/// (`EngineInner::screen_is_hdr`); off shows the SDR rendering, as an
/// ordinary screen will, without reconfiguring the canvas. On a screen that
/// is not HDR it changes nothing on screen. Lopsy, without the working
/// space, is never affected.
pub fn set_develop_hdr(engine: &mut EngineInner, on: bool, peak: f32) {
    let view = crate::develop::output::HdrView { on, peak: lopsy_core::output::hdr_peak(peak) };
    if engine.develop_hdr != view {
        engine.develop_hdr = view;
        engine.needs_recomposite = true;
    }
}

/// The HDR rendering of the document for a file
/// (`compositor::composite_for_export_hdr_f32`): the whole export chain at
/// the document's size, then the output step for linear Rec. 2020 with
/// highlights up to `peak` (units of SDR white). `doc_width × doc_height`
/// straight-alpha RGBA f32 texels, rows from the top; 1.0 is SDR white.
/// Fails without the working space. The next frame rebuilds the live
/// composite.
pub fn read_hdr_output_f32(engine: &mut EngineInner, peak: f32) -> Read<Vec<f32>> {
    compositor::composite_for_export_hdr_f32(engine, peak)
}

/// [`read_hdr_output_f32`] at `width × height`
/// (`compositor::composite_for_export_hdr_f32_sized`): the whole export
/// chain at the document's size, the rendered image box-reduced on the GPU
/// to `width × height`, then the output step for linear Rec. 2020 up to
/// `peak`. `width × height` straight-alpha RGBA f32 texels, rows from the
/// top; 1.0 is SDR white. With [`composite_for_export_sized`] at the same
/// size it is the same picture, for a gain map. Fails without the working
/// space, for an empty size, and for one larger than the document on either
/// axis. The next frame rebuilds the live composite.
pub fn read_hdr_output_f32_sized(engine: &mut EngineInner, peak: f32, width: u32, height: u32) -> Read<Vec<f32>> {
    compositor::composite_for_export_hdr_f32_sized(engine, peak, width, height)
}

/// The 8-bit sRGB export at `width × height`
/// (`compositor::composite_for_export_sized`): `width × height × 4` bytes,
/// RGBA, straight alpha, rows from the top, the SDR twin of
/// [`read_hdr_output_f32_sized`] at the same size. Fails for an empty size
/// and for one larger than the document on either axis. The next frame
/// rebuilds the live composite.
pub fn composite_for_export_sized(engine: &mut EngineInner, width: u32, height: u32) -> Read<Vec<u8>> {
    compositor::composite_for_export_sized(engine, width, height)
}

// ---------------------------------------------------------------------------
// Tone, colour and curves on linear data (with the working space)
// ---------------------------------------------------------------------------
//
// These drive the tone pass (`develop::tone`, `lopsy_core::scene_tone`) and
// the look pass (`develop::look`, `lopsy_core::look`), which run only with
// the working space. Lopsy's image adjustments, the old colour by hue and
// the old areas pass do not run with it, so their setters change nothing
// then; these replace them. All zeros is the identity.

/// Tone on scene data: `lopsy_core::scene_tone::ToneSliders::parse`'s 8
/// floats (exposure EV, temperature, tint, contrast, highlights, shadows,
/// whites, blacks; recipe units: exposure −10..10 EV, temperature and tint
/// −200..200, the rest −150..150, clamped). For a RAW photo, send exposure,
/// temperature and tint as 0: the RAW step applies the photo's own.
pub fn set_develop_tone(engine: &mut EngineInner, values: &[f32]) -> Result<(), String> {
    let sliders = lopsy_core::scene_tone::ToneSliders::parse(values)?;
    engine.develop.linear_mut("Tone")?.tone = (!sliders.is_identity()).then_some(sliders);
    engine.needs_recomposite = true;
    Ok(())
}

/// Colour on rendered linear data: `lopsy_core::look::LookSettings::parse`'s
/// 44 floats (vibrance and saturation −100..150, Color by hue's 24 with hue
/// and luminance −150..150 and saturation −100..150, the grade's 18), clamped.
pub fn set_develop_look(engine: &mut EngineInner, values: &[f32]) -> Result<(), String> {
    let look = lopsy_core::look::LookSettings::parse(values)?;
    engine.develop.linear_mut("Colour")?.look = (!look.is_identity()).then_some(look);
    engine.needs_recomposite = true;
    Ok(())
}

/// Black and white with a mix, in place of the look pass's colour step:
/// `lopsy_core::bw_mix::MonoMix::parse`'s 9 floats, the base (0 OkLab
/// lightness, as Saturation −100 gives it; 1 Rec. 2020 luminance, as a RAW
/// profile's saturation of 0 does) and the eight bands (−100..100, clamped).
pub fn set_develop_monochrome(engine: &mut EngineInner, values: &[f32]) -> Result<(), String> {
    let mix = lopsy_core::bw_mix::MonoMix::parse(values)?;
    engine.develop.linear_mut("Black and white mix")?.mono = Some(mix);
    engine.needs_recomposite = true;
    Ok(())
}

pub fn clear_develop_monochrome(engine: &mut EngineInner) {
    if let Some(ws) = engine.develop.working_space.as_mut() {
        ws.mono = None;
    }
    engine.needs_recomposite = true;
}

/// Which of the eight tables in `values` (the four point curves, then the
/// colour curves, neutral when absent) change anything, or why `values`
/// are not curves. Setters call it before touching the curves in effect,
/// so values that are not curves leave those in place.
fn curves_on(values: &[f32]) -> Result<[bool; 8], String> {
    let (point, color) = lopsy_core::look::parse_all_curves(values)?;
    let on = |t: &Option<Vec<f32>>| t.is_some();
    Ok([on(&point[0]), on(&point[1]), on(&point[2]), on(&point[3]), on(&color[0]), on(&color[1]), on(&color[2]), on(&color[3])])
}

/// Four curve tables (`values`, already checked by `curves_on`) as a
/// texture, reusing `existing` when there is one. Returns `None` when every
/// table is the identity, and releases `existing` then. A failed upload
/// releases the texture and returns the error: the curves are off then.
fn upload_curves(
    engine: &mut EngineInner,
    existing: Option<crate::develop::look::CurvesState>,
    values: &[f32],
    on: [bool; 8],
    key: Option<u64>,
) -> Result<Option<crate::develop::look::CurvesState>, String> {
    use crate::develop::look::{curve_ends, curve_texels, CurvesState, CURVE_TEXTURE_ROWS};
    let reusable = existing.map(|c| c.texture).filter(|&t| engine.texture_pool.get(t).is_some());
    if !on.iter().any(|&o| o) {
        if let Some(old) = reusable {
            engine.texture_pool.release(old);
        }
        return Ok(None);
    }
    let texture = match reusable {
        Some(t) => t,
        None => engine.texture_pool.acquire(CURVE_WIDTH, CURVE_TEXTURE_ROWS)?,
    };
    if let Err(e) = engine.texture_pool.upload_rgba_f32(texture, 0, 0, CURVE_WIDTH, CURVE_TEXTURE_ROWS, &curve_texels(values)) {
        engine.texture_pool.release(texture);
        return Err(e);
    }
    Ok(Some(CurvesState { texture, on, ends: curve_ends(values), key }))
}

/// Curves on rendered linear data: 4 × 4096 floats, master, red, green,
/// blue, each table over encoded 0..1, optionally followed by the four
/// colour curves' 4 × 4096 (hue by hue, saturation by hue, lightness by
/// hue, saturation by lightness; 0.5 changes nothing) (`lopsy_core::look`). Values that
/// are not curves (the wrong length, or not finite) are an error and leave
/// the curves in effect as they were; a failed upload turns them off.
pub fn set_develop_curves(engine: &mut EngineInner, values: &[f32]) -> Result<(), String> {
    let on = curves_on(values)?;
    let existing = engine.develop.linear_mut("Curves")?.curves.take();
    engine.needs_recomposite = true;
    let curves = upload_curves(engine, existing, values, on, None)?;
    engine.develop.linear_mut("Curves")?.curves = curves;
    Ok(())
}

pub fn clear_develop_curves(engine: &mut EngineInner) {
    if let Some(curves) = engine.develop.working_space.as_mut().and_then(|ws| ws.curves.take()) {
        engine.texture_pool.release(curves.texture);
    }
    engine.needs_recomposite = true;
}

/// Floats in `set_develop_area_look`.
pub const AREA_LOOK_LEN: usize = 3 + color_mixer::VALUES_LEN + lopsy_core::look::GRADING_LEN;

/// Area `index`'s layer with the working space: 45 floats, whites and
/// blacks (−150..150) and vibrance (−100..150), blended through the area's
/// mask in the tone and look passes, then Color by hue's 24 and a grade's 18 (run over a copy
/// and laid back through the mask).
pub fn set_develop_area_look(engine: &mut EngineInner, index: u32, values: &[f32]) -> Result<(), String> {
    if values.len() != AREA_LOOK_LEN {
        return Err(format!("Area look needs {AREA_LOOK_LEN} floats, got {}", values.len()));
    }
    if !values[..2].iter().all(|v| v.is_finite()) {
        return Err("Area look values must be finite".to_string());
    }
    let settings = lopsy_core::look::LookSettings::parse_parts(values[2], 0.0, &values[3..27], &values[27..])?;
    let end = lopsy_core::scene_tone::SLIDER_END;
    let tone = lopsy_core::scene_tone::AreaTone { whites: values[0].clamp(-end, end), blacks: values[1].clamp(-end, end) };
    area_layer(engine, index)?.look = Some(crate::develop::look::AreaLook { tone, settings });
    Ok(())
}

/// The scene image's luminance statistics for Auto tone
/// (`lopsy_core::scene_stats`): the scene linear Rec. 2020 image after the
/// RAW or input step, before the tone pass, box-downscaled to
/// `SCENE_STATS_EDGE` on its long edge, measured as
/// `scene_stats::scene_statistics` says. For a photo that is not RAW the
/// photo's own exposure (`set_develop_tone`) is added, so for either kind
/// the statistics are of the scene with the current exposure applied.
/// Renders a live frame to read it. Fails without the working space.
pub fn read_scene_statistics(engine: &mut EngineInner) -> Read<Vec<f32>> {
    use lopsy_core::scene_stats::scene_statistics;
    let shift = if engine.develop.raw.is_some() { 0.0 } else { engine.develop.tone().map_or(0.0, |t| t.exposure) };
    read_scene_capture(engine).map(move |pixels| {
        let mut stats = scene_statistics(&pixels);
        if stats[0] > 0.0 {
            for v in &mut stats[1..] {
                *v += shift;
            }
        }
        stats.to_vec()
    })
}

/// Auto's black and white mix (`lopsy_core::bw_mix::auto_mix`), with the
/// working space: eight whole numbers, red to magenta, from the colours of
/// the scene image `read_scene_statistics` reads (which keeps its colour
/// under a monochrome profile). Renders a live frame.
pub fn read_auto_monochrome_mix(engine: &mut EngineInner) -> Read<Vec<f32>> {
    read_scene_capture(engine).map(|pixels| lopsy_core::bw_mix::auto_mix(&pixels).to_vec())
}

/// The scene image before the tone pass, rendered into a small float
/// texture during one live frame and read back: RGBA f32 at
/// `SCENE_STATS_EDGE` on its long edge.
fn read_scene_capture(engine: &mut EngineInner) -> Read<Vec<f32>> {
    use lopsy_core::scene_stats::SCENE_STATS_EDGE;
    if engine.develop.working_space.is_none() {
        return Read::failed("The document has no working space".to_string());
    }
    let (tw, th) = thumbnail_gpu::thumbnail_size(engine.doc_width, engine.doc_height, SCENE_STATS_EDGE);
    let texture = match engine.texture_pool.acquire(tw, th) {
        Ok(t) => t,
        Err(e) => return Read::failed(e),
    };
    engine.develop.scene_capture = Some(texture);
    // The frame is composited here rather than through `render`, which only
    // logs a failure: a composite that fails before the develop chain never
    // draws the capture, and its blank texture would read as statistics.
    let result = compositor::composite(engine);
    engine.gpu().finish_frame();
    engine.develop.scene_capture = None;
    if let Err(e) = result {
        engine.needs_recomposite = true;
        engine.texture_pool.release(texture);
        return Read::failed(e);
    }
    let read = engine.gpu().read_rgba_f32(texture, 0, 0, tw, th);
    engine.texture_pool.release(texture);
    read
}

/// Auto white balance's measurement for a photo that is not RAW
/// (`lopsy_core::scene_white`): the image straight after the input step,
/// before noise reduction, haze, the tone pass and every slider (the photo
/// before edits), box-downscaled to `SCENE_STATS_EDGE` on its long edge,
/// measured as `scene_white::scene_neutral` says in the photo's own
/// primaries. Renders a live frame to read it. Fails without the working
/// space and for a RAW photo, whose Auto is measured in camera space.
pub fn read_scene_neutral(engine: &mut EngineInner) -> Read<Vec<f32>> {
    use lopsy_core::scene_stats::SCENE_STATS_EDGE;
    use lopsy_core::scene_white::scene_neutral;
    let Some(ws) = engine.develop.working_space else {
        return Read::failed("The document has no working space".to_string());
    };
    if engine.develop.raw.is_some() {
        return Read::failed("A RAW photo's auto white balance is measured in camera space".to_string());
    }
    let (tw, th) = thumbnail_gpu::thumbnail_size(engine.doc_width, engine.doc_height, SCENE_STATS_EDGE);
    let texture = match engine.texture_pool.acquire(tw, th) {
        Ok(t) => t,
        Err(e) => return Read::failed(e),
    };
    engine.develop.neutral_capture = Some(texture);
    // Composited here, as `read_scene_statistics` does, so that a failed
    // frame is an error rather than a blank texture read as a measurement.
    let result = compositor::composite(engine);
    engine.gpu().finish_frame();
    engine.develop.neutral_capture = None;
    if let Err(e) = result {
        engine.needs_recomposite = true;
        engine.texture_pool.release(texture);
        return Read::failed(e);
    }
    let source = ws.source.gamut();
    let read = engine.gpu().read_rgba_f32(texture, 0, 0, tw, th).map(move |pixels| scene_neutral(&pixels, source).to_vec());
    engine.texture_pool.release(texture);
    read
}

/// Automatic perspective's lines (`lopsy_core::perspective_lines`): layer
/// `layer_id` as it is now (the photo's layer, framed, maybe already turned
/// and corrected; pixels not wholly opaque are left out) box-downscaled to
/// `DETECT_EDGE` on its long edge, its straight edges found, sorted into
/// the upright and level families and each family's vanishing point
/// fitted, packed as `perspective_lines::detect` says, in centred,
/// normalized coordinates of the layer. `linear` for a layer that holds
/// linear values (a RAW photo's camera RGB). Read as floats where the pool
/// has them, else at 8 bits. Changes nothing; draws no frame.
pub fn detect_perspective_lines(engine: &mut EngineInner, layer_id: &str, linear: bool) -> Read<Vec<f32>> {
    use crate::gpu::pass::{ReadFormat, Target};
    use crate::gpu::params::core::ThumbnailBoxParams;
    use lopsy_core::perspective_lines::{detect, DETECT_EDGE};
    let Some(&source) = engine.layer_textures.get(layer_id) else {
        return Read::failed(format!("No layer {layer_id}"));
    };
    let Some((w, h)) = engine.texture_pool.get_size(source) else {
        return Read::failed(format!("Layer {layer_id} has no texture"));
    };
    if w == 0 || h == 0 {
        return Read::failed(format!("Layer {layer_id} is empty"));
    }
    let (tw, th) = thumbnail_gpu::thumbnail_size(w, h, DETECT_EDGE);
    let params = ThumbnailBoxParams { dst_size: [tw as f32, th as f32], channel: thumbnail_gpu::COLOUR, region: lopsy_core::tile::NO_REGION };
    let (width, height) = (tw as usize, th as usize);
    if !engine.texture_pool.use_float() {
        return engine
            .pass(&engine.shaders.thumbnail_box, params)
            .texture("u_tex", source)
            .read_back(ReadFormat::Rgba8, tw, th)
            .map(move |bytes| {
                let pixels: Vec<f32> = bytes.iter().map(|&b| b as f32 / 255.0).collect();
                detect(&pixels, width, height, linear)
            });
    }
    let texture = match engine.texture_pool.acquire(tw, th) {
        Ok(t) => t,
        Err(e) => return Read::failed(e),
    };
    let is_drawn = engine
        .pass(&engine.shaders.thumbnail_box, params)
        .texture("u_tex", source)
        .draw(Target::Texture(texture));
    if !is_drawn {
        engine.texture_pool.release(texture);
        return Read::failed("The layer could not be read");
    }
    let read = engine.gpu().read_rgba_f32(texture, 0, 0, tw, th).map(move |pixels| detect(&pixels, width, height, linear));
    engine.texture_pool.release(texture);
    read
}

/// Area `index`'s curves with the working space, in `set_develop_curves`'
/// layout, and as it does: values that are not curves leave the area's
/// curves as they were, a failed upload turns them off.
pub fn set_develop_area_curves(engine: &mut EngineInner, index: u32, values: &[f32]) -> Result<(), String> {
    let on = curves_on(values)?;
    let existing = area_layer(engine, index)?.look_curves.take();
    let curves = upload_curves(engine, existing, values, on, None)?;
    area_layer(engine, index)?.look_curves = curves;
    Ok(())
}

/// Area `index`'s curves as points (`lopsy_core::curve::Curves`), sampled
/// here into `set_develop_area_curves`' tables. The same points as the
/// area holds change nothing; curves that change nothing turn them off.
pub fn set_develop_area_curve_points(engine: &mut EngineInner, index: u32, curves: &lopsy_core::curve::Curves) -> Result<(), String> {
    let tables = curves.tables()?;
    let key = curves.key();
    if area_layer(engine, index)?.look_curves.is_some_and(|c| c.key == Some(key)) {
        return Ok(());
    }
    let on = curves_on(&tables)?;
    let existing = area_layer(engine, index)?.look_curves.take();
    let uploaded = upload_curves(engine, existing, &tables, on, Some(key))?;
    area_layer(engine, index)?.look_curves = uploaded;
    Ok(())
}

/// A photo's develop settings set whole (`lopsy_core::develop_params`):
/// tone, look, the black and white mix, curves (as points, sampled here),
/// sharpening and noise reduction, local contrast and haze, Edge Fringing
/// and the finish. Each stage the params leave out is turned off. All of it
/// is checked first: settings that are refused change nothing, and so are
/// stages only the working space runs without it. Each stage is compared
/// with what the engine holds, and only one that differs is set, so the
/// curves are sampled and uploaded only when their points change. Returns
/// whether anything changed. A failed curves upload turns the curves off
/// and is the error, the other stages kept as they were.
pub fn set_develop_params(engine: &mut EngineInner, params: lopsy_core::develop_params::DevelopParams) -> Result<bool, String> {
    if params.needs_working_space() && engine.develop.working_space.is_none() {
        return Err("Tone, colour, curves and Edge Fringing need the develop working space".to_string());
    }
    let mut changed = false;
    // The curves first: the one step that can still fail (a texture).
    let key = params.curves.as_ref().map(lopsy_core::curve::Curves::key);
    let held = engine.develop.curves().map(|c| c.key);
    let same_curves = match (key, held) {
        (None, None) => true,
        (Some(k), Some(h)) => h == Some(k),
        _ => false,
    };
    if !same_curves {
        changed = true;
        engine.needs_recomposite = true;
        match &params.curves {
            Some(curves) => {
                let tables = curves.tables()?;
                let on = curves_on(&tables)?;
                let existing = engine.develop.linear_mut("Curves")?.curves.take();
                let uploaded = upload_curves(engine, existing, &tables, on, key)?;
                engine.develop.linear_mut("Curves")?.curves = uploaded;
            }
            None => clear_develop_curves(engine),
        }
    }
    let d = &mut engine.develop;
    if let Some(ws) = d.working_space.as_mut() {
        changed |= ws.tone != params.tone || ws.look != params.look || ws.mono != params.mono || ws.defringe != params.defringe;
        ws.tone = params.tone;
        ws.look = params.look;
        ws.mono = params.mono;
        ws.defringe = params.defringe;
    }
    changed |= d.detail != params.detail || d.local_contrast != params.local_contrast || d.finish != params.finish;
    d.detail = params.detail;
    d.local_contrast = params.local_contrast;
    d.finish = params.finish;
    if changed {
        engine.needs_recomposite = true;
    }
    Ok(changed)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Every field of the settings, written as the engine writes them (a
    /// RAW description's `developDefaults`), reads back through the wire
    /// struct unchanged. A field added to `RawDevelopSettings` breaks the
    /// literal below until it is added there too.
    #[test]
    fn the_wire_struct_reads_every_settings_field() {
        let settings = RawDevelopSettings {
            wb_ratio: [1.1, 1.0, 0.9],
            cam_to_rgb: [1.5, -0.3, -0.2, -0.1, 1.3, -0.2, 0.0, -0.4, 1.4],
            exposure_ev: 0.4,
            saturation: 1.1,
            highlight_desaturation: true,
            base_curve: Some(vec![0.0, 0.3, 1.0]),
            look: Some(lopsy_core::film_look::FilmLook { per_channel: 0.5, hue_table: [[0.1, 2.0, 0.01]; 12], lightness_chroma: [0.2, 0.3] }),
            clip_levels: Some([0.9, 1.0, 0.95]),
            noise: Some(lopsy_core::noise_profile::NoiseProfile { a: [1e-4; 3], b: [1e-6; 3], source: lopsy_core::noise_profile::NoiseSource::Bayer }),
        };
        let mut json = serde_json::to_value(&settings).unwrap();
        // The base curve goes beside the JSON, as floats.
        let curve: Option<Vec<f32>> = serde_json::from_value(json.as_object_mut().unwrap().remove("baseCurve").unwrap()).unwrap();
        json["referenceExposureEv"] = serde_json::json!(0.25);
        json["profileAmount"] = serde_json::json!(0.5);
        json["profileWeight"] = serde_json::json!(0.3);
        let wire: RawDevelopJson = serde_json::from_value(json.clone()).unwrap();
        let (back, reference, controls) = wire.into_parts(curve);
        assert_eq!(back, settings);
        assert_eq!((reference.reference_cam_to_rgb, reference.reference_exposure_ev), (None, Some(0.25)));
        assert_eq!((controls.profile_amount, controls.calibration, controls.profile_weight), (0.5, None, Some(0.3)));

        // A field it does not name is refused.
        json["exposureEV"] = serde_json::json!(1.0);
        assert!(serde_json::from_value::<RawDevelopJson>(json).is_err());
        // Absent controls are the stage as it was.
        let bare: RawDevelopJson = serde_json::from_str(r#"{"wbRatio":[1,1,1],"camToRgb":[1,0,0,0,1,0,0,0,1],"exposureEv":0,"saturation":1,"highlightDesaturation":false}"#).unwrap();
        let (_, _, controls) = bare.into_parts(None);
        // A curve in the JSON is refused: it goes beside it.
        assert!(serde_json::from_str::<RawDevelopJson>(r#"{"wbRatio":[1,1,1],"camToRgb":[1,0,0,0,1,0,0,0,1],"exposureEv":0,"saturation":1,"highlightDesaturation":false,"baseCurve":[0,1]}"#).is_err());
        assert_eq!(controls, lopsy_core::camera_calibration::ProfileControls::default());
    }
}

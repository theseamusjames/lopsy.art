//! The export's photo on the GPU (`gpu/shaders/develop/export_photo.wgsl`):
//! output sharpening, then a watermark over it, on an export's photo at its
//! exported size, after the resize and before the frame.
//! `lopsy_core::output_sharpen` and `lopsy_core::watermark` are the method
//! and the CPU reference (`watermark::export_photo_reference`).
//!
//! Like the export frame it is engine state the host sets for one file and
//! clears (`commands::develop::set_export_sharpen`, `set_export_watermark`),
//! and nothing draws it while it is unset. One shader draws it two ways.
//! On the canvas ([`present`]) the final blit draws into a pooled texture
//! of the screen's size with its dither off, and the pass draws that to the
//! screen with the photo's rectangle where the blit put the document
//! ([`screen_place`]) and adds the dither the blit left out; the frame is
//! drawn over it after, as without the pass. For a read ([`render`]) it
//! draws a picture's texels (0, 0) to its size into a pooled texture, which
//! the read (or the frame round it) then reads instead; no dither.

use lopsy_core::output_sharpen::{Encoding, OutputSharpen};
use lopsy_core::watermark::Place;

use crate::engine::EngineInner;
use crate::gpu::params::composite::FinalBlitParams;
use crate::gpu::params::develop::ExportPhotoParams;
use crate::gpu::pass::{Blend, Target};
use crate::gpu::shader::ShaderProgram;
use crate::gpu::texture_pool::TextureHandle;

/// What the export photo pass does: set by the host for one file and
/// cleared (`EngineInner::export_photo`). At least one of the two is set
/// while the state exists; with neither the state is `None`.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct ExportPhoto {
    pub sharpen: Option<OutputSharpen>,
    pub mark: Option<Mark>,
}

/// A watermark: where it lies and its pixels, a texture the engine owns
/// until the mark is cleared or replaced (straight alpha, top row first, of
/// the placement's size).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Mark {
    pub placement: lopsy_core::watermark::Mark,
    pub texture: TextureHandle,
}

impl ExportPhoto {
    /// The sharpening, when it changes anything.
    pub fn sharpening(&self) -> Option<OutputSharpen> {
        self.sharpen.filter(OutputSharpen::draws)
    }
}

/// What the pass adds to a tile's apron (`develop::tile::apron`): the
/// sharpening's reach when it draws.
pub fn apron(engine: &EngineInner) -> u32 {
    let sharpens = engine.export_photo.as_ref().and_then(ExportPhoto::sharpening).is_some();
    if sharpens { lopsy_core::output_sharpen::REACH } else { 0 }
}

/// The shader's uniforms for a `target`-sized draw with the photo at `place`.
fn params(photo: &ExportPhoto, target: (u32, u32), flip: bool, place: Place, encoding: Encoding, dither: f32, dither_region: [f32; 4]) -> ExportPhotoParams {
    let sharpen = photo.sharpening();
    let [x, y, w, h] = place.photo;
    ExportPhotoParams {
        target: [target.0 as f32, target.1 as f32],
        flip: i32::from(flip),
        photo: [x as f32, y as f32, w as f32, h as f32],
        origin: [place.origin[0] as f32, place.origin[1] as f32],
        sharpen: sharpen.map_or([0.0; 4], |s| [s.amount, s.limit, 1.0, 0.0]),
        weights: sharpen.map_or([0.0; 4], |s| s.weights()),
        mark: photo.mark.map_or([0.0; 4], |m| m.placement.uniform()),
        mark_opacity: photo.mark.map_or(0.0, |m| m.placement.opacity),
        encoding: encoding.code(),
        dither,
        dither_region,
    }
}

/// With sharpening on, the blur's first half (7 taps across, each texel's
/// weighted differences from its own luma in red, small enough for a half
/// float) over `source` into a pooled texture of `target`'s size laid out
/// as `source`, which the caller binds as `u_blurX` and releases; `None`
/// without sharpening. The photo pass then reads 7 rows down from it and
/// `source`, 14 taps and 7 encodes instead of 49 of each.
fn blur_across(engine: &mut EngineInner, program: &ShaderProgram<ExportPhotoParams>, source: TextureHandle, p: ExportPhotoParams) -> Result<Option<TextureHandle>, String> {
    if p.sharpen[2] <= 0.5 {
        return Ok(None);
    }
    let (w, h) = (p.target[0] as u32, p.target[1] as u32);
    let target = engine.texture_pool.acquire(w, h)?;
    let is_drawn = engine
        .pass(program, ExportPhotoParams { sharpen: [p.sharpen[0], p.sharpen[1], p.sharpen[2], 1.0], ..p })
        .blend(Blend::Off)
        .viewport(0, 0, w as i32, h as i32)
        .texture("u_tex", source)
        .sampler_unit("u_markTex", 0)
        .sampler_unit("u_blurX", 0)
        .draw(Target::Texture(target));
    if is_drawn {
        Ok(Some(target))
    } else {
        engine.texture_pool.release(target);
        Err("The export's sharpening did not draw".to_string())
    }
}

/// The encoding of a read rendered for `target`: linear for the HDR file's
/// picture, display-encoded for every other.
pub fn encoding_for(target: lopsy_core::output::OutputTarget) -> Encoding {
    if target == lopsy_core::output::OutputTarget::LinearRec2020 {
        Encoding::Linear
    } else {
        Encoding::Display
    }
}

/// Where a read's photo lies: the whole picture read, at the whole photo's
/// origin, or a tile's at its region's. A tile read at another size than
/// its own cannot be placed in the whole photo.
fn read_place(engine: &EngineInner, size: (u32, u32)) -> Result<Place, String> {
    let photo = [0, 0, size.0 as i32, size.1 as i32];
    match engine.document_region {
        None => Ok(Place::photo(photo)),
        Some(r) if size == (engine.doc_width, engine.doc_height) => Ok(Place { photo, origin: [r.x as i32, r.y as i32] }),
        Some(_) => Err("An export's sharpening and watermark cannot be placed on a tile read at another size than the tile's".to_string()),
    }
}

/// With an export photo set, the pass over `source`'s texels (0, 0) to
/// `size` (the export picture, held in `encoding`), in a pooled texture of
/// `size` that the caller reads and releases; `None` with none set. A Lab
/// document's composite holds encoded CIELAB, which the pass cannot
/// sharpen, so it fails then.
pub fn render(engine: &mut EngineInner, source: TextureHandle, size: (u32, u32), encoding: Encoding) -> Result<Option<TextureHandle>, String> {
    let Some(photo) = engine.export_photo else {
        return Ok(None);
    };
    if engine.doc_color_mode == 1 {
        return Err("An export's sharpening and watermark work on RGB documents, not Lab ones".to_string());
    }
    let place = read_place(engine, size)?;
    let program = engine.shaders.export_photo()?;
    let p = params(&photo, size, false, place, encoding, 0.0, lopsy_core::tile::NO_REGION);
    let blur = blur_across(engine, &program, source, p)?;
    let target = match engine.texture_pool.acquire(size.0, size.1) {
        Ok(t) => t,
        Err(e) => {
            if let Some(b) = blur {
                engine.texture_pool.release(b);
            }
            return Err(e);
        }
    };
    let is_drawn = engine
        .pass(&program, p)
        .blend(Blend::Off)
        .viewport(0, 0, size.0 as i32, size.1 as i32)
        .texture("u_tex", source)
        .texture("u_markTex", photo.mark.map_or(source, |m| m.texture))
        .texture("u_blurX", blur.unwrap_or(source))
        .draw(Target::Texture(target));
    if let Some(b) = blur {
        engine.texture_pool.release(b);
    }
    if is_drawn {
        Ok(Some(target))
    } else {
        engine.texture_pool.release(target);
        Err("The export's sharpening and watermark did not draw".to_string())
    }
}

/// The document's rectangle on a `screen_w`×`screen_h` canvas through the
/// zoom and pan the final blit draws with, and the whole photo's pixel at
/// its top left ([`place_on_screen`]).
pub fn screen_place(engine: &EngineInner, screen_w: i32, screen_h: i32, zoom: f32, pan: [f32; 2]) -> Place {
    let doc = (engine.doc_width, engine.doc_height);
    place_on_screen(doc, engine.document_region, engine.screen_region, (screen_w, screen_h), zoom, pan)
}

/// A `doc`-sized document's rectangle on a `screen`-sized canvas through
/// `zoom` and `pan` as `final_blit.wgsl` places it (its transform,
/// inverted: the document's centre at the canvas's centre moved by `pan`,
/// rows counted from the top), rounded to whole pixels, with the whole
/// photo's pixel at its top left. It may reach past the canvas (a crop of
/// the photo). A tile on the screen (`screen_region`) lies in the whole
/// picture the viewport centres; a tile drawn at its own size is the
/// document the viewport centres, at its place in the whole.
pub fn place_on_screen(doc: (u32, u32), region: Option<lopsy_core::tile::Region>, screen_region: bool, screen: (i32, i32), zoom: f32, pan: [f32; 2]) -> Place {
    let z = f64::from(zoom);
    let centre = (0.5 * f64::from(screen.0) + f64::from(pan[0]), 0.5 * f64::from(screen.1) + f64::from(pan[1]));
    let (doc_w, doc_h) = (f64::from(doc.0), f64::from(doc.1));
    let (whole, top_left) = match region {
        Some(r) if screen_region => {
            let whole = (centre.0 - 0.5 * f64::from(r.whole_width) * z, centre.1 - 0.5 * f64::from(r.whole_height) * z);
            (whole, (whole.0 + f64::from(r.x) * z, whole.1 + f64::from(r.y) * z))
        }
        Some(r) => {
            let top_left = (centre.0 - 0.5 * doc_w * z, centre.1 - 0.5 * doc_h * z);
            ((top_left.0 - f64::from(r.x) * z, top_left.1 - f64::from(r.y) * z), top_left)
        }
        None => {
            let top_left = (centre.0 - 0.5 * doc_w * z, centre.1 - 0.5 * doc_h * z);
            (top_left, top_left)
        }
    };
    let round = |v: f64| v.round() as i32;
    let (x0, y0) = (round(top_left.0), round(top_left.1));
    let (x1, y1) = (round(top_left.0 + doc_w * z), round(top_left.1 + doc_h * z));
    Place { photo: [x0, y0, x1 - x0, y1 - y0], origin: [x0 - round(whole.0), y0 - round(whole.1)] }
}

/// The canvas with an export photo set: the final blit (`blit`, its dither
/// 0) into a pooled texture of the screen's size, then the pass from it to
/// the screen with the photo where the blit's `zoom` and `pan` put it and
/// the blit's `dither` and `dither_region`. The texture is released on
/// every path; on an error nothing has reached the screen, and the caller
/// draws the final blit to it as without the pass.
pub fn present(
    engine: &mut EngineInner,
    blit: FinalBlitParams,
    screen: (i32, i32),
    zoom: f32,
    pan: [f32; 2],
    dither: f32,
    dither_region: [f32; 4],
) -> Result<(), String> {
    let photo = engine.export_photo.ok_or("No export photo is set")?;
    let (w, h) = screen;
    if w <= 0 || h <= 0 {
        return Err(format!("A {w}x{h} canvas has no pixels"));
    }
    let program = engine.shaders.export_photo()?;
    let place = screen_place(engine, w, h, zoom, pan);
    let drawn = engine.texture_pool.acquire(w as u32, h as u32)?;
    let is_blitted = engine
        .pass(&engine.shaders.final_blit, blit)
        .blend(Blend::Off)
        .viewport(0, 0, w, h)
        .texture("u_compositeTex", engine.composite_texture)
        .draw(Target::Texture(drawn));
    let p = params(&photo, (w as u32, h as u32), true, place, Encoding::Display, dither, dither_region);
    let blur = if is_blitted { blur_across(engine, &program, drawn, p) } else { Ok(None) };
    let is_drawn = is_blitted
        && blur.is_ok()
        && engine
            .pass(&program, p)
            .blend(Blend::Off)
            .viewport(0, 0, w, h)
            .texture("u_tex", drawn)
            .texture("u_markTex", photo.mark.map_or(drawn, |m| m.texture))
            .texture("u_blurX", blur.as_ref().ok().copied().flatten().unwrap_or(drawn))
            .draw(Target::Screen);
    engine.texture_pool.release(drawn);
    if let Ok(Some(b)) = blur {
        engine.texture_pool.release(b);
    }
    if is_drawn {
        Ok(())
    } else {
        Err("The export's sharpening and watermark did not draw on the canvas".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use lopsy_core::tile::Region;

    #[test]
    fn at_full_size_and_no_pan_the_photo_is_centred() {
        let place = place_on_screen((400, 300), None, false, (400, 300), 1.0, [0.0, 0.0]);
        assert_eq!(place, Place::photo([0, 0, 400, 300]));
        // A canvas larger by an odd number of pixels: the centre rounds.
        let place = place_on_screen((400, 300), None, false, (501, 300), 1.0, [0.0, 0.0]);
        assert_eq!(place.photo, [51, 0, 400, 300]);
    }

    #[test]
    fn a_zoom_and_pan_move_and_scale_the_rectangle() {
        // Fit: half size, panned 10 right and 4 down.
        let place = place_on_screen((400, 300), None, false, (300, 200), 0.5, [10.0, 4.0]);
        assert_eq!(place, Place::photo([60, 29, 200, 150]));
        // A crop at full size: the rectangle reaches past the canvas.
        let place = place_on_screen((4000, 3000), None, false, (400, 300), 1.0, [1500.0, -900.0]);
        assert_eq!(place.photo, [-300, -2250, 4000, 3000]);
    }

    #[test]
    fn a_frames_view_puts_the_photo_in_its_rectangle() {
        // develop::frame::screen_view's zoom and pan for a photo at (30, 20)
        // of a 460×340 canvas, 400×300 in size.
        let (canvas, photo) = ([460.0f32, 340.0], [30.0f32, 20.0, 400.0, 300.0]);
        let pan = [photo[0] + 0.5 * photo[2] - 0.5 * canvas[0], photo[1] + 0.5 * photo[3] - 0.5 * canvas[1]];
        let place = place_on_screen((400, 300), None, false, (460, 340), photo[2] / 400.0, pan);
        assert_eq!(place, Place::photo([30, 20, 400, 300]));
    }

    #[test]
    fn a_tile_is_placed_at_its_place_in_the_whole() {
        let region = Region::new(100, 60, 800, 600, 300, 200).unwrap();
        // Drawn at its own size (an export's draw): the canvas is the tile.
        let place = place_on_screen((300, 200), Some(region), false, (300, 200), 1.0, [0.0, 0.0]);
        assert_eq!(place, Place { photo: [0, 0, 300, 200], origin: [100, 60] });
        // On the screen in the whole's viewport, at half size.
        let place = place_on_screen((300, 200), Some(region), true, (400, 300), 0.5, [0.0, 0.0]);
        assert_eq!(place, Place { photo: [50, 30, 150, 100], origin: [50, 30] });
    }
}

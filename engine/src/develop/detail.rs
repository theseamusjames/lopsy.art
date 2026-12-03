//! Sharpness & noise and local contrast & haze on the composite: the GPU
//! side of `lopsy_core::detail`, whose module notes give the maths, the
//! stage placement and its deviations from spec 6.10, and, with the working
//! space, of `lopsy_core::linear_detail` (large and small details on
//! rendered linear data, haze on scene data). The document's noise
//! reduction with the working space is [`super::denoise`]'s.
//!
//! Each stage reads the composite, makes the blurred copies it needs in
//! pooled textures, and combines them into scratch A, which then becomes
//! the composite (`compositor::commit_scratch_a`). Large blurs (σ above `PYRAMID_SIGMA` working pixels)
//! box-downscale by `ceil(σ / 2)` with `thumbnail_box.wgsl`, blur the small
//! image by the remaining σ and are read back bilinearly, so their cost
//! does not grow with the radius. Every stage is `None` by default; then
//! nothing runs and the composite is byte-identical.

use lopsy_core::detail::{self, DetailSettings, LocalContrastSettings, NoiseRun};
use lopsy_core::geometry::Rect;
use lopsy_core::tile;
use lopsy_core::linear_detail::{self, Statistic};
use lopsy_core::working_space::{luma, Gamut};

use crate::document::compositor::commit_scratch_a;
use crate::engine::EngineInner;
use crate::gpu::params::core::ThumbnailBoxParams;
use crate::gpu::params::develop::{
    BlurAxisParams, DetailSharpenParams, HazeParams, LocalContrastLogParams, LocalContrastParams, LuminanceStatsParams,
    NoiseReduceParams,
};
use crate::gpu::pass::{Blend, Target};
use crate::gpu::texture_pool::TextureHandle;
use crate::gpu::Channels;

/// What a blur keeps of its source, and so how many channels its textures
/// hold (`gpu::Channels`).
#[derive(Clone, Copy)]
enum Keep {
    /// The four channels.
    All,
    /// The first two: the statistics image (`luminance_stats.wgsl`).
    FirstTwo,
    /// The luminance with these weights, taken by the first blur pass, in
    /// one channel: what sharpening reads of its blurred copy.
    Luma([f32; 3]),
}

impl Keep {
    fn channels(self) -> Channels {
        match self {
            Keep::All => Channels::Rgba,
            Keep::FirstTwo => Channels::Rg,
            Keep::Luma(_) => Channels::R,
        }
    }

    /// The first blur pass's `u_luma`.
    fn luma(self) -> [f32; 4] {
        match self {
            Keep::Luma([r, g, b]) => [r, g, b, 1.0],
            _ => [0.0; 4],
        }
    }
}

/// Sharpening's luminance weights (`detail_sharpen.wgsl`, `luma`).
const SHARPEN_LUMA: [f32; 3] = [0.2126, 0.7152, 0.0722];

/// One separable blur pass of `src` into `dst`, drawing `rect` of it; with
/// `luma` set (`Keep::luma`), of each tap's luminance.
fn blur_pass(engine: &EngineInner, src: TextureHandle, dst: TextureHandle, rect: Rect, horizontal: bool, sigma: f32, luma: [f32; 4]) -> Result<(), String> {
    let program = engine.shaders.blur_axis()?;
    let dir = if horizontal { [1.0, 0.0] } else { [0.0, 1.0] };
    let drawn = engine
        .pass(&program, BlurAxisParams { dir, sigma, luma })
        .texture("u_tex", src)
        .blend(Blend::Off)
        .viewport(rect.x, rect.y, rect.width as i32, rect.height as i32)
        .draw(Target::Texture(dst));
    if drawn { Ok(()) } else { Err("blur pass did not draw".to_string()) }
}

/// A blurred copy of an image, and how a combining shader reads it: the
/// `grid` its `blurUv` takes (`include/region.wgsl`).
struct Blurred {
    texture: TextureHandle,
    grid: [f32; 4],
}

/// A Gaussian of σ (working pixels) of `src`, `w`×`h`, of what `keep`
/// says: full-size, or downscaled when σ is above `PYRAMID_SIGMA`. The
/// caller releases the returned texture.
///
/// With a document region (a tile of a larger picture), a downscaled blur
/// is on the whole picture's grid (`lopsy_core::tile`): its smaller image
/// is as large as the whole's, cleared, and only the texels the tile meets
/// are drawn (`tile::low_rect`), box-downscaled from the tile at their
/// place in the whole, then blurred. The combining shader reads it at the
/// whole render's own coordinate, so the sampler sees the texture and the
/// coordinate the whole render gives it. A full-size blur needs nothing:
/// the apron covers its reach.
fn blur(engine: &mut EngineInner, src: TextureHandle, w: u32, h: u32, sigma: f32, keep: Keep) -> Result<Blurred, String> {
    if sigma <= detail::PYRAMID_SIGMA {
        let a = engine.texture_pool.acquire_channels(w, h, keep.channels())?;
        let b = match engine.texture_pool.acquire_channels(w, h, keep.channels()) {
            Ok(b) => b,
            Err(e) => {
                engine.texture_pool.release(a);
                return Err(e);
            }
        };
        let rect = Rect::new(0, 0, w, h);
        let result = blur_pass(engine, src, a, rect, true, sigma, keep.luma()).and_then(|_| blur_pass(engine, a, b, rect, false, sigma, [0.0; 4]));
        engine.texture_pool.release(a);
        return match result {
            Ok(()) => Ok(Blurred { texture: b, grid: tile::NO_REGION }),
            Err(e) => {
                engine.texture_pool.release(b);
                Err(e)
            }
        };
    }
    let factor = detail::pyramid_factor(sigma);
    let region = engine.document_region;
    let (lw, lh, rect) = match region {
        None => {
            let (lw, lh) = (detail::pyramid_size(w, factor), detail::pyramid_size(h, factor));
            (lw, lh, Rect::new(0, 0, lw, lh))
        }
        Some(r) => {
            let (lw, lh) = (detail::pyramid_size(r.whole_width, factor), detail::pyramid_size(r.whole_height, factor));
            (lw, lh, tile::low_rect(&r, w, h, lw, lh))
        }
    };
    // The downscale keeps the source's channels, so a luminance is taken
    // after it (no stage blurs one this wide).
    let channels = match keep {
        Keep::Luma(_) => Channels::Rgba,
        _ => keep.channels(),
    };
    let a = engine.texture_pool.acquire_channels(lw, lh, channels)?;
    let b = match engine.texture_pool.acquire_channels(lw, lh, channels) {
        Ok(b) => b,
        Err(e) => {
            engine.texture_pool.release(a);
            return Err(e);
        }
    };
    if region.is_some() {
        // Texels outside `rect` are never drawn; zeros keep what a blur or
        // a bilinear read at its edge picks up finite.
        engine.gpu().clear(a, [0.0; 4]);
        engine.gpu().clear(b, [0.0; 4]);
    }
    let params = ThumbnailBoxParams {
        dst_size: [lw as f32, lh as f32],
        channel: crate::document::thumbnail_gpu::COLOUR,
        region: engine.region_uniform(),
    };
    let drawn = engine
        .pass(&engine.shaders.thumbnail_box, params)
        .texture("u_tex", src)
        .blend(Blend::Off)
        .viewport(rect.x, rect.y, rect.width as i32, rect.height as i32)
        .draw(Target::Texture(a));
    let low_sigma = sigma / factor as f32;
    let result = if drawn { Ok(()) } else { Err("downscale did not draw".to_string()) }
        .and_then(|_| blur_pass(engine, a, b, rect, true, low_sigma, keep.luma()))
        .and_then(|_| blur_pass(engine, b, a, rect, false, low_sigma, [0.0; 4]));
    engine.texture_pool.release(b);
    match result {
        Ok(()) => Ok(Blurred { texture: a, grid: engine.region_uniform() }),
        Err(e) => {
            engine.texture_pool.release(a);
            Err(e)
        }
    }
}

/// Noise reduction on the composite, when the detail settings reduce
/// noise: on display-encoded values after the tone pass (without the
/// working space, and an area layer's with it), never clamped with the
/// working space. The document's own with the working space is
/// [`super::denoise::apply`].
pub fn apply_noise_reduction(engine: &mut EngineInner) -> Result<(), String> {
    let run = NoiseRun { keep_negative: engine.develop.working_space.is_some() };
    let Some(s) = engine.develop.detail.filter(DetailSettings::reduces_noise) else { return Ok(()) };
    noise_reduction(engine, &s, run)
}

fn noise_reduction(engine: &mut EngineInner, s: &DetailSettings, run: NoiseRun) -> Result<(), String> {
    let program = engine.shaders.noise_reduce()?;
    let (w, h) = (engine.doc_width, engine.doc_height);
    let chroma = blur(engine, engine.composite_texture, w, h, detail::NR_CHROMA_SIGMA * s.pixel_scale, Keep::All)?;
    let params = NoiseReduceParams {
        luminance: lopsy_core::detail::nr_luminance_mix(s),
        color: s.nr_color / 100.0,
        range_sigma: detail::nr_range_sigma(s),
        keep_negative: i32::from(run.keep_negative),
        chroma_grid: chroma.grid,
    };
    let drawn = engine
        .pass(&program, params)
        .texture("u_tex", engine.composite_texture)
        .texture("u_chroma", chroma.texture)
        .blend(Blend::Off)
        .viewport(0, 0, w as i32, h as i32)
        .draw(Target::Framebuffer(engine.scratch_fbo_a));
    engine.texture_pool.release(chroma.texture);
    commit_scratch_a(engine, drawn)
}

/// Sharpening on the composite, when the document's detail settings sharpen.
pub fn apply_sharpening(engine: &mut EngineInner) -> Result<(), String> {
    let Some(s) = engine.develop.detail.filter(DetailSettings::sharpens) else { return Ok(()) };
    sharpening(engine, &s, false)
}

/// The live frame's sharpening: as `apply_sharpening`, or, while
/// `engine.develop.detail_mask_view` is on and detail settings are set, the
/// sharpening edge mask as grey (white where it sharpens fully) in place of
/// the image. Exports, and the live frame's photo that the statistics keep
/// while the view is on (`develop::chain::run_live`), call
/// `apply_sharpening` and never show the mask.
pub fn apply_sharpening_live(engine: &mut EngineInner) -> Result<(), String> {
    if !engine.develop.detail_mask_view {
        return apply_sharpening(engine);
    }
    let Some(s) = engine.develop.detail else { return Ok(()) };
    sharpening(engine, &s, true)
}

fn sharpening(engine: &mut EngineInner, s: &DetailSettings, mask_view: bool) -> Result<(), String> {
    let program = engine.shaders.detail_sharpen()?;
    let (w, h) = (engine.doc_width, engine.doc_height);
    // With the working space the composite is rendered linear data: the
    // pass reads it in the display encoding from a copy of its own, blurred
    // there, and decodes its result back, so the composite is never
    // converted and a colour outside sRGB is kept.
    let working = engine.develop.working_space.is_some();
    let display = if working { Some(crate::develop::working_space::display_copy(engine)?) } else { None };
    let source = display.unwrap_or(engine.composite_texture);
    // σ is at most 3 full-resolution pixels, so never a pyramid. The pass
    // reads only the blurred luminance: one channel.
    let blurred = match blur(engine, source, w, h, s.sharpen_sigma().min(detail::PYRAMID_SIGMA), Keep::Luma(SHARPEN_LUMA)) {
        Ok(b) => b,
        Err(e) => {
            if let Some(d) = display {
                engine.texture_pool.release(d);
            }
            return Err(e);
        }
    };
    let (_, from_display) = crate::develop::working_space::display_matrices();
    let params = DetailSharpenParams {
        from_display,
        amount: s.amount / 100.0,
        edges: s.edges,
        mask_view: i32::from(mask_view),
        space: i32::from(working),
    };
    let drawn = engine
        .pass(&program, params)
        .texture("u_tex", source)
        .texture("u_blurred", blurred.texture)
        .blend(Blend::Off)
        .viewport(0, 0, w as i32, h as i32)
        .draw(Target::Framebuffer(engine.scratch_fbo_a));
    engine.texture_pool.release(blurred.texture);
    if let Some(d) = display {
        engine.texture_pool.release(d);
    }
    commit_scratch_a(engine, drawn)
}

/// Haze and local contrast on the composite, when set and not all zero.
pub fn apply_local_contrast(engine: &mut EngineInner) -> Result<(), String> {
    let Some(s) = engine.develop.local_contrast.filter(LocalContrastSettings::is_active) else { return Ok(()) };
    local_contrast(engine, &s)
}

fn local_contrast(engine: &mut EngineInner, s: &LocalContrastSettings) -> Result<(), String> {
    let program = engine.shaders.local_contrast()?;
    let (w, h) = (engine.doc_width, engine.doc_height);
    let small = blur(engine, engine.composite_texture, w, h, detail::LC_SMALL_SIGMA * s.pixel_scale, Keep::All)?;
    let large = match blur(engine, engine.composite_texture, w, h, detail::LC_LARGE_SIGMA * s.pixel_scale, Keep::All) {
        Ok(l) => l,
        Err(e) => {
            engine.texture_pool.release(small.texture);
            return Err(e);
        }
    };
    let drawn = engine
        .pass(
            &program,
            LocalContrastParams {
                large_amount: s.large,
                small_amount: s.small,
                haze_amount: s.haze,
                small_grid: small.grid,
                large_grid: large.grid,
            },
        )
        .texture("u_tex", engine.composite_texture)
        .texture("u_small", small.texture)
        .texture("u_large", large.texture)
        .blend(Blend::Off)
        .viewport(0, 0, w as i32, h as i32)
        .draw(Target::Framebuffer(engine.scratch_fbo_a));
    engine.texture_pool.release(small.texture);
    engine.texture_pool.release(large.texture);
    commit_scratch_a(engine, drawn)
}

/// The statistics image of the composite (`luminance_stats.wgsl`), in a
/// pooled document-sized two-channel texture the caller releases.
fn statistics(engine: &mut EngineInner, what: Statistic) -> Result<TextureHandle, String> {
    let program = engine.shaders.luminance_stats()?;
    let (w, h) = (engine.doc_width, engine.doc_height);
    let target = engine.texture_pool.acquire_channels(w, h, Channels::Rg)?;
    let params = LuminanceStatsParams {
        luma: luma(Gamut::Rec2020),
        mode: what.mode(),
        floor: linear_detail::LC_FLOOR,
        centre: linear_detail::LC_CENTRE,
    };
    let drawn = engine
        .pass(&program, params)
        .texture("u_tex", engine.composite_texture)
        .blend(Blend::Off)
        .viewport(0, 0, w as i32, h as i32)
        .draw(Target::Texture(target));
    if drawn {
        Ok(target)
    } else {
        engine.texture_pool.release(target);
        Err("statistics pass did not draw".to_string())
    }
}

/// Large and small details on the rendered linear composite, with the
/// working space, when either is set and not zero
/// (`lopsy_core::linear_detail`). Haze is not part of it.
pub fn apply_local_contrast_linear(engine: &mut EngineInner) -> Result<(), String> {
    let Some(s) = engine.develop.local_contrast.filter(linear_detail::local_contrast_draws) else { return Ok(()) };
    local_contrast_linear(engine, &s)
}

fn local_contrast_linear(engine: &mut EngineInner, s: &LocalContrastSettings) -> Result<(), String> {
    let program = engine.shaders.local_contrast_log()?;
    let (w, h) = (engine.doc_width, engine.doc_height);
    let moments = statistics(engine, Statistic::LogMoments)?;
    let blurs = blur(engine, moments, w, h, detail::LC_SMALL_SIGMA * s.pixel_scale, Keep::FirstTwo).and_then(|small| {
        match blur(engine, moments, w, h, detail::LC_LARGE_SIGMA * s.pixel_scale, Keep::FirstTwo) {
            Ok(large) => Ok((small, large)),
            Err(e) => {
                engine.texture_pool.release(small.texture);
                Err(e)
            }
        }
    });
    engine.texture_pool.release(moments);
    let (small, large) = blurs?;
    let params = LocalContrastLogParams {
        luma: luma(Gamut::Rec2020),
        large_gain: linear_detail::detail_gain(s.large),
        small_gain: linear_detail::detail_gain(s.small),
        large_epsilon: linear_detail::LC_LARGE_EPSILON,
        small_epsilon: linear_detail::LC_SMALL_EPSILON,
        floor: linear_detail::LC_FLOOR,
        centre: linear_detail::LC_CENTRE,
        small_grid: small.grid,
        large_grid: large.grid,
    };
    let drawn = engine
        .pass(&program, params)
        .texture("u_tex", engine.composite_texture)
        .texture("u_small", small.texture)
        .texture("u_large", large.texture)
        .blend(Blend::Off)
        .viewport(0, 0, w as i32, h as i32)
        .draw(Target::Framebuffer(engine.scratch_fbo_a));
    engine.texture_pool.release(small.texture);
    engine.texture_pool.release(large.texture);
    commit_scratch_a(engine, drawn)
}

/// Haze on the scene linear composite, with the working space, when set and
/// not zero (`lopsy_core::linear_detail`).
pub fn apply_haze(engine: &mut EngineInner) -> Result<(), String> {
    let Some(s) = engine.develop.local_contrast.filter(linear_detail::haze_draws) else { return Ok(()) };
    haze(engine, &s)
}

fn haze(engine: &mut EngineInner, s: &LocalContrastSettings) -> Result<(), String> {
    let program = engine.shaders.haze()?;
    let (w, h) = (engine.doc_width, engine.doc_height);
    let stats = statistics(engine, Statistic::Veil)?;
    let veil = blur(engine, stats, w, h, linear_detail::HAZE_SIGMA * s.pixel_scale, Keep::FirstTwo);
    engine.texture_pool.release(stats);
    let veil = veil?;
    let params = HazeParams {
        haze: s.haze / 100.0,
        remove: linear_detail::HAZE_REMOVE,
        add: linear_detail::HAZE_ADD,
        middle_grey: lopsy_core::scene_tone::MIDDLE_GREY,
        veil_grid: veil.grid,
    };
    let drawn = engine
        .pass(&program, params)
        .texture("u_tex", engine.composite_texture)
        .texture("u_veil", veil.texture)
        .blend(Blend::Off)
        .viewport(0, 0, w as i32, h as i32)
        .draw(Target::Framebuffer(engine.scratch_fbo_a));
    engine.texture_pool.release(veil.texture);
    commit_scratch_a(engine, drawn)
}

//! Composed masks on the GPU: an area whose kind is 2 (`lopsy_core::areas`)
//! has a mask made of components (`setImageAreaMask`, `lopsy_core::mask`,
//! the CPU reference), which this module builds into a texture the
//! consumers read (`include/area_mask.wgsl`, `areaMaskAt`: the tone pass,
//! the look pass, the old areas pass and its overlay, and each area's layer).
//!
//! **Textures.** Two pooled textures of the document's size: `mask_a` for
//! areas 0..3 and `mask_b` for 4..7, area `i` in channel `i mod 4`, holding
//! the mask before the area's invert and amount. A group's texture exists
//! only while an area in it is composed; both go back to the pool when the
//! areas are cleared, the document is resized and the engine resets.
//!
//! **When.** [`build`] runs at the start of the develop chain
//! (`compositor::enter_develop_chain`), before the RAW step, when the
//! composite is stage 1, the layers composited: the reference the ranges are
//! measured on (`lopsy_core::mask`, "Components"). It runs for the live
//! frame and every export alike, and does nothing while no area is composed
//! and no texture is held.
//!
//! **One area's build.** Its brushes first, each into its own channel (R, G,
//! B) of a pooled scratch texture, the atlas (`develop::strokes`); then one
//! pass of `develop/area_mask_build.wgsl` over the document, written into
//! the area's channel by a write mask, that combines the components: the
//! gradients' maths, the atlas, and for ranges the stage-1 composite through
//! the reference decode ([`reference_decode`]). A composed area with no mask
//! set is drawn as 0. Every position is the pixel's place in the whole
//! picture, so a tile's mask is the whole's.
//!
//! **Cache.** A built channel is kept while its key holds: the mask as set
//! (each `setImageAreaMask` whose blocks differ from what is set takes a new
//! generation; one with the same blocks keeps it), the document's size,
//! its region and the texture it was drawn into. An area with a brightness
//! or colour range is built again on every run of the chain: nothing the
//! engine keeps says for certain that the stage-1 composite is what it was
//! (layer pixels, positions, the background, a stroke or float being drawn
//! all feed it), so correctness comes first. A slider that changes no mask
//! rebuilds only those.

use lopsy_core::areas::{MAX_AREAS, STRIDE};
use lopsy_core::look::oklab_matrices;
use lopsy_core::mask::{Component, Mask, Op, ReferenceDecode, COMPONENT_STRIDE, MAX_COMPONENTS};
use lopsy_core::tile::Region;
use lopsy_core::working_space::SourceEncoding;

use crate::develop::tone::mat3;
use crate::engine::EngineInner;
use crate::gpu::params::develop::AreaMaskBuildParams;
use crate::gpu::pass::{Blend, ColorMask, Pass, Target};
use crate::gpu::texture_pool::{TextureHandle, TexturePool};
use crate::gpu::uniforms::Vec4Array;

/// Areas one mask texture holds.
pub const AREAS_PER_TEXTURE: usize = 4;

/// What `setImageAreaMask` set for one area.
#[derive(Clone, Debug)]
pub struct AreaMaskSet {
    /// The blocks as sent, to tell a new mask from the same one again.
    pub components: Vec<f32>,
    pub strokes: Vec<f32>,
    /// Parsed and clamped.
    pub mask: Mask,
    /// Changes whenever the blocks do.
    pub generation: u64,
}

/// What a built channel was built from.
#[derive(Clone, Copy, Debug, PartialEq)]
struct BuiltKey {
    /// The set's generation, 0 for none.
    generation: u64,
    size: (u32, u32),
    region: Option<Region>,
    texture: TextureHandle,
}

/// The composed masks of a document and their textures.
#[derive(Debug, Default)]
pub struct MaskState {
    sets: [Option<AreaMaskSet>; MAX_AREAS],
    /// `mask_a` (areas 0..3) and `mask_b` (4..7).
    textures: [Option<TextureHandle>; 2],
    built: [Option<BuiltKey>; MAX_AREAS],
    next_generation: u64,
}

impl MaskState {
    /// Area `index`'s mask, replacing what was set. Returns whether it changed.
    pub fn set(&mut self, index: usize, components: &[f32], strokes: &[f32], mask: Mask) -> bool {
        if self.sets[index].as_ref().is_some_and(|s| s.components == components && s.strokes == strokes) {
            return false;
        }
        self.next_generation += 1;
        self.sets[index] = Some(AreaMaskSet { components: components.to_vec(), strokes: strokes.to_vec(), mask, generation: self.next_generation });
        true
    }

    /// Area `index`'s mask off: a composed area there has the value 0.
    pub fn clear(&mut self, index: usize) {
        self.sets[index] = None;
    }

    /// What is set for area `index`.
    pub fn get(&self, index: usize) -> Option<&AreaMaskSet> {
        self.sets.get(index).and_then(Option::as_ref)
    }

    /// The texture holding areas `4 · group .. 4 · group + 3`, if built.
    pub fn texture(&self, group: usize) -> Option<TextureHandle> {
        self.textures[group]
    }

    /// Both textures back to the pool; the masks set stay (a new document
    /// size, which every tile of a picture sets).
    pub fn release_textures(&mut self, pool: &mut TexturePool) {
        for group in 0..2 {
            self.release_group(group, pool);
        }
    }

    /// Everything off: the masks set and the textures.
    pub fn reset(&mut self, pool: &mut TexturePool) {
        self.release_textures(pool);
        self.sets = Default::default();
    }

    fn release_group(&mut self, group: usize, pool: &mut TexturePool) {
        if let Some(texture) = self.textures[group].take() {
            pool.release(texture);
        }
        for key in &mut self.built[group * AREAS_PER_TEXTURE..(group + 1) * AREAS_PER_TEXTURE] {
            *key = None;
        }
    }
}

/// Which areas are composed (kind 2), by index.
pub fn composed(engine: &EngineInner) -> [bool; MAX_AREAS] {
    let values = engine.areas.as_deref().unwrap_or(&[]);
    std::array::from_fn(|i| values.get(i * STRIDE).is_some_and(|&k| k == 2.0))
}

/// How the stage-1 composite becomes the reference: a RAW photo's as-shot
/// matrix (`referenceCamToRgb`, or `camToRgb` without it) and baseline
/// exposure (`referenceExposureEv`, or 0 EV); any other photo's input
/// decode for its source space, or the sRGB decode without the working space.
pub fn reference_decode(engine: &EngineInner) -> ReferenceDecode {
    match &engine.raw_develop {
        Some(state) => {
            let r = &state.reference;
            ReferenceDecode::raw(r.reference_cam_to_rgb.as_ref().unwrap_or(&state.settings.cam_to_rgb), r.reference_exposure_ev.unwrap_or(0.0))
        }
        None => ReferenceDecode::encoded(engine.working_space.map_or(SourceEncoding::Srgb, |ws| ws.source)),
    }
}

/// The build shader's components: each part's clamped floats in the wire
/// layout, a brush's first float after its op being its atlas channel.
fn shader_components(mask: &Mask) -> [f32; MAX_COMPONENTS * COMPONENT_STRIDE] {
    let mut out = [0.0f32; MAX_COMPONENTS * COMPONENT_STRIDE];
    let mut brush = 0.0;
    for (part, c) in mask.parts.iter().zip(out.chunks_exact_mut(COMPONENT_STRIDE)) {
        c[1] = match part.op {
            Op::Add => 0.0,
            Op::Subtract => 1.0,
            Op::Intersect => 2.0,
        };
        let (kind, values): (f32, Vec<f32>) = match &part.component {
            Component::Linear { p0, p1 } => (0.0, vec![p0[0], p0[1], p1[0], p1[1]]),
            Component::Radial { centre, radii, rotation, feather } => (1.0, vec![centre[0], centre[1], radii[0], radii[1], *rotation, *feather]),
            Component::Brush { .. } => {
                brush += 1.0;
                (2.0, vec![brush - 1.0])
            }
            Component::Brightness { lo, hi, soft } => (3.0, vec![*lo, *hi, *soft]),
            Component::Color { a0, b0, radius, soft } => (4.0, vec![*a0, *b0, *radius, *soft]),
        };
        c[0] = kind;
        c[2..2 + values.len()].copy_from_slice(&values);
    }
    out
}

/// The build pass's uniforms for `mask`.
fn build_params(engine: &EngineInner, mask: &Mask) -> AreaMaskBuildParams {
    let decode = reference_decode(engine);
    let m = oklab_matrices();
    // The shader packs three vectors a component: the 12 floats as they are.
    AreaMaskBuildParams {
        components: Vec4Array::from_floats(&shader_components(mask)),
        count: mask.parts.len() as i32,
        ref_curve: i32::from(decode.srgb_curve),
        ref_gain: decode.gain,
        ref_matrix: mat3(decode.matrix),
        lms_from_rgb: mat3(m.lms_from_rgb),
        lab_from_lms: mat3(m.lab_from_lms),
        region: engine.region_uniform(),
    }
}

/// Build every composed area's mask whose key no longer holds (and every
/// one with a range), and give back a group's texture once no area in it
/// is composed. Failures are logged; the chain goes on.
pub fn build(engine: &mut EngineInner) {
    let composed = composed(engine);
    if !composed.iter().any(|&c| c) && engine.masks.textures.iter().all(Option::is_none) {
        return;
    }
    let size = (engine.doc_width, engine.doc_height);
    for group in 0..2 {
        let in_group = &composed[group * AREAS_PER_TEXTURE..(group + 1) * AREAS_PER_TEXTURE];
        let held = engine.masks.textures[group];
        let fits = held.is_some_and(|t| engine.texture_pool.get_size(t) == Some(size));
        if !in_group.iter().any(|&c| c) || (held.is_some() && !fits) {
            engine.masks.release_group(group, &mut engine.texture_pool);
        }
        if in_group.iter().any(|&c| c) && engine.masks.textures[group].is_none() {
            match engine.texture_pool.acquire(size.0, size.1) {
                Ok(texture) => {
                    engine.texture_pool.set_nearest_filter(texture);
                    engine.masks.textures[group] = Some(texture);
                }
                Err(e) => crate::host::log(crate::host::LogLevel::Error, &format!("Area mask texture: {e}")),
            }
        }
    }
    for index in (0..MAX_AREAS).filter(|&i| composed[i]) {
        let Some(texture) = engine.masks.textures[index / AREAS_PER_TEXTURE] else { continue };
        let set = engine.masks.sets[index].as_ref();
        let key = BuiltKey { generation: set.map_or(0, |s| s.generation), size, region: engine.document_region, texture };
        let has_range = set.is_some_and(|s| s.mask.has_range());
        if !has_range && engine.masks.built[index] == Some(key) {
            continue;
        }
        let mask = set.map(|s| s.mask.clone()).unwrap_or_default();
        engine.masks.built[index] = None;
        match build_area(engine, &mask, texture, index % AREAS_PER_TEXTURE) {
            Ok(()) if !has_range => engine.masks.built[index] = Some(key),
            Ok(()) => {}
            Err(e) => crate::host::log(crate::host::LogLevel::Error, &format!("Area mask {index}: {e}")),
        }
    }
}

/// `mask` drawn into `channel` of `texture`: its brushes into an atlas,
/// then the build pass.
fn build_area(engine: &mut EngineInner, mask: &Mask, texture: TextureHandle, channel: usize) -> Result<(), String> {
    let program = engine.shaders.area_mask_build()?;
    let brushes: Vec<_> = mask
        .parts
        .iter()
        .filter_map(|p| match &p.component {
            Component::Brush { strokes } => Some(strokes),
            _ => None,
        })
        .collect();
    let atlas = if brushes.is_empty() {
        None
    } else {
        let atlas = engine.texture_pool.acquire(engine.doc_width, engine.doc_height)?;
        engine.gpu().clear(atlas, [0.0; 4]);
        for (k, strokes) in brushes.iter().enumerate() {
            if let Err(e) = crate::develop::strokes::rasterize(engine, atlas, k, strokes) {
                engine.texture_pool.release(atlas);
                return Err(e);
            }
        }
        Some(atlas)
    };
    let params = build_params(engine, mask);
    let pass = engine.pass(&program, params).texture("u_tex", engine.composite_texture);
    let pass = match atlas {
        Some(atlas) => pass.texture("u_atlas", atlas),
        None => pass.sampler_unit("u_atlas", 0),
    };
    let is_drawn = pass
        .blend(Blend::Off)
        .write_mask(ColorMask::channel(channel))
        .viewport(0, 0, engine.doc_width as i32, engine.doc_height as i32)
        .draw(Target::Texture(texture));
    engine.gpu().unbind_textures(2);
    if let Some(atlas) = atlas {
        engine.texture_pool.release(atlas);
    }
    if is_drawn { Ok(()) } else { Err("the mask texture or the composite is gone".to_string()) }
}

/// `pass` with the built mask textures bound as `u_maskA` and `u_maskB`
/// (`include/area_mask.wgsl`), each pointed at unit 0 when it is not
/// built, as a sampler the pass does not read. Returns the pass and how
/// many texture units this bound.
pub fn bind<'a, P>(engine: &'a EngineInner, pass: Pass<'a, P>) -> (Pass<'a, P>, u32) {
    let mut units = 0;
    let mut pass = pass;
    for (group, name) in ["u_maskA", "u_maskB"].into_iter().enumerate() {
        pass = match engine.masks.textures[group].filter(|&t| engine.gpu().has_texture(t)) {
            Some(texture) => {
                units += 1;
                pass.texture(name, texture)
            }
            None => pass.sampler_unit(name, 0),
        };
    }
    (pass, units)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_shader_gets_each_parts_floats_and_a_brush_its_channel() {
        let mut c = vec![0.0f32; COMPONENT_STRIDE * 4];
        c[0] = 2.0;
        c[2..4].copy_from_slice(&[0.0, 1.0]);
        c[12] = 3.0;
        c[13] = 2.0;
        c[14..17].copy_from_slice(&[0.2, 0.6, 0.1]);
        c[24] = 2.0;
        c[25] = 1.0;
        c[26..28].copy_from_slice(&[1.0, 1.0]);
        c[36] = 1.0;
        c[37] = 0.0;
        c[38..44].copy_from_slice(&[5.0, 6.0, 7.0, 8.0, 0.5, 0.25]);
        let strokes = [1.0, 0.0, 1.0, 0.0, 1.0, 1.0, 2.0, 1.0, 0.0, 1.0, 0.0, 3.0, 3.0, 2.0];
        let mask = lopsy_core::mask::parse(&c, &strokes).unwrap();
        let s = shader_components(&mask);
        assert_eq!(s[0..3], [2.0, 0.0, 0.0], "the first brush is channel 0");
        assert_eq!(s[12..17], [3.0, 2.0, 0.2, 0.6, 0.1]);
        assert_eq!(s[24..27], [2.0, 1.0, 1.0], "the second brush is channel 1");
        assert_eq!(s[36..44], [1.0, 0.0, 5.0, 6.0, 7.0, 8.0, 0.5, 0.25]);
        assert!(s[48..].iter().all(|&v| v == 0.0));
    }

    #[test]
    fn the_same_mask_again_keeps_its_generation() {
        let mut state = MaskState::default();
        let c = [0.0f32; COMPONENT_STRIDE];
        assert!(state.set(2, &c, &[], Mask::default()));
        let first = state.get(2).unwrap().generation;
        assert!(!state.set(2, &c, &[], Mask::default()));
        assert_eq!(state.get(2).unwrap().generation, first);
        let mut other = c;
        other[2] = 1.0;
        assert!(state.set(2, &other, &[], Mask::default()));
        assert_ne!(state.get(2).unwrap().generation, first);
        state.clear(2);
        assert!(state.get(2).is_none());
    }
}

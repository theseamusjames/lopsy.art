//! Composed masks on the GPU: an area whose kind is 2 (`lopsy_core::areas`)
//! has a mask made of components (`setImageAreaMask`, `lopsy_core::mask`,
//! the CPU reference), which this module builds into a texture the
//! consumers read (`include/area_mask.wgsl`, `areaMaskAt`: the tone pass,
//! the look pass, the old areas pass and its overlay, and each area's layer).
//!
//! **Textures.** Two textures of the document's size: `mask_a` for areas
//! 0..3 and `mask_b` for 4..7, area `i` in channel `i mod 4`, holding the
//! mask before the area's invert and amount. A group's texture exists only
//! while an area in it is composed: it is deleted, not returned to the
//! pool, once none is and when the areas are cleared or the engine resets,
//! since nothing else asks for a texture of a whole photo's size. A new
//! document size returns both to the pool, as it does the composite (the
//! pool keeps at most two free of a size, so they add nothing to what the
//! composite and scratch textures leave there, and the next tile of the same
//! size takes them back). The brushes' atlas (below) is kept from one run of
//! the chain that rasters a brush to the next, and deleted at the end of the
//! first run that rasters none (and when the areas are cleared or the engine
//! resets; a new document size returns it to the pool with the others):
//! while a stroke is painted every run rasters and the atlas is not acquired
//! again, and once none does, it is freed.
//!
//! **When.** [`build`] runs at the start of the develop chain
//! (`chain::enter`), before the RAW step, when the
//! composite is stage 1, the layers composited: the reference the ranges are
//! measured on (`lopsy_core::mask`, "Components"). It runs for the live
//! frame and every export alike, and does nothing while no area is composed
//! and no texture is held.
//!
//! **One area's build.** When it reads the reference's neighbourhood (a
//! stroke that follows edges, a smoothed range: `lopsy_core::mask`), first
//! the guide, a texture of the document's size holding OkLab of the
//! reference, 3 × 3 texels a pixel (`develop/mask_guide.wgsl`), drawn once
//! a run of the chain for every area that needs it. Its brushes, each into
//! its own channel (R, G, B) of a texture of the document's size, the atlas
//! (`develop::strokes`; a stroke that follows edges reads the guide). The
//! atlas remembers whose strokes it folded ([`AtlasHolds`]): a build of the
//! same area whose brushes only grew at the end rasters what was appended,
//! and a brush's growing last stroke is left as coverage in alpha for the
//! build pass to fold, so a pointer move rasters that stroke alone. Each
//! smoothed range's first pass, across the row (`develop/mask_refine.wgsl`),
//! into its slot, a channel of the ranges' textures (`ranges[0]` for slots
//! 0..3, `ranges[1]` for 4..7, each made only when a slot in it is used).
//! Then one pass of `develop/area_mask_build.wgsl` over the document, written into
//! the area's channel by a write mask, that combines the components: the
//! gradients' maths, the atlas, for ranges the stage-1 composite through
//! the reference decode ([`reference_decode`]), and for a smoothed range its
//! second pass, down the column. A composed area with no mask
//! set is drawn as 0. Every position is the pixel's place in the whole
//! picture, so a tile's mask is the whole's where its apron holds the
//! mask's reach ([`reach`]). The guide and the ranges' textures are kept
//! and freed as the atlas is.
//!
//! **Cache.** A built channel is kept while its key holds: the mask as set
//! (each `setImageAreaMask` whose blocks differ from what is set takes a new
//! generation; one with the same blocks keeps it), the document's size,
//! its region and the texture it was drawn into. An area with a brightness
//! or colour range also keeps the stage-1 key it was built with
//! ([`StageOne`]): everything the stage-1 composite is made of (each layer's
//! whole description in stack order, its content generation, its texture
//! and its mask's, the background, the document's size, region and colour
//! mode, seamless wrap) and the reference decode. Every writer of a layer's
//! texture or mask marks the layer (`EngineInner::mark_layer_dirty`), which
//! gives it a content generation never used before, so new pixels change
//! the key: a layer transform's resample (the straighten and the lens pass)
//! among them, while its session is open as after it. While stage 1 holds
//! something the key does not describe (a stroke, float, preview or mask
//! edit in progress, an adjusted group, a layer effect:
//! [`stage_one_is_described`]) there is no key, and an area with a range
//! is built on every run of the chain. An area without one never reads
//! stage 1, so a change to the layers does not rebuild it. A stroke that
//! follows edges reads stage 1 as a range does, and is kept the same way.
//! A slider that changes no mask and nothing before the chain rebuilds none.

use lopsy_core::areas::MAX_AREAS;
use lopsy_core::layer::LayerDesc;
use lopsy_core::look::oklab_matrices;
use lopsy_core::mask::strokes::Stroke;
use lopsy_core::mask::{Component, Mask, Op, ReferenceDecode, COMPONENT_STRIDE, MAX_COMPONENTS};
use lopsy_core::tile::Region;
use lopsy_core::working_space::SourceEncoding;

use crate::develop::strokes;
use crate::develop::tone::mat3;
use crate::engine::EngineInner;
use crate::gpu::params::develop::{AreaMaskBuildParams, MaskGuideParams, MaskRefineParams};
use crate::gpu::pass::{Blend, ColorMask, Pass, Target};
use crate::gpu::texture_pool::{TextureHandle, TexturePool};
use crate::gpu::{Channels, OwnedTexture};
use crate::gpu::uniforms::{Mat3, Vec4Array};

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
#[derive(Clone, Debug, PartialEq)]
struct BuiltKey {
    /// The set's generation, 0 for none.
    generation: u64,
    size: (u32, u32),
    region: Option<Region>,
    texture: TextureHandle,
    /// For a mask with a range, the stage-1 key it was measured on; `None`
    /// for one without.
    stage_one: Option<StageOneKey>,
}

/// Everything the stage-1 composite and the reference decode are made of,
/// as far as the engine's state says, while [`stage_one_is_described`]
/// holds. Equal for two runs of the chain only when stage 1 and the decode
/// are the same. Its fields (and those below) are read only by the key,
/// through `Debug`.
#[derive(Debug)]
#[allow(dead_code)]
struct StageOne<'a> {
    /// The stack in order, hidden layers included (a layer shown again
    /// changes nothing else).
    layers: Vec<StageOneLayer<'a>>,
    background: [f32; 4],
    size: (u32, u32),
    region: Option<Region>,
    /// The blend shader's display decode (`EngineInner::doc_color_mode`).
    color_mode: u32,
    /// Seamless wrap: each layer tiled across the document.
    wraps: bool,
    decode: ReferenceDecode,
}

/// One layer as stage 1 composites it.
#[derive(Debug)]
#[allow(dead_code)]
struct StageOneLayer<'a> {
    /// The whole description: position, size, opacity, blend mode,
    /// visibility, effects, mask state and whatever is added to it later.
    desc: &'a LayerDesc,
    /// `EngineInner::layer_content_gen`: new for every write to the layer's
    /// texture or its mask.
    content_gen: u64,
    texture: Option<TextureState>,
    mask: Option<TextureState>,
}

/// A layer's texture or mask texture: its handle, its size and whether it
/// is there. A handle is reused once released, so the content generation,
/// not the handle, says the pixels are the same.
#[derive(Debug)]
#[allow(dead_code)]
struct TextureState {
    handle: TextureHandle,
    size: Option<(u32, u32)>,
    is_live: bool,
}

/// A stage-1 key: [`StageOne`] written out in full, every value as Rust
/// prints it (a float as the shortest text that reads back as it, so −0,
/// the infinities and NaN are each distinct), so two keys are equal only
/// when every input is. Not a hash: no two different inputs share one.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct StageOneKey(String);

impl StageOne<'_> {
    fn key(&self) -> StageOneKey {
        StageOneKey(format!("{self:?}"))
    }
}

/// Whether the stage-1 composite is made only of what [`StageOne`] holds,
/// so a range measured on it may be kept. It is not while any of these is
/// in use, each of which `compositor::composite` draws into stage 1, or
/// draws there differently from an export
/// (`compositor::composite_layers_for_export_with`), with no content
/// generation saying so:
///
/// - a brush, pencil or eraser stroke in progress (`brush.stroke_textures`:
///   `composite` merges it with its layer for the effects, or blends it
///   over the layer after it, "Active stroke texture"; never in an export);
/// - a Dodge and Burn, Sponge or Eraser stroke in progress
///   (`brush.stroke_dodge_textures`, `brush.stroke_sponge_textures`,
///   `brush.stroke_eraser_textures`:
///   `coverage_stroke_gpu::render_preview` drawn in the layer's place);
/// - a layer's mask being edited (`mask_edit_layer_id`: `composite` draws
///   that layer without its mask and the blue overlay into the composite,
///   `render_mask_overlay` and `render_routed_mask_edit_overlay`);
/// - a filter run on a layer's mask (`mask_filter_target`: the mask sits in
///   the layer's texture slot and its rectangle in the layer's description
///   until `filter_gpu::end_mask_filter_target`);
/// - an adjusted group (`groups.adjustments`: `composite` replays its
///   children from the pre-adjustment cache, and on an HDR screen keeps
///   what the outermost one pushes above white; an export does neither);
/// - a layer effect, glow, shadow or stroke (`desc.effects`: `composite`
///   replays them from the effect cache, an export draws them again).
///
/// And these, which reach stage 1 only through their layer's texture and
/// mark it with each write, but are a drag in progress, so a range is not
/// kept while one lasts: a floating selection (`float.layer_id`) and a
/// filter, gradient or shape preview (`previews`).
///
/// Not among them: a layer transform session (`layer_transform`, the
/// straighten and the lens pass). `composite` never reads the session: its
/// sources are copies only `layer_transform_gpu` samples, and it reaches
/// stage 1 only as the layer's texture and description, which
/// `prepare_layer_transform_target` and `composite_layer_transform` change
/// and mark with every write (`begin_layer_transform` writes only the
/// source; ending a session frees the sources and writes nothing). Text
/// being edited is not one either: it reaches stage 1 as its layer's pixels
/// (`text_transform_gpu`, which marks it). The quick mask, the area overlay
/// and the screen's overlays (a transform's handles among them) are drawn
/// after the chain, not into stage 1.
pub(crate) fn stage_one_is_described(engine: &EngineInner) -> bool {
    let brush = &engine.brush;
    let has_effects = engine.layer_stack.iter().any(|l| {
        let e = &l.effects;
        e.outer_glow.as_ref().is_some_and(|g| g.enabled)
            || e.inner_glow.as_ref().is_some_and(|g| g.enabled)
            || e.drop_shadow.as_ref().is_some_and(|s| s.enabled)
            || e.stroke.as_ref().is_some_and(|s| s.enabled)
    });
    brush.stroke_textures.is_empty()
        && brush.stroke_dodge_textures.is_empty()
        && brush.stroke_sponge_textures.is_empty()
        && brush.stroke_eraser_textures.is_empty()
        && engine.mask_edit_layer_id.is_none()
        && engine.mask_filter_target.is_none()
        && engine.groups.adjustments.is_empty()
        && !has_effects
        && engine.float.layer_id.is_none()
        && engine.previews.filter_layer_id.is_none()
        && engine.previews.gradient_layer_id.is_none()
        && engine.previews.shape_layer_id.is_none()
}

/// The texture that, laid over the background, is stage 1, for the usual
/// document of one photo: one visible raster layer at the origin, exactly
/// the document's size, at full opacity, blended normally, with no mask
/// and nothing [`stage_one_is_described`] rules out, over an opaque
/// background in an RGB document that is the whole picture. Stage 1 is
/// then each of its texels over the background (the texel itself where it
/// is opaque, which a photo is), so a picker can read a patch of it
/// ([`over_background`]) instead of compositing the document. `None`
/// otherwise. With the background colour.
pub(crate) fn stage_one_layer(engine: &EngineInner) -> Option<(TextureHandle, [f32; 4])> {
    let [layer] = engine.layer_stack.as_slice() else { return None };
    let is_plain = layer.visible
        && layer.layer_type == lopsy_core::layer::LayerType::Raster
        && layer.opacity >= 1.0
        && layer.blend_mode == lopsy_core::color::BlendMode::Normal
        && !layer.clip_to_below
        && layer.mask.as_ref().is_none_or(|m| !m.enabled)
        && (layer.x, layer.y) == (0, 0)
        && (layer.width, layer.height) == (engine.doc_width, engine.doc_height);
    let is_plain_document = engine.document_region.is_none()
        && engine.doc_color_mode == 0
        && engine.bg_color[3] >= 1.0
        && !(engine.overlays.seamless_pattern && engine.overlays.seamless_wrap);
    if !is_plain || !is_plain_document || !stage_one_is_described(engine) {
        return None;
    }
    let texture = *engine.layer_textures.get(&layer.id)?;
    (engine.texture_pool.get_size(texture) == Some((engine.doc_width, engine.doc_height))).then_some((texture, engine.bg_color))
}

/// RGBA `pixels` read from [`stage_one_layer`]'s texture, laid over the
/// opaque `background` as the normal blend lays them: unchanged where
/// opaque.
pub(crate) fn over_background(pixels: &mut [f32], background: [f32; 4]) {
    for px in pixels.chunks_exact_mut(4) {
        let a = px[3].clamp(0.0, 1.0);
        if a < 1.0 {
            for c in 0..3 {
                px[c] = px[c] * a + background[c] * (1.0 - a);
            }
            px[3] = 1.0;
        }
    }
}

/// The stage-1 key of the engine as it is, or `None` while stage 1 holds
/// something no key describes ([`stage_one_is_described`]).
pub(crate) fn stage_one_key(engine: &EngineInner) -> Option<StageOneKey> {
    if !stage_one_is_described(engine) {
        return None;
    }
    let state = |handle: Option<&TextureHandle>| {
        handle.map(|&handle| TextureState {
            handle,
            size: engine.texture_pool.get_size(handle),
            is_live: engine.texture_pool.contains(handle),
        })
    };
    let stage_one = StageOne {
        layers: engine
            .layer_stack
            .iter()
            .map(|desc| StageOneLayer {
                desc,
                content_gen: engine.layer_content_gen(&desc.id),
                texture: state(engine.layer_textures.get(&desc.id)),
                mask: state(engine.layer_masks.get(&desc.id)),
            })
            .collect(),
        background: engine.bg_color,
        size: (engine.doc_width, engine.doc_height),
        region: engine.document_region,
        color_mode: engine.doc_color_mode,
        wraps: engine.overlays.seamless_pattern && engine.overlays.seamless_wrap,
        decode: reference_decode(engine),
    };
    Some(stage_one.key())
}

/// The composed masks of a document and their textures.
#[derive(Debug, Default)]
pub struct MaskState {
    sets: [Option<AreaMaskSet>; MAX_AREAS],
    /// `mask_a` (areas 0..3) and `mask_b` (4..7).
    textures: [Option<OwnedTexture>; 2],
    /// The brushes' atlas, while the last run of the chain rastered one.
    atlas: Option<OwnedTexture>,
    /// What the atlas holds, for the next build of the same area to raster
    /// only what was appended ([`raster_brushes`]).
    atlas_holds: Option<AtlasHolds>,
    /// The guide, while the last run of the chain drew one.
    guide: Option<OwnedTexture>,
    /// The smoothed ranges' first passes (slots 0..3, 4..7), while the
    /// last run of the chain drew one.
    ranges: [Option<OwnedTexture>; 2],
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
        self.textures[group].as_ref().map(OwnedTexture::handle)
    }

    /// Every texture back to the pool, for reuse at their size; the masks
    /// set stay (a new document size, which every tile of a picture sets).
    pub fn release_textures(&mut self, pool: &mut TexturePool) {
        for group in 0..2 {
            self.drop_group(group, pool, Disposal::Release);
        }
        self.atlas_holds = None;
        for texture in [self.atlas.take(), self.guide.take(), self.ranges[0].take(), self.ranges[1].take()].into_iter().flatten() {
            texture.release(pool);
        }
    }

    /// Everything off: the masks set, and the textures deleted.
    pub fn reset(&mut self, pool: &mut TexturePool) {
        for group in 0..2 {
            self.drop_group(group, pool, Disposal::Delete);
        }
        self.delete_atlas(pool);
        self.delete_guide(pool);
        self.delete_ranges(pool, 0);
        self.sets = Default::default();
    }

    fn delete_atlas(&mut self, pool: &mut TexturePool) {
        self.atlas_holds = None;
        if let Some(atlas) = self.atlas.take() {
            atlas.delete(pool);
        }
    }

    fn delete_guide(&mut self, pool: &mut TexturePool) {
        if let Some(guide) = self.guide.take() {
            guide.delete(pool);
        }
    }

    /// The ranges' textures from `from` on, freed.
    fn delete_ranges(&mut self, pool: &mut TexturePool, from: usize) {
        for texture in self.ranges[from..].iter_mut().filter_map(Option::take) {
            texture.delete(pool);
        }
    }

    /// The scratch texture `which` names.
    fn scratch(&mut self, which: Scratch) -> &mut Option<OwnedTexture> {
        match which {
            Scratch::Atlas => &mut self.atlas,
            Scratch::Guide => &mut self.guide,
            Scratch::Ranges(i) => &mut self.ranges[i],
        }
    }

    /// Group `group`'s texture given up as `how` says, and its built keys
    /// with it.
    fn drop_group(&mut self, group: usize, pool: &mut TexturePool, how: Disposal) {
        if let Some(texture) = self.textures[group].take() {
            match how {
                Disposal::Release => texture.release(pool),
                Disposal::Delete => texture.delete(pool),
            }
        }
        for key in &mut self.built[group * AREAS_PER_TEXTURE..(group + 1) * AREAS_PER_TEXTURE] {
            *key = None;
        }
    }
}

/// The strokes the atlas holds, folded, for one area: a build of the same
/// area whose brushes only grew at the end rasters what was appended and
/// nothing before it (review 4.11: a pointer move on a 300-stroke mask
/// drew about 8,000 times).
#[derive(Debug)]
struct AtlasHolds {
    texture: TextureHandle,
    area: usize,
    size: (u32, u32),
    region: Option<Region>,
    /// For brushes with a stroke that follows edges, the stage-1 key the
    /// guide it was measured on was drawn from; a build without one, or
    /// with another, rasters everything.
    stage_one: Option<StageOneKey>,
    /// Each brush's strokes folded into its channel, in order.
    committed: Vec<Vec<Stroke>>,
    /// The bounds of the stroke whose coverage is in alpha, not folded
    /// (the build pass folds it): a brush's last stroke while it grows.
    pending: Option<lopsy_core::geometry::Rect>,
}

/// A brush whose last stroke the build pass folds itself, from the
/// atlas's alpha: its index among the mask's brushes and whether the stroke
/// erases.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Pending {
    brush: usize,
    erase: bool,
}

/// A texture of the document's size the builds draw into and read back.
#[derive(Clone, Copy)]
enum Scratch {
    Atlas,
    Guide,
    Ranges(usize),
}

/// How a texture the masks no longer need goes: back to the pool for
/// reuse, or freed.
#[derive(Clone, Copy)]
enum Disposal {
    Release,
    Delete,
}

/// Which areas are composed (kind 2), by index.
pub fn composed(engine: &EngineInner) -> [bool; MAX_AREAS] {
    std::array::from_fn(|i| engine.develop.areas.get(i).is_some_and(|a| a.composed))
}

/// How the stage-1 composite becomes the reference: a RAW photo's as-shot
/// matrix (`referenceCamToRgb`, or `camToRgb` without it) and baseline
/// exposure (`referenceExposureEv`, or 0 EV); any other photo's input
/// decode for its source space, or the sRGB decode without the working space.
pub fn reference_decode(engine: &EngineInner) -> ReferenceDecode {
    match &engine.develop.raw {
        Some(state) => {
            let r = &state.reference;
            ReferenceDecode::raw(r.reference_cam_to_rgb.as_ref().unwrap_or(&state.settings.cam_to_rgb), r.reference_exposure_ev.unwrap_or(0.0))
        }
        None => ReferenceDecode::encoded(engine.develop.working_space.map_or(SourceEncoding::Srgb, |ws| ws.source)),
    }
}

/// The build shader's components: each part's clamped floats in the wire
/// layout, a brush's first float after its op being its atlas channel and
/// the next one its last stroke left for the pass to fold ([`Pending`]: 1
/// adds, 2 erases, 0 none), and a smoothed range's floats 8..11 its
/// smoothing (σ, ρ, its slot, taps), the slots in order from 0.
fn shader_components(mask: &Mask, pending: Option<Pending>) -> [f32; MAX_COMPONENTS * COMPONENT_STRIDE] {
    let mut out = [0.0f32; MAX_COMPONENTS * COMPONENT_STRIDE];
    let mut brush = 0.0;
    let mut slot = 0.0;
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
                let folds = match pending {
                    Some(p) if p.brush as f32 == brush - 1.0 => {
                        if p.erase {
                            2.0
                        } else {
                            1.0
                        }
                    }
                    _ => 0.0,
                };
                (2.0, vec![brush - 1.0, folds])
            }
            Component::Brightness { lo, hi, soft } => (3.0, vec![*lo, *hi, *soft]),
            Component::Color { a0, b0, radius, soft } => (4.0, vec![*a0, *b0, *radius, *soft]),
        };
        c[0] = kind;
        c[2..2 + values.len()].copy_from_slice(&values);
        if part.component.is_range() && part.smoothing.is_on() {
            c[8..12].copy_from_slice(&[part.smoothing.sigma, part.smoothing.range, slot, part.smoothing.taps() as f32]);
            slot += 1.0;
        }
    }
    out
}

/// Whether `mask` reads the reference's neighbourhood, through the guide:
/// a stroke that follows edges, or a smoothed range.
fn needs_guide(mask: &Mask) -> bool {
    mask.parts.iter().any(|p| match &p.component {
        Component::Brush { strokes } => strokes.iter().any(|s| s.edges),
        c => c.is_range() && p.smoothing.is_on(),
    })
}

/// How far from a pixel any composed mask set reads the reference, in
/// pixels (`lopsy_core::mask::Mask::reach`): what it adds to a tile's
/// apron (`develop::tile::apron`).
pub fn reach(engine: &EngineInner) -> u32 {
    let composed = composed(engine);
    (0..MAX_AREAS).filter(|&i| composed[i]).filter_map(|i| engine.develop.masks.get(i)).map(|s| s.mask.reach()).max().unwrap_or(0)
}

/// The build pass's uniforms for `mask`.
fn build_params(engine: &EngineInner, mask: &Mask, pending: Option<Pending>) -> AreaMaskBuildParams {
    let decode = reference_decode(engine);
    let m = oklab_matrices();
    // The shader packs three vectors a component: the 12 floats as they are.
    AreaMaskBuildParams {
        components: Vec4Array::from_floats(&shader_components(mask, pending)),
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
/// one with a range while there is no stage-1 key), and give back a
/// group's texture once no area in it is composed. Every mask is tried; the
/// first failure is returned (the live frame logs it and goes on, an
/// export fails).
pub fn build(engine: &mut EngineInner) -> Result<(), String> {
    let composed = composed(engine);
    if !composed.iter().any(|&c| c) && engine.develop.masks.textures.iter().all(Option::is_none) && engine.develop.masks.atlas.is_none() {
        return Ok(());
    }
    let mut first_error: Option<String> = None;
    let size = (engine.doc_width, engine.doc_height);
    for group in 0..2 {
        let in_group = &composed[group * AREAS_PER_TEXTURE..(group + 1) * AREAS_PER_TEXTURE];
        let held = engine.develop.masks.texture(group);
        let fits = held.is_some_and(|t| engine.texture_pool.get_size(t) == Some(size));
        if !in_group.iter().any(|&c| c) {
            engine.develop.masks.drop_group(group, &mut engine.texture_pool, Disposal::Delete);
        } else if held.is_some() && !fits {
            engine.develop.masks.drop_group(group, &mut engine.texture_pool, Disposal::Release);
        }
        if in_group.iter().any(|&c| c) && engine.develop.masks.textures[group].is_none() {
            match OwnedTexture::acquire(&mut engine.texture_pool, size.0, size.1, Channels::Rgba) {
                Ok(texture) => {
                    engine.texture_pool.set_nearest_filter(texture.handle());
                    engine.develop.masks.textures[group] = Some(texture);
                }
                Err(e) => {
                    first_error.get_or_insert(format!("the mask texture: {e}"));
                }
            }
        }
    }
    let ranged = |engine: &EngineInner, i: usize| engine.develop.masks.sets[i].as_ref().is_some_and(|s| s.mask.reads_reference());
    // Read once, and only when a composed area has a range.
    let stage_one = if (0..MAX_AREAS).any(|i| composed[i] && ranged(engine, i)) { stage_one_key(engine) } else { None };
    let mut is_rastered = false;
    let mut used = Used::default();
    for index in (0..MAX_AREAS).filter(|&i| composed[i]) {
        // A group without its texture failed above.
        let Some(texture) = engine.develop.masks.texture(index / AREAS_PER_TEXTURE) else { continue };
        let has_range = ranged(engine, index);
        // A range is kept only with a stage-1 key to keep it by.
        let is_kept = !has_range || stage_one.is_some();
        let key = BuiltKey {
            generation: engine.develop.masks.sets[index].as_ref().map_or(0, |s| s.generation),
            size,
            region: engine.document_region,
            texture,
            stage_one: if has_range { stage_one.clone() } else { None },
        };
        if is_kept && engine.develop.masks.built[index].as_ref() == Some(&key) {
            continue;
        }
        let mask = engine.develop.masks.sets[index].as_ref().map(|s| s.mask.clone()).unwrap_or_default();
        is_rastered |= mask.parts.iter().any(|p| matches!(p.component, Component::Brush { .. }));
        engine.develop.masks.built[index] = None;
        match build_area(engine, &mask, index, texture, stage_one.as_ref(), &mut used) {
            Ok(()) if is_kept => engine.develop.masks.built[index] = Some(key),
            Ok(()) => {}
            Err(e) => {
                first_error.get_or_insert(format!("area {index}: {e}"));
            }
        }
    }
    if !is_rastered {
        engine.develop.masks.delete_atlas(&mut engine.texture_pool);
    }
    if !used.guide {
        engine.develop.masks.delete_guide(&mut engine.texture_pool);
    }
    let first_unused = if used.ranges[1] { 2 } else if used.ranges[0] { 1 } else { 0 };
    engine.develop.masks.delete_ranges(&mut engine.texture_pool, first_unused);
    first_error.map_or(Ok(()), Err)
}

/// What one run of the chain drew of the scratch textures: the guide is
/// drawn once a run, for every area that reads it.
#[derive(Default)]
struct Used {
    guide: bool,
    ranges: [bool; 2],
}

/// The scratch texture `which` at the document's size: the one kept from
/// the last build, or a new one.
fn scratch(engine: &mut EngineInner, which: Scratch) -> Result<TextureHandle, String> {
    let size = (engine.doc_width, engine.doc_height);
    let kept = engine.develop.masks.scratch(which).as_ref().map(OwnedTexture::handle);
    if let Some(texture) = kept.filter(|&t| engine.texture_pool.get_size(t) == Some(size)) {
        return Ok(texture);
    }
    if let Some(stale) = engine.develop.masks.scratch(which).take() {
        stale.delete(&mut engine.texture_pool);
    }
    let texture = OwnedTexture::acquire(&mut engine.texture_pool, size.0, size.1, Channels::Rgba)?;
    let handle = texture.handle();
    *engine.develop.masks.scratch(which) = Some(texture);
    Ok(handle)
}

/// Area `area`'s brushes in the atlas, one a channel, and the brush whose
/// last stroke the build pass folds, if one does. When the atlas holds this
/// area's brushes at this size and region (and, for a stroke that follows
/// edges, from this stage 1) and each brush's strokes only grew at the end,
/// only the appended strokes are rastered: when one brush grew, its last
/// stroke is left as coverage in alpha ([`strokes::cover`]) for the build
/// pass to fold, so while it is painted each pointer move rasters that
/// stroke alone. Otherwise the atlas is cleared and every stroke folded.
fn raster_brushes(
    engine: &mut EngineInner,
    area: usize,
    brushes: &[&Vec<Stroke>],
    guide: Option<TextureHandle>,
    stage_one: Option<&StageOneKey>,
) -> Result<(TextureHandle, Option<Pending>), String> {
    let atlas = scratch(engine, Scratch::Atlas)?;
    let size = (engine.doc_width, engine.doc_height);
    let region = engine.document_region;
    let follows_edges = brushes.iter().any(|b| b.iter().any(|s| s.edges));
    let edges_key = if follows_edges { stage_one.cloned() } else { None };
    // Taken: a failure below leaves nothing held, and the next build rasters everything.
    let held = engine.develop.masks.atlas_holds.take();
    let appended_from: Option<Vec<usize>> = held
        .as_ref()
        .filter(|h| {
            (h.texture, h.area, h.size, h.region) == (atlas, area, size, region)
                && h.committed.len() == brushes.len()
                && (!follows_edges || (edges_key.is_some() && h.stage_one == edges_key))
        })
        .and_then(|h| brushes.iter().zip(&h.committed).map(|(strokes, done)| strokes.starts_with(done).then_some(done.len())).collect());
    let mut pending = None;
    let mut committed = Vec::with_capacity(brushes.len());
    match appended_from {
        Some(from) => {
            if let Some(rect) = held.and_then(|h| h.pending) {
                strokes::uncover(engine, atlas, rect)?;
            }
            let mut growing = (0..brushes.len()).filter(|&k| from[k] < brushes[k].len());
            let grows_one = match (growing.next(), growing.next()) {
                (Some(k), None) => Some(k),
                _ => None,
            };
            for (k, strokes) in brushes.iter().enumerate() {
                let end = if grows_one == Some(k) { strokes.len() - 1 } else { strokes.len() };
                strokes::rasterize_following(engine, atlas, k, &strokes[from[k]..end], guide)?;
                committed.push(strokes[..end].to_vec());
            }
            if let Some(k) = grows_one {
                let last = brushes[k].last().expect("a growing brush has a stroke");
                let rect = strokes::cover(engine, atlas, last, guide)?;
                pending = Some((Pending { brush: k, erase: last.erase }, rect));
            }
        }
        None => {
            engine.gpu().clear(atlas, [0.0; 4]);
            for (k, strokes) in brushes.iter().enumerate() {
                strokes::rasterize_following(engine, atlas, k, strokes, guide)?;
                committed.push(strokes.to_vec());
            }
        }
    }
    engine.develop.masks.atlas_holds = Some(AtlasHolds {
        texture: atlas,
        area,
        size,
        region,
        stage_one: edges_key,
        committed,
        pending: pending.and_then(|(_, rect)| rect),
    });
    Ok((atlas, pending.map(|(p, _)| p)))
}

/// The reference decode and the OkLab matrices as the mask shaders take
/// them: the sRGB curve's switch, the gain, the decode's matrix, then
/// OkLab's two.
fn reference_uniforms(engine: &EngineInner) -> (i32, f32, [Mat3; 3]) {
    let decode = reference_decode(engine);
    let m = oklab_matrices();
    (i32::from(decode.srgb_curve), decode.gain, [mat3(decode.matrix), mat3(m.lms_from_rgb), mat3(m.lab_from_lms)])
}

/// The guide, drawn from the stage-1 composite once a run of the chain.
fn guide(engine: &mut EngineInner, used: &mut Used) -> Result<TextureHandle, String> {
    let guide = scratch(engine, Scratch::Guide)?;
    if used.guide {
        return Ok(guide);
    }
    let program = engine.shaders.mask_guide()?;
    let (ref_curve, ref_gain, [ref_matrix, lms_from_rgb, lab_from_lms]) = reference_uniforms(engine);
    let is_drawn = engine
        .pass(&program, MaskGuideParams { ref_curve, ref_gain, ref_matrix, lms_from_rgb, lab_from_lms })
        .texture("u_tex", engine.composite_texture)
        .blend(Blend::Off)
        .viewport(0, 0, engine.doc_width as i32, engine.doc_height as i32)
        .draw(Target::Texture(guide));
    if !is_drawn {
        return Err("the mask's guide or the composite is gone".to_string());
    }
    used.guide = true;
    Ok(guide)
}

/// Each smoothed range's first pass into its slot, the components packed as
/// [`shader_components`] packs them.
fn refine_ranges(engine: &mut EngineInner, components: &[f32], guide: TextureHandle, used: &mut Used) -> Result<(), String> {
    let smoothed: Vec<&[f32]> = components.chunks_exact(COMPONENT_STRIDE).filter(|c| (c[0] == 3.0 || c[0] == 4.0) && c[11] > 0.0).collect();
    if smoothed.is_empty() {
        return Ok(());
    }
    let program = engine.shaders.mask_refine()?;
    let (ref_curve, ref_gain, [ref_matrix, lms_from_rgb, lab_from_lms]) = reference_uniforms(engine);
    for c in smoothed {
        let slot = c[10] as usize;
        let group = slot / AREAS_PER_TEXTURE;
        let target = scratch(engine, Scratch::Ranges(group))?;
        used.ranges[group] = true;
        let params = MaskRefineParams { component: Vec4Array::from_floats(c), ref_curve, ref_gain, ref_matrix, lms_from_rgb, lab_from_lms };
        let is_drawn = engine
            .pass(&program, params)
            .texture("u_tex", engine.composite_texture)
            .texture("u_guide", guide)
            .blend(Blend::Off)
            .write_mask(ColorMask::channel(slot % AREAS_PER_TEXTURE))
            .viewport(0, 0, engine.doc_width as i32, engine.doc_height as i32)
            .draw(Target::Texture(target));
        if !is_drawn {
            return Err("a smoothed range's texture or the composite is gone".to_string());
        }
    }
    Ok(())
}

/// Area `area`'s `mask` drawn into its channel of `texture`: the guide when
/// it reads the reference's neighbourhood, its brushes into the atlas
/// ([`raster_brushes`]), its smoothed ranges' first passes, then the build
/// pass.
fn build_area(
    engine: &mut EngineInner,
    mask: &Mask,
    area: usize,
    texture: TextureHandle,
    stage_one: Option<&StageOneKey>,
    used: &mut Used,
) -> Result<(), String> {
    let channel = area % AREAS_PER_TEXTURE;
    let program = engine.shaders.area_mask_build()?;
    let guide = if needs_guide(mask) { Some(guide(engine, used)?) } else { None };
    let brushes: Vec<_> = mask
        .parts
        .iter()
        .filter_map(|p| match &p.component {
            Component::Brush { strokes } => Some(strokes),
            _ => None,
        })
        .collect();
    let (atlas, pending) = if brushes.is_empty() {
        (None, None)
    } else {
        let (atlas, pending) = raster_brushes(engine, area, &brushes, guide, stage_one)?;
        (Some(atlas), pending)
    };
    let components = shader_components(mask, pending);
    if let Some(guide) = guide {
        refine_ranges(engine, &components[..mask.parts.len() * COMPONENT_STRIDE], guide, used)?;
    }
    let params = build_params(engine, mask, pending);
    let ranges = if guide.is_some() { engine.develop.masks.ranges.each_ref().map(|r| r.as_ref().map(OwnedTexture::handle)) } else { [None; 2] };
    let mut pass = engine.pass(&program, params).texture("u_tex", engine.composite_texture);
    for (name, texture) in [("u_atlas", atlas), ("u_guide", guide), ("u_rangesA", ranges[0]), ("u_rangesB", ranges[1])] {
        pass = match texture {
            Some(texture) => pass.texture(name, texture),
            None => pass.sampler_unit(name, 0),
        };
    }
    let is_drawn = pass
        .blend(Blend::Off)
        .write_mask(ColorMask::channel(channel))
        .viewport(0, 0, engine.doc_width as i32, engine.doc_height as i32)
        .draw(Target::Texture(texture));
    if is_drawn { Ok(()) } else { Err("the mask texture or the composite is gone".to_string()) }
}

/// `pass` with the built mask textures bound as `u_maskA` and `u_maskB`
/// (`include/area_mask.wgsl`); one not built is left unbound, as a
/// sampler the pass does not read.
pub fn bind<'a, P>(engine: &'a EngineInner, pass: Pass<'a, P>) -> Pass<'a, P> {
    let mut pass = pass;
    for (group, name) in ["u_maskA", "u_maskB"].into_iter().enumerate() {
        if let Some(texture) = engine.develop.masks.texture(group).filter(|&t| engine.gpu().has_texture(t)) {
            pass = pass.texture(name, texture);
        }
    }
    pass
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
        let s = shader_components(&mask, None);
        assert_eq!(s[0..4], [2.0, 0.0, 0.0, 0.0], "the first brush is channel 0, all folded");
        assert_eq!(s[12..17], [3.0, 2.0, 0.2, 0.6, 0.1]);
        assert_eq!(s[24..27], [2.0, 1.0, 1.0], "the second brush is channel 1");
        assert_eq!(s[36..44], [1.0, 0.0, 5.0, 6.0, 7.0, 8.0, 0.5, 0.25]);
        assert!(s[48..].iter().all(|&v| v == 0.0));
        let s = shader_components(&mask, Some(Pending { brush: 1, erase: true }));
        assert_eq!(s[0..4], [2.0, 0.0, 0.0, 0.0], "the first brush folds all its strokes");
        assert_eq!(s[24..28], [2.0, 1.0, 1.0, 2.0], "the second leaves its last, erasing, to the pass");
        let s = shader_components(&mask, Some(Pending { brush: 0, erase: false }));
        assert_eq!(s[0..4], [2.0, 0.0, 0.0, 1.0], "an adding last stroke");
    }

    #[test]
    fn a_smoothed_range_gets_its_slot_and_taps_and_a_guide_is_asked_for_only_when_read() {
        let mut c = vec![0.0f32; COMPONENT_STRIDE * 4];
        c[0] = 3.0;
        c[2..5].copy_from_slice(&[0.2, 0.8, 0.1]);
        c[8..10].copy_from_slice(&[2.5, 0.08]);
        c[12] = 4.0;
        c[13] = 2.0;
        c[24] = 3.0;
        c[25] = 1.0;
        c[36] = 4.0;
        c[37] = 0.0;
        c[44..46].copy_from_slice(&[0.4, 0.2]);
        let mask = lopsy_core::mask::parse(&c, &[]).unwrap();
        let s = shader_components(&mask, None);
        assert_eq!(s[8..12], [2.5, 0.08, 0.0, 5.0], "slot 0, ceil(2 × 2.5) taps");
        assert_eq!(s[20..24], [0.0; 4], "an unsmoothed range has no slot");
        assert_eq!(s[32..36], [0.0; 4]);
        assert_eq!(s[44..48], [0.4, 0.2, 1.0, 1.0], "the next smoothed range takes slot 1");
        assert!(needs_guide(&mask));
        assert!(!needs_guide(&lopsy_core::mask::parse(&c[12..36], &[]).unwrap()), "ranges without smoothing read no neighbours");
        let edges = [1.0, 0.0, 1.0, 2.0, 5.0, 5.0, 3.0];
        let brush = [2.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0];
        assert!(needs_guide(&lopsy_core::mask::parse(&brush, &edges).unwrap()));
        assert!(!needs_guide(&lopsy_core::mask::parse(&brush, &[1.0, 0.0, 1.0, 1.0, 5.0, 5.0, 3.0]).unwrap()));
    }

    fn desc(id: &str) -> LayerDesc {
        serde_json::from_value(serde_json::json!({
            "id": id, "name": id, "layer_type": "Raster", "visible": true, "locked": false,
            "opacity": 1.0, "blend_mode": "Normal", "x": 0, "y": 0, "width": 64, "height": 48,
            "clip_to_below": false, "mask": null,
        }))
        .unwrap()
    }

    fn texture(handle: usize) -> Option<TextureState> {
        Some(TextureState { handle: TextureHandle::for_test(handle), size: Some((64, 48)), is_live: true })
    }

    /// The stage-1 key of `descs`, each with content generation 7 and a
    /// texture, and `change` made first.
    fn key_of(descs: &[LayerDesc], change: impl FnOnce(&mut StageOne)) -> StageOneKey {
        let mut stage_one = StageOne {
            layers: descs.iter().enumerate().map(|(i, desc)| StageOneLayer { desc, content_gen: 7, texture: texture(i + 3), mask: None }).collect(),
            background: [1.0; 4],
            size: (64, 48),
            region: None,
            color_mode: 0,
            wraps: false,
            decode: ReferenceDecode::encoded(SourceEncoding::Srgb),
        };
        change(&mut stage_one);
        stage_one.key()
    }

    #[test]
    fn the_stage_one_key_is_the_same_for_the_same_inputs_and_changes_with_each() {
        let one = [desc("photo")];
        let two = [desc("photo"), desc("over")];
        let base = key_of(&one, |_| {});
        assert_eq!(key_of(&one, |_| {}), base);
        let changed = |what: &str, key: StageOneKey| assert_ne!(key, base, "{what} changes the key");
        let edit = |f: fn(&mut LayerDesc)| {
            let mut d = desc("photo");
            f(&mut d);
            d
        };
        // The descriptions outlive the keys made from them.
        let moved = [edit(|d| d.x = 1)];
        let sized = [edit(|d| d.width = 65)];
        let faded = [edit(|d| d.opacity = 0.5)];
        let hidden = [edit(|d| d.visible = false)];
        let negative = [edit(|d| d.opacity = -0.0)];
        changed("moving the layer", key_of(&moved, |_| {}));
        changed("resizing the layer", key_of(&sized, |_| {}));
        changed("its opacity", key_of(&faded, |_| {}));
        changed("hiding it", key_of(&hidden, |_| {}));
        assert_ne!(key_of(&negative, |_| {}), key_of(&[edit(|d| d.opacity = 0.0)], |_| {}), "-0 and 0 differ");
        changed("adding a layer", key_of(&two, |_| {}));
        let reordered = [desc("over"), desc("photo")];
        assert_ne!(key_of(&reordered, |_| {}), key_of(&two, |_| {}), "reordering the stack changes the key");
        changed("new pixels", key_of(&one, |s| s.layers[0].content_gen = 8));
        changed("another texture", key_of(&one, |s| s.layers[0].texture = texture(9)));
        changed("a texture of another size", key_of(&one, |s| s.layers[0].texture.as_mut().unwrap().size = Some((64, 47))));
        changed("a texture gone", key_of(&one, |s| s.layers[0].texture.as_mut().unwrap().is_live = false));
        changed("a mask", key_of(&one, |s| s.layers[0].mask = texture(4)));
        changed("the background", key_of(&one, |s| s.background = [0.0, 0.0, 0.0, 1.0]));
        changed("the document's size", key_of(&one, |s| s.size = (64, 49)));
        changed("a region", key_of(&one, |s| s.region = Some(Region::new(0, 0, 128, 96, 64, 48).unwrap())));
        changed("the colour mode", key_of(&one, |s| s.color_mode = 1));
        changed("seamless wrap", key_of(&one, |s| s.wraps = true));
        changed("the source space", key_of(&one, |s| s.decode = ReferenceDecode::encoded(SourceEncoding::DisplayP3)));
        let identity = [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0];
        let raw = key_of(&one, |s| s.decode = ReferenceDecode::raw(&identity, 0.0));
        changed("a RAW reference", raw.clone());
        assert_ne!(key_of(&one, |s| s.decode = ReferenceDecode::raw(&identity, 0.5)), raw, "the baseline exposure");
        let mut other = identity;
        other[1] = 0.01;
        assert_ne!(key_of(&one, |s| s.decode = ReferenceDecode::raw(&other, 0.0)), raw, "the as-shot matrix");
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

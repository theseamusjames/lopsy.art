//! A composed mask: an area's mask made of components combined in order
//! (`setImageAreaMask`; the area's kind is 2 in `crate::areas`). This is
//! the CPU reference of `engine/src/develop/masks.rs` and its shader
//! `develop/area_mask_build.wgsl`; change them together. Brush coverage is
//! [`strokes`], which knows nothing about masks.
//!
//! **Combining.** Each component's value `v` (0..1) folds into `m`, which
//! starts at 0; the first component always adds, each later one by its op:
//!
//! ```text
//! add:       m = m + v − m·v       (union)
//! subtract:  m = m · (1 − v)
//! intersect: m = m · v
//! ```
//!
//! The result is the mask before the area's invert and amount
//! (`crate::areas::mask_from` applies those). A composed area with no
//! components has the value 0.
//!
//! **Components.** Linear and radial are `crate::areas`' gradients
//! ([`crate::areas::linear_value`], [`crate::areas::radial_value`]). A
//! brush is its strokes folded in order ([`strokes::fold_following`]; a
//! stroke that follows edges is measured on the reference, below). Brightness and
//! colour ranges are measured on the **reference**: the photo before any
//! edit, the composite at stage 1 of the develop chain taken to linear
//! Rec. 2020 by [`ReferenceDecode`] (a RAW photo's as-shot camera matrix and
//! baseline exposure, or the input decode of any other), so no slider moves
//! a range. Per pixel, before any smoothing:
//!
//! ```text
//! rgb = max(reference linear Rec. 2020, 0);  Lab = OkLab(rgb)
//! L   = clamp(Lab.L, 0, 1)
//! ab  = Lab.ab · Lab.L² / max(Lab.L² · (Lab.L + 0.05), 0.016704)   (chromaticity)
//! brightness(lo, hi, soft), s = max(soft, 0.001):
//!     v = smoothstep(lo − s, lo, L) · (1 − smoothstep(hi, hi + s, L))
//!     (the first factor is 1 when lo <= 0, the second when hi >= 1)
//! colour(a0, b0, radius, soft):
//!     v = 1 − smoothstep(radius, radius + max(soft, 0.001), |ab − (a0, b0)|)
//! ```
//!
//! **Smoothing** ([`Smoothing`], a range's `σ` in pixels and `ρ` in OkLab):
//! a range with `σ` > 0 is refined against the reference by a joint
//! bilateral filter, run across and then down, each a pass of
//! `T = min(ceil(2σ), 64)` texels either side:
//!
//! ```text
//! w(k, q, p) = exp(−(k² / (2σ²) + |lab(q) − lab(p)|² / (2ρ²)))
//! across(p)  = Σ_k w(k, p + (k, 0), p) · v(p + (k, 0)) / Σ_k w(k, p + (k, 0), p)
//! down(p)    = Σ_k w(k, p + (0, k), p) · across(p + (0, k)) / Σ_k w(…)
//! ```
//!
//! `v` is the range's value per pixel, as above, and `lab` the guide: OkLab
//! of the mean of the 3 × 3 texels round a pixel (as a stroke that follows
//! edges compares), so the noise in the guide is a third of the picture's
//! and the weights do not keep the very noise the smoothing is to take out
//! (an edge moves by at most a pixel for it). Neighbours alike the pixel
//! are averaged, so the noise that took a range in and out pixel by pixel
//! averages out, while across an edge (a difference well past `ρ`) the
//! weights fall to nothing and the edge stays where it is. A texel off the
//! picture is its nearest edge texel (as a GPU clamps), so a tile with an
//! apron of `T + 1` ([`Mask::reach`]) is the whole's. With `σ` = 0 the range is
//! the per-pixel value, as it always was.
//!
//! **The chromaticity.** OkLab's `a`, `b` and `L` all scale by the cube
//! root of a change of exposure, so `ab / L` is the same for a surface a
//! stop brighter or darker; `ab / (L + 0.05)` stays finite at black. From
//! `L` = 0.24 down ([`CHROMA_SHADOW_FLOOR`] is 0.24² · 0.29, where the two
//! sides of the `max` meet) the divisor grows as `1 / L²` instead, so the
//! chromaticity falls toward grey as `L³`: in deep shadow the noise that
//! `ab / L` magnifies (and the clamp of negative channels, which turns it
//! into saturated primaries) no longer reaches a colour picked on a lit
//! surface, which a range would otherwise take as speckles. Above 0.24 the
//! chromaticity is `ab / (L + 0.05)`, so a colour picked at L 0.3 or above
//! still matches a stop darker (0.3 · 2^(−1/3) ≈ 0.238). Deep shadows read
//! as near grey: a range picked on a near-neutral colour takes them, and a
//! brightness range intersected with it is how to leave them out.
//!
//! **Wire format** ([`parse`]). `components`: [`COMPONENT_STRIDE`] (12)
//! floats each, at most [`MAX_COMPONENTS`]:
//!
//! | # | field |
//! |---|---|
//! | 0 | kind: 0 linear, 1 radial, 2 brush, 3 brightness, 4 colour |
//! | 1 | op: 0 add, 1 subtract, 2 intersect (ignored for the first) |
//! | 2.. | linear: x0, y0, x1, y1 (document pixels, as `setImageAreas`' linear) |
//! | | radial: cx, cy, rx, ry, rotation (radians), feather (0..1) |
//! | | brush: first stroke, stroke count (into `strokes`, counted in strokes) |
//! | | brightness: lo, hi, soft (0..1) |
//! | | colour: a0, b0, radius, soft |
//! | 8, 9 | a range's smoothing: σ (pixels, 0 off, to [`MAX_SMOOTH_SIGMA`]), ρ (OkLab, at least [`MIN_SMOOTH_RANGE`]) |
//!
//! The rest of a component's floats are 0 and ignored. `strokes` is a run
//! of strokes in [`strokes::parse`]'s format, in whole-document pixels. At
//! most [`MAX_BRUSHES`] brushes, each of at most [`MAX_STROKES`] strokes.

pub mod strokes;

use crate::areas::{linear_value, radial_value};
use crate::look::{oklab_matrices, to_oklab};
use crate::working_space::SourceEncoding;
use crate::colorimetry::{conversion, Gamut};

pub use strokes::Stroke;

/// Floats per component.
pub const COMPONENT_STRIDE: usize = 12;
/// Most components one mask holds.
pub const MAX_COMPONENTS: usize = 8;
/// Most brush components one mask holds.
pub const MAX_BRUSHES: usize = 3;
/// Most strokes one brush holds.
pub const MAX_STROKES: usize = 300;
/// What the chromaticity divides `a` and `b` by is `L` plus this, so it
/// stays finite at black and does not change with exposure elsewhere.
pub const CHROMA_OFFSET: f32 = 0.05;
/// Below the lightness where `L² · (L + CHROMA_OFFSET)` falls under this
/// (0.24² · 0.29: `L` = 0.24), the chromaticity's divisor is this over `L²`
/// rather than `L + CHROMA_OFFSET`, so deep shadows fall toward grey (the
/// module's "The chromaticity"). `develop/area_mask_build.wgsl` writes the
/// same literal in `referenceLab`: change the two together.
pub const CHROMA_SHADOW_FLOOR: f32 = 0.016704;
/// The narrowest softness a range has, so its edges never divide by 0.
pub const MIN_SOFT: f32 = 1e-3;
/// The widest a range's smoothing is, σ in pixels: 64 texels either side.
pub const MAX_SMOOTH_SIGMA: f32 = 32.0;
/// The narrowest a smoothing's ρ is, so its weights never divide by 0.
pub const MIN_SMOOTH_RANGE: f32 = 1e-3;
/// The most texels either side one pass of a smoothing reads.
pub const MAX_SMOOTH_TAPS: u32 = 64;

/// A range's smoothing (the module's "Smoothing"): off when `sigma` is 0.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Smoothing {
    /// The spatial σ, in pixels, 0..=[`MAX_SMOOTH_SIGMA`].
    pub sigma: f32,
    /// How unlike (OkLab distance) a neighbour may be and still count.
    pub range: f32,
}

impl Smoothing {
    pub fn is_on(&self) -> bool {
        self.sigma > 0.0
    }

    /// Texels either side each pass reads: 0 when off.
    pub fn taps(&self) -> u32 {
        if self.is_on() { ((2.0 * self.sigma).ceil() as u32).clamp(1, MAX_SMOOTH_TAPS) } else { 0 }
    }

    /// The weight of the texel `k` along from the pixel, of OkLab `q`, for
    /// a pixel of OkLab `p`. `develop/area_mask_build.wgsl` and
    /// `develop/mask_refine.wgsl` write the same expression.
    pub fn weight(&self, k: i32, q: [f32; 3], p: [f32; 3]) -> f32 {
        let (d0, d1, d2) = (q[0] - p[0], q[1] - p[1], q[2] - p[2]);
        let d2 = d0 * d0 + d1 * d1 + d2 * d2;
        let k2 = (k * k) as f32;
        (-(k2 / (2.0 * self.sigma * self.sigma) + d2 / (2.0 * self.range * self.range))).exp()
    }
}

/// How a component combines with what came before it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Op {
    Add,
    Subtract,
    Intersect,
}

/// One component's shape.
#[derive(Clone, Debug, PartialEq)]
pub enum Component {
    Linear { p0: [f32; 2], p1: [f32; 2] },
    Radial { centre: [f32; 2], radii: [f32; 2], rotation: f32, feather: f32 },
    /// Its strokes, in order.
    Brush { strokes: Vec<Stroke> },
    /// Each 0..1, `lo <= hi`.
    Brightness { lo: f32, hi: f32, soft: f32 },
    /// The chromaticity (a0, b0) selected, the radius kept and the soft edge past it.
    Color { a0: f32, b0: f32, radius: f32, soft: f32 },
}

impl Component {
    /// Whether it is measured on the reference.
    pub fn is_range(&self) -> bool {
        matches!(self, Component::Brightness { .. } | Component::Color { .. })
    }
}

/// A component and how it combines.
#[derive(Clone, Debug, PartialEq)]
pub struct Part {
    pub op: Op,
    pub component: Component,
    /// A range's smoothing; off for any other component.
    pub smoothing: Smoothing,
}

/// A parsed mask: its parts in order. The first part's op is `Add`.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Mask {
    pub parts: Vec<Part>,
}

impl Mask {
    /// Whether any part is a range, measured on the reference.
    pub fn has_range(&self) -> bool {
        self.parts.iter().any(|p| p.component.is_range())
    }

    /// Whether anything in it is measured on the reference: a range, or a
    /// stroke that follows edges.
    pub fn reads_reference(&self) -> bool {
        self.has_range() || self.parts.iter().any(|p| matches!(&p.component, Component::Brush { strokes } if strokes.iter().any(|s| s.edges)))
    }

    /// How far from a pixel its value reads the reference, in pixels: the
    /// widest smoothing's taps, or a stroke that follows edges' reach
    /// ([`strokes::edge_reach`]); 0 when every part is per pixel.
    pub fn reach(&self) -> u32 {
        self.parts
            .iter()
            .map(|p| match &p.component {
                Component::Brush { strokes } => strokes.iter().map(strokes::edge_reach).max().unwrap_or(0),
                c if c.is_range() && p.smoothing.is_on() => p.smoothing.taps() + 1,
                _ => 0,
            })
            .max()
            .unwrap_or(0)
    }

    /// The value at document point (`x`, `y`) (a pixel's centre in the
    /// whole picture), before the area's invert and amount. `reference`
    /// gives the pixel's `[L, a, b]` ([`reference`]); it is called at most
    /// once, and only when a range needs it. Per pixel only: a range is
    /// taken unsmoothed and a stroke that follows edges as one that does
    /// not; [`Mask::render`] is the whole reference.
    pub fn value(&self, x: f32, y: f32, reference: impl Fn() -> [f32; 3]) -> f32 {
        let mut lab: Option<[f32; 3]> = None;
        let mut m = 0.0f32;
        for (i, part) in self.parts.iter().enumerate() {
            let v = match &part.component {
                Component::Linear { p0, p1 } => linear_value(*p0, *p1, x, y),
                Component::Radial { centre, radii, rotation, feather } => radial_value(*centre, *radii, *rotation, *feather, x, y),
                Component::Brush { strokes } => strokes::fold(strokes, x, y),
                c => range_value(c, *lab.get_or_insert_with(&reference)),
            };
            m = combine(if i == 0 { Op::Add } else { part.op }, m, v);
        }
        m
    }

    /// The mask over `picture`, one value a texel in rows: every component
    /// as the GPU builds it, strokes that follow edges and smoothed ranges
    /// included, each pixel at its place in the whole (`picture.origin`).
    pub fn render(&self, picture: &ReferencePicture) -> Vec<f32> {
        let smoothed: Vec<Option<Vec<f32>>> =
            self.parts.iter().map(|p| (p.component.is_range() && p.smoothing.is_on()).then(|| smooth_range(&p.component, p.smoothing, picture))).collect();
        let lab = |px: i64, py: i64| picture.mean_lab(px, py);
        let (w, h) = (picture.width, picture.height);
        let mut out = Vec::with_capacity(w * h);
        for ty in 0..h {
            for tx in 0..w {
                let x = (picture.origin.0 + tx as i64) as f32 + 0.5;
                let y = (picture.origin.1 + ty as i64) as f32 + 0.5;
                let mut m = 0.0f32;
                for (i, part) in self.parts.iter().enumerate() {
                    let v = match &part.component {
                        Component::Linear { p0, p1 } => linear_value(*p0, *p1, x, y),
                        Component::Radial { centre, radii, rotation, feather } => radial_value(*centre, *radii, *rotation, *feather, x, y),
                        Component::Brush { strokes } => strokes::fold_following(strokes, x, y, Some(&lab)),
                        c => match &smoothed[i] {
                            Some(values) => values[ty * w + tx],
                            None => range_value(c, picture.range_lab(tx as i64, ty as i64)),
                        },
                    };
                    m = combine(if i == 0 { Op::Add } else { part.op }, m, v);
                }
                out.push(m);
            }
        }
        out
    }
}

/// A range component's value for a pixel of reference `[L, a, b]`
/// ([`reference`]); 0 for a component that is no range.
pub fn range_value(component: &Component, lab: [f32; 3]) -> f32 {
    match component {
        Component::Brightness { lo, hi, soft } => brightness_value(*lo, *hi, *soft, lab[0]),
        Component::Color { a0, b0, radius, soft } => color_value(*a0, *b0, *radius, *soft, [lab[1], lab[2]]),
        _ => 0.0,
    }
}

/// The reference of a picture (or of a tile of one): the stage-1 composite
/// through the reference decode, linear Rec. 2020 with negatives at 0, for
/// what reads neighbours (smoothing, strokes that follow edges).
#[derive(Clone, Debug)]
pub struct ReferencePicture {
    pub width: usize,
    pub height: usize,
    /// The whole-picture pixel of its first texel.
    pub origin: (i64, i64),
    linear: Vec<[f32; 3]>,
}

impl ReferencePicture {
    /// From each texel's linear Rec. 2020, in rows.
    pub fn new(width: usize, height: usize, origin: (i64, i64), linear: Vec<[f32; 3]>) -> Self {
        assert_eq!(linear.len(), width * height, "one colour a texel");
        let linear = linear.into_iter().map(|c| c.map(|v| v.max(0.0))).collect();
        ReferencePicture { width, height, origin, linear }
    }

    /// From stage-1 pixels (RGBA f32 rows) through `decode`.
    pub fn from_rgba(pixels: &[f32], width: usize, height: usize, origin: (i64, i64), decode: &ReferenceDecode) -> Self {
        Self::new(width, height, origin, pixels.chunks_exact(4).map(|p| decode.apply([p[0], p[1], p[2]])).collect())
    }

    /// The texel at (`tx`, `ty`), clamped to the picture as a GPU clamps.
    fn texel(&self, tx: i64, ty: i64) -> [f32; 3] {
        let x = tx.clamp(0, self.width as i64 - 1) as usize;
        let y = ty.clamp(0, self.height as i64 - 1) as usize;
        self.linear[y * self.width + x]
    }

    /// OkLab of texel (`tx`, `ty`).
    pub fn oklab(&self, tx: i64, ty: i64) -> [f32; 3] {
        to_oklab(&oklab_matrices(), self.texel(tx, ty))
    }

    /// [`reference`] of texel (`tx`, `ty`): what a range measures.
    pub fn range_lab(&self, tx: i64, ty: i64) -> [f32; 3] {
        reference_from_oklab(self.oklab(tx, ty))
    }

    /// OkLab of the mean of the 3 × 3 texels round whole-picture pixel
    /// (`px`, `py`): what a stroke that follows edges compares, and a
    /// smoothing's guide. A pixel off the picture is its nearest edge
    /// texel's, as the GPU reads its guide texture.
    pub fn mean_lab(&self, px: i64, py: i64) -> [f32; 3] {
        let tx = (px - self.origin.0).clamp(0, self.width as i64 - 1);
        let ty = (py - self.origin.1).clamp(0, self.height as i64 - 1);
        let mut sum = [0.0f32; 3];
        for dy in -1..=1 {
            for dx in -1..=1 {
                let c = self.texel(tx + dx, ty + dy);
                for k in 0..3 {
                    sum[k] += c[k];
                }
            }
        }
        to_oklab(&oklab_matrices(), sum.map(|v| v / 9.0))
    }
}

/// A range's value over `picture`, smoothed (the module's "Smoothing"):
/// across, then down.
pub fn smooth_range(component: &Component, smoothing: Smoothing, picture: &ReferencePicture) -> Vec<f32> {
    let (w, h) = (picture.width, picture.height);
    let (ox, oy) = picture.origin;
    let lab: Vec<[f32; 3]> = (0..w * h).map(|i| picture.mean_lab(ox + (i % w) as i64, oy + (i / w) as i64)).collect();
    let values: Vec<f32> = (0..w * h).map(|i| range_value(component, picture.range_lab((i % w) as i64, (i / w) as i64))).collect();
    let taps = smoothing.taps() as i32;
    let pass = |source: &[f32], (sx, sy): (i64, i64)| -> Vec<f32> {
        (0..w * h)
            .map(|i| {
                let (x, y) = ((i % w) as i64, (i / w) as i64);
                let (mut sum, mut total) = (0.0f32, 0.0f32);
                for k in -taps..=taps {
                    let qx = (x + sx * i64::from(k)).clamp(0, w as i64 - 1) as usize;
                    let qy = (y + sy * i64::from(k)).clamp(0, h as i64 - 1) as usize;
                    let q = qy * w + qx;
                    let wt = smoothing.weight(k, lab[q], lab[i]);
                    sum += wt * source[q];
                    total += wt;
                }
                sum / total
            })
            .collect()
    };
    let across = pass(&values, (1, 0));
    pass(&across, (0, 1))
}

/// `m` with `v` combined into it by `op`.
pub fn combine(op: Op, m: f32, v: f32) -> f32 {
    match op {
        Op::Add => m + v - m * v,
        Op::Subtract => m * (1.0 - v),
        Op::Intersect => m * v,
    }
}

fn smoothstep(e0: f32, e1: f32, x: f32) -> f32 {
    let t = ((x - e0) / (e1 - e0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// `[L, a, b]` of a reference colour (linear Rec. 2020): brightness `L`
/// (OkLab lightness, 0..1) and the chromaticity, `ab / (L + 0.05)` from
/// `L` = 0.24 up and falling toward grey below ([`CHROMA_SHADOW_FLOOR`]).
pub fn reference(rgb_linear_rec2020: [f32; 3]) -> [f32; 3] {
    reference_from_oklab(to_oklab(&oklab_matrices(), rgb_linear_rec2020.map(|v| v.max(0.0))))
}

/// [`reference`] of a colour already in OkLab.
pub fn reference_from_oklab(lab: [f32; 3]) -> [f32; 3] {
    // ab / max(L + 0.05, floor / L²), written so that black is 0, not 0 / 0.
    let l2 = lab[0] * lab[0];
    let k = l2 / (l2 * (lab[0] + CHROMA_OFFSET)).max(CHROMA_SHADOW_FLOOR);
    [lab[0].clamp(0.0, 1.0), lab[1] * k, lab[2] * k]
}

/// A brightness range's value at brightness `l`.
pub fn brightness_value(lo: f32, hi: f32, soft: f32, l: f32) -> f32 {
    let s = soft.max(MIN_SOFT);
    let low = if lo <= 0.0 { 1.0 } else { smoothstep(lo - s, lo, l) };
    let high = if hi >= 1.0 { 1.0 } else { 1.0 - smoothstep(hi, hi + s, l) };
    low * high
}

/// A colour range's value at chromaticity `ab`.
pub fn color_value(a0: f32, b0: f32, radius: f32, soft: f32, ab: [f32; 2]) -> f32 {
    let (da, db) = (ab[0] - a0, ab[1] - b0);
    let d = (da * da + db * db).sqrt();
    1.0 - smoothstep(radius, radius + soft.max(MIN_SOFT), d)
}

/// What the host sends with `setRawDevelop` for the reference of a RAW
/// photo, in the same JSON (`referenceCamToRgb`, `referenceExposureEv`):
/// the photo's as-shot camera matrix (camera RGB → linear sRGB, row-major,
/// as `camToRgb`) and its baseline exposure. Each is optional; absent, the
/// reference uses the current `camToRgb` and 0 EV.
#[derive(Clone, Copy, Debug, Default, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReferenceSettings {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reference_cam_to_rgb: Option<[f32; 9]>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reference_exposure_ev: Option<f32>,
}

/// How a stage-1 composite pixel becomes the reference's linear Rec. 2020.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ReferenceDecode {
    /// Decode the sRGB curve (extended past 0..1) first: a photo that is not RAW.
    pub srgb_curve: bool,
    /// To linear Rec. 2020, row-major.
    pub matrix: [f32; 9],
    /// A gain after the matrix: a RAW photo's baseline exposure.
    pub gain: f32,
}

impl ReferenceDecode {
    /// A RAW photo: linear camera RGB at the as-shot white balance through
    /// `cam_to_rgb` (to linear sRGB) carried on to Rec. 2020, then
    /// `exposure_ev`, as the RAW step's scene output with the as-shot white.
    pub fn raw(cam_to_rgb: &[f32; 9], exposure_ev: f32) -> Self {
        let s = conversion(Gamut::Srgb, Gamut::Rec2020);
        let matrix = std::array::from_fn(|i| {
            let (r, c) = (i / 3, i % 3);
            (0..3).map(|k| f64::from(s[r * 3 + k]) * f64::from(cam_to_rgb[k * 3 + c])).sum::<f64>() as f32
        });
        ReferenceDecode { srgb_curve: false, matrix, gain: exposure_ev.exp2() }
    }

    /// A photo that is not RAW, encoded as `source`: the input step's decode.
    pub fn encoded(source: SourceEncoding) -> Self {
        ReferenceDecode { srgb_curve: true, matrix: conversion(source.gamut(), Gamut::Rec2020), gain: 1.0 }
    }

    /// The reference's linear Rec. 2020 for a composite pixel's colour.
    pub fn apply(&self, rgb: [f32; 3]) -> [f32; 3] {
        let c = if self.srgb_curve { rgb.map(crate::colorimetry::srgb_decode) } else { rgb };
        crate::colorimetry::apply(&self.matrix, c).map(|v| v * self.gain)
    }
}

/// The pickers' answer: the mean `[L, a, b]` ([`reference`] of each pixel
/// through `decode`) over the pixels whose centres lie within `radius` of
/// pixel `centre`'s, read from `pixels` (RGBA f32 rows, `width` wide, its
/// first texel at `origin`). `[0, 0, 0]` when no pixel is in the disc.
pub fn mean_reference(pixels: &[f32], width: usize, origin: (i32, i32), centre: (i32, i32), radius: i32, decode: &ReferenceDecode) -> [f32; 3] {
    let mut sum = [0.0f64; 3];
    let mut count = 0u32;
    for (i, px) in pixels.chunks_exact(4).enumerate() {
        let (x, y) = (origin.0 + (i % width) as i32, origin.1 + (i / width) as i32);
        let (dx, dy) = (x - centre.0, y - centre.1);
        if dx * dx + dy * dy > radius * radius {
            continue;
        }
        let r = reference(decode.apply([px[0], px[1], px[2]]));
        for c in 0..3 {
            sum[c] += f64::from(r[c]);
        }
        count += 1;
    }
    if count == 0 {
        return [0.0; 3];
    }
    sum.map(|s| (s / f64::from(count)) as f32)
}

fn op_of(code: f32) -> Option<Op> {
    match code {
        c if c == 0.0 => Some(Op::Add),
        c if c == 1.0 => Some(Op::Subtract),
        c if c == 2.0 => Some(Op::Intersect),
        _ => None,
    }
}

/// Parse and validate `setImageAreaMask`'s two blocks, clamping each value
/// to its range. A value that is not finite, a length that is not a
/// multiple of the stride, more than [`MAX_COMPONENTS`] components or
/// [`MAX_BRUSHES`] brushes, an unknown kind or op (after the first), a
/// brush whose strokes are not a whole-number range inside `strokes` or
/// number more than [`MAX_STROKES`], or a malformed stroke run is an error.
pub fn parse(components: &[f32], strokes: &[f32]) -> Result<Mask, String> {
    if components.len() % COMPONENT_STRIDE != 0 {
        return Err(format!("Mask components must be a multiple of {COMPONENT_STRIDE} floats, got {}", components.len()));
    }
    let count = components.len() / COMPONENT_STRIDE;
    if count > MAX_COMPONENTS {
        return Err(format!("At most {MAX_COMPONENTS} mask components, got {count}"));
    }
    if !components.iter().all(|v| v.is_finite()) {
        return Err("Mask components must be finite".to_string());
    }
    let run = strokes::parse(strokes)?;
    let unit = |v: f32| v.clamp(0.0, 1.0);
    let limit = |v: f32| v.clamp(-strokes::COORDINATE_LIMIT, strokes::COORDINATE_LIMIT);
    let mut parts = Vec::with_capacity(count);
    let mut brushes = 0;
    for (i, c) in components.chunks_exact(COMPONENT_STRIDE).enumerate() {
        let op = if i == 0 {
            Op::Add
        } else {
            op_of(c[1]).ok_or_else(|| format!("Mask component {i}'s op must be 0 (add), 1 (subtract) or 2 (intersect), got {}", c[1]))?
        };
        let component = match c[0] {
            k if k == 0.0 => Component::Linear { p0: [limit(c[2]), limit(c[3])], p1: [limit(c[4]), limit(c[5])] },
            k if k == 1.0 => Component::Radial {
                centre: [limit(c[2]), limit(c[3])],
                radii: [limit(c[4]), limit(c[5])],
                rotation: c[6],
                feather: unit(c[7]),
            },
            k if k == 2.0 => {
                brushes += 1;
                if brushes > MAX_BRUSHES {
                    return Err(format!("At most {MAX_BRUSHES} brushes in a mask"));
                }
                let (first, n) = (c[2], c[3]);
                let whole = |v: f32| v >= 0.0 && v.fract() == 0.0;
                if !whole(first) || !whole(n) || n > MAX_STROKES as f32 || first + n > run.len() as f32 {
                    return Err(format!(
                        "Mask component {i}'s strokes must be at most {MAX_STROKES} whole strokes inside the {} sent, got {n} from {first}",
                        run.len()
                    ));
                }
                Component::Brush { strokes: run[first as usize..(first + n) as usize].to_vec() }
            }
            k if k == 3.0 => {
                let lo = unit(c[2]);
                Component::Brightness { lo, hi: unit(c[3]).max(lo), soft: unit(c[4]) }
            }
            k if k == 4.0 => Component::Color { a0: c[2].clamp(-1.0, 1.0), b0: c[3].clamp(-1.0, 1.0), radius: unit(c[4]), soft: unit(c[5]) },
            k => return Err(format!("Mask component {i}'s kind must be 0 to 4, got {k}")),
        };
        let sigma = c[8].clamp(0.0, MAX_SMOOTH_SIGMA);
        let smoothing = if component.is_range() && sigma > 0.0 { Smoothing { sigma, range: c[9].clamp(MIN_SMOOTH_RANGE, 1.0) } } else { Smoothing::default() };
        parts.push(Part { op, component, smoothing });
    }
    Ok(Mask { parts })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn comp(kind: f32, op: f32, values: &[f32]) -> Vec<f32> {
        let mut c = vec![0.0; COMPONENT_STRIDE];
        c[0] = kind;
        c[1] = op;
        c[2..2 + values.len()].copy_from_slice(values);
        c
    }

    fn stroke_run(points: &[[f32; 3]], feather: f32, flow: f32, erase: bool) -> Vec<f32> {
        let mut v = vec![points.len() as f32, feather, flow, if erase { 1.0 } else { 0.0 }];
        v.extend(points.iter().flatten());
        v
    }

    const NO_REF: fn() -> [f32; 3] = || panic!("no range asked for the reference");

    #[test]
    fn each_op_combines_as_the_contract_says() {
        assert_eq!(combine(Op::Add, 0.5, 0.5), 0.75);
        assert_eq!(combine(Op::Subtract, 0.8, 0.25), 0.6);
        assert_eq!(combine(Op::Intersect, 0.8, 0.5), 0.4);
        // Two halves of the picture: linear components 1 left of x = 10,
        // 0 right of 20.
        let left = comp(0.0, 0.0, &[10.0, 0.0, 20.0, 0.0]);
        let right = comp(0.0, 0.0, &[20.0, 0.0, 10.0, 0.0]);
        let mask = |ops: &[(Vec<f32>, f32)]| {
            let mut c = Vec::new();
            for (k, (v, op)) in ops.iter().enumerate() {
                let mut v = v.clone();
                v[1] = if k == 0 { 2.0 } else { *op };
                c.extend(v);
            }
            parse(&c, &[]).unwrap()
        };
        let union = mask(&[(left.clone(), 0.0), (right.clone(), 0.0)]);
        assert_eq!(union.value(5.0, 0.0, NO_REF), 1.0);
        assert_eq!(union.value(25.0, 0.0, NO_REF), 1.0);
        assert_eq!(union.value(15.0, 0.0, NO_REF), 0.75, "half and half");
        let minus = mask(&[(left.clone(), 0.0), (right.clone(), 1.0)]);
        assert_eq!(minus.value(5.0, 0.0, NO_REF), 1.0);
        assert_eq!(minus.value(15.0, 0.0, NO_REF), 0.25);
        let both = mask(&[(left.clone(), 0.0), (right, 2.0)]);
        assert_eq!(both.value(5.0, 0.0, NO_REF), 0.0);
        assert_eq!(both.value(15.0, 0.0, NO_REF), 0.25);
        // The first component adds whatever its op says.
        assert_eq!(mask(&[(left, 1.0)]).value(5.0, 0.0, NO_REF), 1.0);
        assert_eq!(Mask::default().value(0.0, 0.0, NO_REF), 0.0, "no components: 0");
    }

    #[test]
    fn a_brush_folds_its_strokes_with_erase_in_order() {
        let mut run = stroke_run(&[[10.0, 10.0, 5.0]], 0.0, 0.5, false);
        run.extend(stroke_run(&[[10.0, 10.0, 5.0], [30.0, 10.0, 5.0]], 0.0, 0.5, false));
        run.extend(stroke_run(&[[30.0, 10.0, 5.0]], 0.0, 1.0, true));
        let m = parse(&comp(2.0, 0.0, &[0.0, 3.0]), &run).unwrap();
        assert_eq!(m.value(10.0, 10.0, NO_REF), 0.75);
        assert_eq!(m.value(20.0, 10.0, NO_REF), 0.5);
        assert_eq!(m.value(30.0, 10.0, NO_REF), 0.0, "erased");
        // A brush over the last two strokes only.
        let m = parse(&comp(2.0, 0.0, &[1.0, 2.0]), &run).unwrap();
        assert_eq!(m.value(10.0, 10.0, NO_REF), 0.5);
        assert!(!m.has_range());
    }

    #[test]
    fn brightness_and_colour_follow_the_reference() {
        // Middle grey, linear 0.18: OkLab L about 0.565.
        let grey = reference([0.18, 0.18, 0.18]);
        assert!((grey[0] - 0.5647).abs() < 1e-3, "{grey:?}");
        assert!(grey[1].abs() < 1e-4 && grey[2].abs() < 1e-4, "grey has no chroma: {grey:?}");
        assert_eq!(reference([-1.0, -1.0, -1.0])[0], 0.0, "negatives are black");
        assert_eq!(reference([8.0, 8.0, 8.0])[0], 1.0, "brightness stops at 1");
        // Chromaticity does not change with exposure.
        let red = reference([0.4, 0.05, 0.03]);
        let brighter = reference([0.8, 0.1, 0.06]);
        let darker = reference([0.1, 0.0125, 0.0075]);
        assert!((red[1] - brighter[1]).abs() < 0.01 && (red[2] - brighter[2]).abs() < 0.01, "{red:?} {brighter:?}");
        assert!((red[1] - darker[1]).abs() < 0.02, "{red:?} {darker:?}");
        // Above L 0.24 the chromaticity is ab / (L + 0.05); below, it falls
        // toward grey as L³, and black is grey.
        let lab = |rgb: [f32; 3]| to_oklab(&oklab_matrices(), rgb);
        let lit = lab([0.4, 0.05, 0.03]);
        assert!(lit[0] > 0.3, "{lit:?}");
        assert!((red[1] - lit[1] / (lit[0] + 0.05)).abs() < 1e-6 && (red[2] - lit[2] / (lit[0] + 0.05)).abs() < 1e-6, "{red:?} {lit:?}");
        let deep = [0.4f32 / 64.0, 0.05 / 64.0, 0.03 / 64.0];
        let (shadow, deep_lab) = (reference(deep), lab(deep));
        assert!(deep_lab[0] < 0.24, "two stops below 0.24: {deep_lab:?}");
        let fall = deep_lab[0] * deep_lab[0] / CHROMA_SHADOW_FLOOR;
        assert!((shadow[1] - deep_lab[1] * fall).abs() < 1e-6 && (shadow[2] - deep_lab[2] * fall).abs() < 1e-6, "{shadow:?}");
        // Six stops darker, L a quarter of the lit colour's: much nearer grey.
        assert!(shadow[1] < 0.5 * red[1], "deep shadow is nearer grey: {shadow:?} {red:?}");
        assert_eq!(reference([0.0, 0.0, 0.0]), [0.0, 0.0, 0.0]);
        // The two sides meet at L = 0.24.
        assert!((0.24f32 * 0.24 * (0.24 + CHROMA_OFFSET) - CHROMA_SHADOW_FLOOR).abs() < 1e-8);
        // Brightness: 0.5..0.8 with a soft edge of 0.1.
        assert_eq!(brightness_value(0.5, 0.8, 0.1, 0.6), 1.0);
        assert_eq!(brightness_value(0.5, 0.8, 0.1, 0.4), 0.0);
        // Midway through each edge (f32 places 0.45 and 0.85 a little off).
        assert!((brightness_value(0.5, 0.8, 0.1, 0.45) - 0.5).abs() < 1e-5);
        assert!((brightness_value(0.5, 0.8, 0.1, 0.85) - 0.5).abs() < 1e-5);
        assert_eq!(brightness_value(0.5, 0.8, 0.1, 0.95), 0.0);
        assert_eq!(brightness_value(0.0, 0.3, 0.1, 0.0), 1.0, "lo = 0 keeps black");
        assert_eq!(brightness_value(0.7, 1.0, 0.1, 1.0), 1.0, "hi = 1 keeps white");
        // Colour: inside the radius 1, past radius + soft 0.
        assert_eq!(color_value(0.1, 0.0, 0.05, 0.1, [0.12, 0.01]), 1.0);
        assert_eq!(color_value(0.1, 0.0, 0.05, 0.1, [0.3, 0.0]), 0.0);
        assert!((color_value(0.0, 0.0, 0.1, 0.1, [0.15, 0.0]) - 0.5).abs() < 1e-6);
        // Through a mask: a brightness range picks the bright pixel, a
        // colour range the red one, and the reference is read once.
        let c = [comp(3.0, 0.0, &[0.5, 1.0, 0.05]), comp(4.0, 2.0, &[red[1], red[2], 0.05, 0.05])].concat();
        let m = parse(&c, &[]).unwrap();
        assert!(m.has_range());
        let calls = std::cell::Cell::new(0);
        let at = |rgb: [f32; 3]| {
            m.value(0.0, 0.0, || {
                calls.set(calls.get() + 1);
                reference(rgb)
            })
        };
        assert_eq!(at([0.8, 0.1, 0.06]), 1.0, "bright and red");
        assert_eq!(at([0.02, 0.0025, 0.0015]), 0.0, "red but dark");
        assert_eq!(at([0.5, 0.5, 0.5]), 0.0, "bright but grey");
        assert_eq!(calls.get(), 3);
    }

    #[test]
    fn the_reference_decodes_raw_and_encoded_photos() {
        let identity_srgb = [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0];
        let raw = ReferenceDecode::raw(&identity_srgb, 1.0);
        let grey = raw.apply([0.1, 0.1, 0.1]);
        assert!(grey.iter().all(|v| (v - 0.2).abs() < 1e-5), "neutral stays neutral, one stop up: {grey:?}");
        let encoded = ReferenceDecode::encoded(SourceEncoding::Srgb);
        let mid = encoded.apply([0.5, 0.5, 0.5]);
        assert!(mid.iter().all(|v| (v - 0.214).abs() < 1e-3), "{mid:?}");
        let json: ReferenceSettings = serde_json::from_str(r#"{"wbRatio":[1,1,1],"referenceExposureEv":0.5}"#).unwrap();
        assert_eq!(json, ReferenceSettings { reference_cam_to_rgb: None, reference_exposure_ev: Some(0.5) });
    }

    #[test]
    fn the_picker_averages_the_reference_over_its_disc() {
        // 3 × 3 pixels: a grey one in the middle, red at the corners, blue
        // on the edges. A disc of radius 1 holds the middle and the edges.
        let decode = ReferenceDecode::raw(&[1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0], 0.0);
        let (grey, red, blue) = ([0.2f32, 0.2, 0.2], [0.5f32, 0.02, 0.02], [0.02f32, 0.02, 0.5]);
        let mut px = Vec::new();
        for y in 0..3 {
            for x in 0..3 {
                let c = match (x == 1, y == 1) {
                    (true, true) => grey,
                    (false, false) => red,
                    _ => blue,
                };
                px.extend_from_slice(&[c[0], c[1], c[2], 1.0]);
            }
        }
        let got = mean_reference(&px, 3, (10, 20), (11, 21), 1, &decode);
        let (g, b) = (reference(decode.apply(grey)), reference(decode.apply(blue)));
        for c in 0..3 {
            assert!((got[c] - (g[c] + 4.0 * b[c]) / 5.0).abs() < 1e-5, "{got:?}");
        }
        assert_eq!(mean_reference(&px, 3, (10, 20), (11, 21), 0, &decode), g);
        assert_eq!(mean_reference(&px, 3, (10, 20), (50, 50), 1, &decode), [0.0; 3]);
    }

    #[test]
    fn parsing_refuses_what_is_malformed_and_holds_the_caps() {
        assert!(parse(&[], &[]).unwrap().parts.is_empty());
        assert!(parse(&[0.0; 11], &[]).is_err(), "not a whole component");
        assert!(parse(&vec![0.0; COMPONENT_STRIDE * 9], &[]).is_err(), "more than 8");
        assert!(parse(&comp(5.0, 0.0, &[]), &[]).is_err(), "unknown kind");
        assert!(parse(&[comp(0.0, 0.0, &[]), comp(0.0, 3.0, &[])].concat(), &[]).is_err(), "unknown op");
        assert!(parse(&comp(0.0, 7.0, &[]), &[]).is_ok(), "the first component's op is ignored");
        let mut nan = comp(0.0, 0.0, &[]);
        nan[4] = f32::INFINITY;
        assert!(parse(&nan, &[]).is_err());
        let one = stroke_run(&[[0.0, 0.0, 1.0]], 0.0, 1.0, false);
        assert!(parse(&comp(2.0, 0.0, &[0.0, 2.0]), &one).is_err(), "past the strokes sent");
        assert!(parse(&comp(2.0, 0.0, &[0.5, 1.0]), &one).is_err(), "a fraction of a stroke");
        assert!(parse(&comp(2.0, 0.0, &[0.0, 1.0]), &[1.0, 0.0]).is_err(), "a malformed stroke run");
        let many: Vec<f32> = (0..301).flat_map(|_| one.clone()).collect();
        assert!(parse(&comp(2.0, 0.0, &[0.0, 301.0]), &many).is_err(), "more than 300 strokes in a brush");
        assert!(parse(&comp(2.0, 0.0, &[0.0, 300.0]), &many).is_ok());
        let four_brushes: Vec<f32> = (0..4).flat_map(|_| comp(2.0, 0.0, &[0.0, 1.0])).collect();
        assert!(parse(&four_brushes, &one).is_err(), "more than 3 brushes");
        assert!(parse(&four_brushes[..3 * COMPONENT_STRIDE], &one).is_ok());
        // Clamped: a range's ends to 0..1 with hi at least lo.
        let m = parse(&comp(3.0, 0.0, &[0.7, 0.2, 4.0]), &[]).unwrap();
        assert_eq!(m.parts[0].component, Component::Brightness { lo: 0.7, hi: 0.7, soft: 1.0 });
        let m = parse(&comp(1.0, 0.0, &[1.0, 2.0, 3.0, 4.0, 0.5, 2.0]), &[]).unwrap();
        assert_eq!(m.parts[0].component, Component::Radial { centre: [1.0, 2.0], radii: [3.0, 4.0], rotation: 0.5, feather: 1.0 });
    }

    #[test]
    fn a_radial_component_is_the_radial_area_before_invert_and_amount() {
        let mut area = [0.0f32; crate::areas::STRIDE];
        area[0] = 1.0;
        area[2] = 1.0;
        area[3..9].copy_from_slice(&[20.0, 15.0, 12.0, 7.0, 0.4, 0.6]);
        let a = crate::areas::parse_areas(&area).unwrap().0[0];
        let m = parse(&comp(1.0, 0.0, &[20.0, 15.0, 12.0, 7.0, 0.4, 0.6]), &[]).unwrap();
        for y in 0..30 {
            for x in 0..40 {
                let (px, py) = (x as f32 + 0.5, y as f32 + 0.5);
                assert_eq!(m.value(px, py, NO_REF), crate::areas::mask(&a, px, py), "({x}, {y})");
            }
        }
    }

    /// A noisy picture of two tones, linear 0.05 left of column `edge` and
    /// 0.4 from it on, each pixel's level scaled by up to ±`noise` (a fixed
    /// hash, so every run is the same).
    fn noisy_two_tone(w: usize, h: usize, edge: usize, noise: f32) -> ReferencePicture {
        let mut seed = 0x2545_f491u32;
        let linear = (0..w * h)
            .map(|i| {
                seed ^= seed << 13;
                seed ^= seed >> 17;
                seed ^= seed << 5;
                let jitter = (seed as f32 / u32::MAX as f32) * 2.0 - 1.0;
                let level = if i % w < edge { 0.05 } else { 0.4 };
                [level * (1.0 + noise * jitter); 3]
            })
            .collect();
        ReferencePicture::new(w, h, (0, 0), linear)
    }

    /// Smoothing of `sigma` pixels and `rho` in a range's floats 8 and 9.
    fn smoothed_brightness(lo: f32, soft: f32, sigma: f32, rho: f32) -> Vec<f32> {
        comp(3.0, 0.0, &[lo, 1.0, soft, 0.0, 0.0, 0.0, sigma, rho])
    }

    #[test]
    fn smoothing_cleans_a_noisy_range_and_keeps_its_edge_where_it_is() {
        let (w, h, edge) = (64usize, 40usize, 32usize);
        let picture = noisy_two_tone(w, h, edge, 0.3);
        // The light side's L is about 0.74, give or take its noise: a range
        // from 0.72 takes some of its pixels and not others.
        let raw = parse(&smoothed_brightness(0.72, 0.01, 0.0, 0.0), &[]).unwrap().render(&picture);
        let smooth = parse(&smoothed_brightness(0.72, 0.01, 3.0, 0.12), &[]).unwrap().render(&picture);
        let light = |m: &[f32]| -> Vec<f32> { (0..h).flat_map(|y| (edge + 3..w).map(move |x| (x, y))).map(|(x, y)| m[y * w + x]).collect() };
        let deviation = |v: &[f32]| {
            let mean = v.iter().sum::<f32>() / v.len() as f32;
            (v.iter().map(|x| (x - mean).powi(2)).sum::<f32>() / v.len() as f32).sqrt()
        };
        let raw_light = light(&raw);
        assert!(raw_light.iter().filter(|&&v| v == 0.0).count() > raw_light.len() / 10, "unsmoothed, the noise takes pixels out");
        assert!(raw_light.iter().filter(|&&v| v == 1.0).count() > raw_light.len() / 10, "and leaves others in");
        let smooth_light = light(&smooth);
        let (before, after) = (deviation(&raw_light), deviation(&smooth_light));
        eprintln!("light side: deviation {before} unsmoothed, {after} smoothed; least {}", smooth_light.iter().fold(1.0f32, |a, &b| a.min(b)));
        assert!(before > 0.4 && after < before / 4.0, "smoothed, the light side is even: deviation {before} before, {after} after");
        assert!(smooth_light.iter().all(|&v| v > 0.25), "and none of it drops out");
        // The edge stays within a pixel: the dark side is out up to the pixel
        // before it, the light side in from the pixel after it (the guide's
        // 3 × 3 mean mixes the two at the pixels either side).
        for y in 0..h {
            for x in 0..edge - 1 {
                assert!(smooth[y * w + x] < 0.02, "dark pixel ({x}, {y}) is {}", smooth[y * w + x]);
            }
            for x in edge + 1..w {
                assert!(smooth[y * w + x] > 0.2, "light pixel ({x}, {y}) is {}", smooth[y * w + x]);
            }
        }
        // Off, it is the per-pixel value, as `value` gives it.
        let off = parse(&smoothed_brightness(0.72, 0.01, 0.0, 0.3), &[]).unwrap();
        assert!(!off.parts[0].smoothing.is_on());
        for (i, &v) in raw.iter().enumerate() {
            let (x, y) = (i % w, i / w);
            assert_eq!(v, off.value(x as f32 + 0.5, y as f32 + 0.5, || picture.range_lab(x as i64, y as i64)), "({x}, {y})");
        }
    }

    #[test]
    fn a_smoothing_reads_within_its_taps_so_a_tile_with_that_apron_is_the_whole() {
        let (w, h) = (48usize, 36usize);
        let whole = noisy_two_tone(w, h, 20, 0.6);
        let colour = comp(4.0, 0.0, &[0.0, 0.0, 0.05, 0.05, 0.0, 0.0, 2.2, 0.2]);
        let brightness = smoothed_brightness(0.5, 0.1, 1.4, 0.05);
        let mask = parse(&[brightness, colour].concat(), &[]).unwrap();
        assert_eq!(mask.reach(), 6, "ceil(2 × 2.2), and the guide's 3 × 3");
        let full = mask.render(&whole);
        // A tile at (10, 8), 20 × 14 kept, with an apron of 6 round it.
        let (x0, y0, tw, th) = (4usize, 2usize, 32usize, 26usize);
        let linear: Vec<[f32; 3]> = (0..tw * th).map(|i| whole.texel((x0 + i % tw) as i64, (y0 + i / tw) as i64)).collect();
        let tile = mask.render(&ReferencePicture::new(tw, th, (x0 as i64, y0 as i64), linear));
        for y in 8..22 {
            for x in 10..30 {
                assert_eq!(tile[(y - y0) * tw + x - x0], full[y * w + x], "({x}, {y})");
            }
        }
    }

    #[test]
    fn a_brush_that_follows_edges_stays_on_its_side_of_a_noisy_edge() {
        let (w, h, edge) = (64usize, 40usize, 32usize);
        let picture = noisy_two_tone(w, h, edge, 0.15);
        // A stroke down the dark side, its radius reaching 10 px past the edge.
        let run = |flags: f32| vec![2.0, 0.0, 1.0, flags, 26.0, -5.0, 16.0, 26.0, 50.0, 16.0];
        let mask = |flags: f32| parse(&comp(2.0, 0.0, &[0.0, 1.0]), &run(flags)).unwrap();
        let plain = mask(0.0).render(&picture);
        let following = mask(2.0);
        assert!(following.reads_reference() && !mask(0.0).reads_reference());
        assert_eq!(following.reach(), 18);
        let m = following.render(&picture);
        for y in 0..h {
            assert_eq!(plain[y * w + edge + 4], 1.0, "without edges it crosses");
            for x in 12..edge - 1 {
                assert_eq!(m[y * w + x], 1.0, "dark pixel ({x}, {y}) under the brush");
            }
            for x in edge..w {
                assert_eq!(m[y * w + x], 0.0, "light pixel ({x}, {y}) is past the edge");
            }
        }
        // Erasing with it takes away only the side its centre is on.
        let mut both = run(0.0);
        both.extend([1.0, 0.0, 1.0, 3.0, 40.0, 20.0, 30.0]);
        let erased = parse(&comp(2.0, 0.0, &[0.0, 2.0]), &both).unwrap().render(&picture);
        assert_eq!(erased[20 * w + 20], 1.0, "the dark side keeps the first stroke");
        let big = parse(&comp(2.0, 0.0, &[0.0, 1.0]), &[1.0, 0.0, 1.0, 0.0, 40.0, 20.0, 30.0]).unwrap().render(&picture);
        assert_eq!(big[20 * w + 50], 1.0);
        assert_eq!(erased[20 * w + 50], 0.0, "nothing painted there to take");
    }

    #[test]
    fn smoothing_is_read_from_a_ranges_floats_and_held_to_its_limits() {
        let m = parse(&smoothed_brightness(0.5, 0.1, 100.0, -1.0), &[]).unwrap();
        assert_eq!(m.parts[0].smoothing, Smoothing { sigma: MAX_SMOOTH_SIGMA, range: MIN_SMOOTH_RANGE });
        assert_eq!(m.parts[0].smoothing.taps(), MAX_SMOOTH_TAPS);
        let m = parse(&smoothed_brightness(0.5, 0.1, 0.2, 0.05), &[]).unwrap();
        assert_eq!(m.parts[0].smoothing.taps(), 1, "a fraction of a pixel still reads its neighbours");
        assert_eq!(m.reach(), 2);
        let m = parse(&smoothed_brightness(0.5, 0.1, -3.0, 0.05), &[]).unwrap();
        assert!(!m.parts[0].smoothing.is_on() && m.reach() == 0);
        // Only a range smooths: a radial component's floats 8 and 9 are nothing.
        let m = parse(&comp(1.0, 0.0, &[1.0, 2.0, 3.0, 4.0, 0.5, 0.2, 9.0, 0.1]), &[]).unwrap();
        assert_eq!(m.parts[0].smoothing, Smoothing::default());
        let w = Smoothing { sigma: 2.0, range: 0.1 };
        assert_eq!(w.weight(0, [0.5, 0.0, 0.0], [0.5, 0.0, 0.0]), 1.0, "the pixel itself counts whole");
        assert!((w.weight(2, [0.5, 0.0, 0.0], [0.5, 0.0, 0.0]) - (-0.5f32).exp()).abs() < 1e-7);
        assert!((w.weight(0, [0.6, 0.0, 0.0], [0.5, 0.0, 0.0]) - (-0.5f32).exp()).abs() < 1e-6);
    }
}

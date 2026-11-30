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
//! brush is its strokes folded in order ([`strokes::fold`]). Brightness and
//! colour ranges are measured on the **reference**: the photo before any
//! edit, the composite at stage 1 of the develop chain taken to linear
//! Rec. 2020 by [`ReferenceDecode`] (a RAW photo's as-shot camera matrix and
//! baseline exposure, or the input decode of any other), so no slider moves
//! a range. Per pixel, no smoothing:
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
//!
//! The rest of a component's floats are 0 and ignored. `strokes` is a run
//! of strokes in [`strokes::parse`]'s format, in whole-document pixels. At
//! most [`MAX_BRUSHES`] brushes, each of at most [`MAX_STROKES`] strokes.

pub mod strokes;

use crate::areas::{linear_value, radial_value};
use crate::look::{oklab_matrices, to_oklab};
use crate::working_space::{conversion, Gamut, SourceEncoding};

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

    /// The value at document point (`x`, `y`) (a pixel's centre in the
    /// whole picture), before the area's invert and amount. `reference`
    /// gives the pixel's `[L, a, b]` ([`reference`]); it is called at most
    /// once, and only when a range needs it.
    pub fn value(&self, x: f32, y: f32, reference: impl Fn() -> [f32; 3]) -> f32 {
        let mut lab: Option<[f32; 3]> = None;
        let mut m = 0.0f32;
        for (i, part) in self.parts.iter().enumerate() {
            let v = match &part.component {
                Component::Linear { p0, p1 } => linear_value(*p0, *p1, x, y),
                Component::Radial { centre, radii, rotation, feather } => radial_value(*centre, *radii, *rotation, *feather, x, y),
                Component::Brush { strokes } => strokes::fold(strokes, x, y),
                Component::Brightness { lo, hi, soft } => brightness_value(*lo, *hi, *soft, lab.get_or_insert_with(&reference)[0]),
                Component::Color { a0, b0, radius, soft } => {
                    let r = lab.get_or_insert_with(&reference);
                    color_value(*a0, *b0, *radius, *soft, [r[1], r[2]])
                }
            };
            m = combine(if i == 0 { Op::Add } else { part.op }, m, v);
        }
        m
    }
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
    let lab = to_oklab(&oklab_matrices(), rgb_linear_rec2020.map(|v| v.max(0.0)));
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
        let c = if self.srgb_curve { rgb.map(crate::working_space::srgb_decode) } else { rgb };
        crate::working_space::apply(&self.matrix, c).map(|v| v * self.gain)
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
        parts.push(Part { op, component });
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
}
